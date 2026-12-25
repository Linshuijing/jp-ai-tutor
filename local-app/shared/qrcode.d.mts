export interface QrMatrix {
  /** 版本号（1—10） */
  version: number;
  /** 边长（模块数），等于 17 + version * 4 */
  size: number;
  /** 实际使用的掩码（0—7） */
  mask: number;
  /** 按行展开的深色标记（true = 深色），长度 size * size */
  cells: boolean[];
}

export interface QrOptions {
  /** 传入 0—7 时固定用该掩码（测试用），默认按罚分自动挑选 */
  mask?: number;
}

/** 把文本按 UTF-8 字节编码成二维码矩阵（纠错等级 M，版本 1—10） */
export function encodeQr(text: string, options?: QrOptions): QrMatrix;

/** 版本 1—10 在纠错等级 M 下能放下的最大字节数 */
export const QR_MAX_BYTES: number;
