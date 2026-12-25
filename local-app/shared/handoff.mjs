/**
 * 笔记本「手机扫码上传」的中转会话（纯逻辑，不碰网络）。
 *
 * 电脑端在笔记编辑器里生成一个一次性 token 并画出二维码；手机扫码打开
 * `/handoff?token=…` 把拍到的图 POST 回来；电脑端轮询取走图片。
 *
 * 会话只活在服务端内存里：图片被取走即删、会话到期即删、进程重启即清空，
 * 不会写盘、不会进数据库 —— 与「笔记本只存在使用者浏览器里」的约定一致。
 */

/** 会话有效期：二维码 10 分钟后失效 */
export const HANDOFF_TTL_MS = 10 * 60 * 1000;
/** 一个会话累计最多接收多少张图（取走的不计入） */
export const HANDOFF_MAX_IMAGES = 12;
/** 单张图片 data URL 的最大字符数（约 6MB 原始数据） */
export const HANDOFF_MAX_IMAGE_CHARS = 8_000_000;
/** 手机端一次请求最多带几张图 */
export const HANDOFF_MAX_UPLOAD_IMAGES = 6;
/** 手机端一次上传请求体上限 */
export const HANDOFF_UPLOAD_BODY_BYTES = 16 * 1024 * 1024;
/** 全局最多同时存在多少个会话（防止被刷爆内存） */
export const HANDOFF_MAX_SESSIONS = 100;

const TOKEN_PATTERN = /^[a-f0-9]{16,64}$/i;
const IMAGE_DATA_URL = /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i;

/** token 是 16—64 位十六进制，避免被猜到、也避免路径穿越之类的花活 */
export function isValidHandoffToken(token) {
  return typeof token === "string" && TOKEN_PATTERN.test(token);
}

/**
 * 校验手机端上传的图片。
 * @param {unknown} raw 请求体里的 images 字段
 * @returns {{images: Array<{name:string,dataUrl:string}>}|{error:{code:string,message:string}}}
 */
export function normalizeHandoffImages(raw) {
  if (!Array.isArray(raw) || raw.length === 0) {
    return { error: { code: "INVALID_REQUEST", message: "images 必须是非空数组" } };
  }
  if (raw.length > HANDOFF_MAX_UPLOAD_IMAGES) {
    return { error: { code: "INVALID_REQUEST", message: `一次最多上传 ${HANDOFF_MAX_UPLOAD_IMAGES} 张图片` } };
  }
  const images = [];
  for (const item of raw) {
    const dataUrl = typeof item === "string" ? item : item?.dataUrl;
    const name = typeof item === "string" ? "手机图片" : String(item?.name ?? "手机图片");
    if (typeof dataUrl !== "string" || !IMAGE_DATA_URL.test(dataUrl)) {
      return { error: { code: "INVALID_REQUEST", message: "图片必须是 data:image/...;base64 形式" } };
    }
    if (dataUrl.length > HANDOFF_MAX_IMAGE_CHARS) {
      return { error: { code: "INVALID_REQUEST", message: "单张图片过大（约 6MB 上限），请换一张或拍小一点" } };
    }
    images.push({ name: name.replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 80) || "手机图片", dataUrl });
  }
  return { images };
}

/**
 * 内存会话表。
 * @param {{now?:()=>number, ttlMs?:number, maxSessions?:number}} [options]
 */
export function createHandoffStore(options = {}) {
  const now = options.now ?? (() => Date.now());
  const ttlMs = options.ttlMs ?? HANDOFF_TTL_MS;
  const maxSessions = options.maxSessions ?? HANDOFF_MAX_SESSIONS;
  /** @type {Map<string,{token:string,createdAt:number,expiresAt:number,images:Array<{id:string,name:string,dataUrl:string}>>} */
  const sessions = new Map();
  let sequence = 0;

  const sweep = () => {
    const current = now();
    for (const [token, session] of sessions) {
      if (session.expiresAt <= current) sessions.delete(token);
    }
  };

  return {
    /** 新建会话；token 由调用方给（服务端用随机字节生成） */
    create(token) {
      sweep();
      if (sessions.size >= maxSessions) return null;
      const createdAt = now();
      const session = { token, createdAt, expiresAt: createdAt + ttlMs, images: [] };
      sessions.set(token, session);
      return { token, createdAt, expiresAt: session.expiresAt };
    },

    /** 会话是否还在（顺带清掉过期的） */
    has(token) {
      sweep();
      return sessions.has(token);
    },

    /** 只看会话状态、不取走图片（手机端打开页面时用来判断二维码是否还有效） */
    peek(token) {
      sweep();
      const session = sessions.get(token);
      if (!session) return null;
      return { expiresAt: session.expiresAt, pending: session.images.length };
    },

    /** 手机端投递图片；会话不存在 / 已过期返回 null，图片张数超限返回 {error} */
    add(token, images) {
      sweep();
      const session = sessions.get(token);
      if (!session) return null;
      if (session.images.length + images.length > HANDOFF_MAX_IMAGES) {
        return {
          error: {
            code: "HANDOFF_FULL",
            message: `这个二维码已经收了 ${HANDOFF_MAX_IMAGES} 张图，请在电脑上重新生成一个二维码`,
          },
        };
      }
      for (const image of images) {
        sequence += 1;
        session.images.push({ id: `${session.token}-${sequence}`, name: image.name, dataUrl: image.dataUrl });
      }
      return { accepted: images.length, pending: session.images.length, expiresAt: session.expiresAt };
    },

    /** 电脑端取走当前排队的图片（取走即从服务端删除） */
    drain(token) {
      sweep();
      const session = sessions.get(token);
      if (!session) return null;
      const images = session.images;
      session.images = [];
      return { expiresAt: session.expiresAt, images };
    },

    /** 关闭会话（编辑器关掉 / 二维码面板关闭时调用） */
    close(token) {
      return sessions.delete(token);
    },

    get size() {
      sweep();
      return sessions.size;
    },
  };
}
