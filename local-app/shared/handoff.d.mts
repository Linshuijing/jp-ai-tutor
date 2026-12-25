/** 会话有效期（毫秒） */
export const HANDOFF_TTL_MS: number;
/** 一个会话累计最多接收多少张图（取走的不计入） */
export const HANDOFF_MAX_IMAGES: number;
/** 单张图片 data URL 的最大字符数 */
export const HANDOFF_MAX_IMAGE_CHARS: number;
/** 手机端一次请求最多带几张图 */
export const HANDOFF_MAX_UPLOAD_IMAGES: number;
/** 手机端一次上传请求体上限（字节） */
export const HANDOFF_UPLOAD_BODY_BYTES: number;
/** 全局最多同时存在多少个会话 */
export const HANDOFF_MAX_SESSIONS: number;

export interface HandoffImage {
  name: string;
  dataUrl: string;
}

export interface HandoffStoredImage extends HandoffImage {
  id: string;
}

export interface HandoffErrorShape {
  code: string;
  message: string;
}

export function isValidHandoffToken(token: unknown): boolean;

export function normalizeHandoffImages(
  raw: unknown,
): { images: HandoffImage[] } | { error: HandoffErrorShape };

export interface HandoffSessionInfo {
  token: string;
  createdAt: number;
  expiresAt: number;
}

export interface HandoffStore {
  create(token: string): HandoffSessionInfo | null;
  has(token: string): boolean;
  peek(token: string): { expiresAt: number; pending: number } | null;
  add(
    token: string,
    images: HandoffImage[],
  ): { accepted: number; pending: number; expiresAt: number } | { error: HandoffErrorShape } | null;
  drain(token: string): { expiresAt: number; images: HandoffStoredImage[] } | null;
  close(token: string): boolean;
  readonly size: number;
}

export function createHandoffStore(options?: {
  now?: () => number;
  ttlMs?: number;
  maxSessions?: number;
}): HandoffStore;
