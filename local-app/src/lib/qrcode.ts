/**
 * 笔记「手机扫码上传」的前端入口：编码逻辑在 shared/qrcode.mjs（与测试同源），这里只补类型转发。
 */
export { encodeQr, QR_MAX_BYTES } from "../../shared/qrcode.mjs";
export type { QrMatrix, QrOptions } from "../../shared/qrcode.mjs";
