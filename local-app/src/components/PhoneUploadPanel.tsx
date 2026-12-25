import { useEffect, useMemo, useRef, useState } from "react";
import {
  HANDOFF_MAX_IMAGES,
  HANDOFF_TTL_MS,
  HandoffError,
  closeHandoff,
  createHandoff,
  drainHandoff,
  handoffImageToFile,
  handoffUrl,
  type HandoffSession,
} from "../lib/handoff";
import { encodeQr } from "../lib/qrcode";

interface Props {
  /** 收到手机发来的图片（已转成 File，交给编辑器走 addImage 压缩入库） */
  onImages: (files: File[]) => void;
  /** 收起面板 */
  onClose: () => void;
}

/** 轮询间隔：手机发完图到出现在编辑器里，最多差这么久 */
const POLL_MS = 1500;
/** 二维码静区（规范要求 4 个模块） */
const QUIET = 4;

type Status = "starting" | "waiting" | "expired" | "error";

/**
 * 笔记编辑器的「手机扫码上传」面板（内嵌在编辑器里，不另开弹层）。
 *
 * 电脑端向服务端要一个一次性 token 并画出二维码；手机扫码打开 `/handoff?token=…`
 * 把图片发回来；这里轮询取走并交给编辑器。图片只在服务端内存里过一下，取走即删。
 */
export default function PhoneUploadPanel({ onImages, onClose }: Props) {
  const [session, setSession] = useState<HandoffSession | null>(null);
  const [status, setStatus] = useState<Status>("starting");
  const [message, setMessage] = useState<string | null>(null);
  const [received, setReceived] = useState(0);
  /** 换一个二维码：加一就会重新申请会话 */
  const [nonce, setNonce] = useState(0);
  // 回调随父组件重渲染会换新引用，用 ref 托住，避免轮询被反复重启
  const onImagesRef = useRef(onImages);

  useEffect(() => {
    onImagesRef.current = onImages;
  }, [onImages]);

  useEffect(() => {
    let cancelled = false;
    let created: HandoffSession | null = null;
    setSession(null);
    setStatus("starting");
    setMessage(null);
    setReceived(0);
    void (async () => {
      try {
        const next = await createHandoff();
        if (cancelled) {
          void closeHandoff(next.token);
          return;
        }
        created = next;
        setSession(next);
        setStatus("waiting");
      } catch (error) {
        if (cancelled) return;
        setStatus("error");
        setMessage(error instanceof Error ? error.message : "二维码生成失败，请稍后再试");
      }
    })();
    return () => {
      cancelled = true;
      if (created) void closeHandoff(created.token);
    };
  }, [nonce]);

  useEffect(() => {
    if (!session) return;
    let stopped = false;
    let timer = 0;
    const tick = async () => {
      if (stopped) return;
      try {
        const drained = await drainHandoff(session.token);
        if (stopped) return;
        if (drained.images.length > 0) {
          onImagesRef.current(drained.images.map(handoffImageToFile));
          setReceived((count) => count + drained.images.length);
        }
        if (Date.now() >= drained.expiresAt) {
          setStatus("expired");
          return;
        }
      } catch (error) {
        if (stopped) return;
        if (error instanceof HandoffError && error.code === "HANDOFF_NOT_FOUND") {
          setStatus("expired");
          return;
        }
        // 网络抖动：下一轮再试；会话过期由本地时间兜底
        if (Date.now() >= session.expiresAt) {
          setStatus("expired");
          return;
        }
      }
      timer = window.setTimeout(tick, POLL_MS);
    };
    timer = window.setTimeout(tick, POLL_MS);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [session]);

  const url = session ? handoffUrl(session.token) : "";
  const qr = useMemo(() => {
    if (!url) return null;
    try {
      return encodeQr(url);
    } catch {
      return null;
    }
  }, [url]);
  const path = useMemo(() => {
    if (!qr) return "";
    let d = "";
    for (let row = 0; row < qr.size; row += 1) {
      for (let col = 0; col < qr.size; col += 1) {
        if (qr.cells[row * qr.size + col]) d += `M${col + QUIET} ${row + QUIET}h1v1h-1z`;
      }
    }
    return d;
  }, [qr]);

  const localOnly = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(window.location.hostname);
  const minutes = Math.round(HANDOFF_TTL_MS / 60000);

  return (
    <div className="phone-upload" data-testid="phone-upload">
      <div className="phone-upload-qr">
        {qr ? (
          <svg
            viewBox={`0 0 ${qr.size + QUIET * 2} ${qr.size + QUIET * 2}`}
            role="img"
            aria-label="手机扫码上传二维码"
            shapeRendering="crispEdges"
          >
            <rect width={qr.size + QUIET * 2} height={qr.size + QUIET * 2} fill="#fff" />
            <path d={path} fill="#000" />
          </svg>
        ) : (
          <span className="phone-upload-placeholder">{status === "starting" ? "生成中…" : "二维码不可用"}</span>
        )}
      </div>
      <div className="phone-upload-text">
        <strong>用手机扫码，把图片发到这条笔记</strong>
        <p>
          手机扫码后拍照或从相册选图，图片会直接出现在上面的图片区；一次最多 {HANDOFF_MAX_IMAGES} 张，{minutes} 分钟内有效。
        </p>
        {localOnly && (
          <p className="phone-upload-warn">
            当前是本机地址，手机扫不到；请改用局域网或线上地址打开这个页面。
          </p>
        )}
        {url && <p className="phone-upload-url">{url}</p>}
        <div className="phone-upload-actions">
          <button
            type="button"
            className="btn"
            onClick={() => setNonce((value) => value + 1)}
            disabled={status === "starting"}
          >
            换一个二维码
          </button>
          <button type="button" className="btn" onClick={onClose}>
            收起
          </button>
        </div>
        {status === "waiting" && received > 0 && (
          <p className="phone-upload-status ok">已收到 {received} 张，可以继续拍。</p>
        )}
        {status === "expired" && (
          <p className="phone-upload-status err" role="alert">
            二维码已过期，点「换一个二维码」继续。
          </p>
        )}
        {status === "error" && (
          <p className="phone-upload-status err" role="alert">
            {message ?? "二维码生成失败，请稍后再试"}
          </p>
        )}
      </div>
    </div>
  );
}
