import { scanQrImage } from "./code-image";

export async function createQrDataUrl(content: string): Promise<string> {
  if (!content.trim()) throw new Error("二维码内容为空。");
  const { default: QRCode } = await import("qrcode");
  return QRCode.toDataURL(content, { width: 240, margin: 2, errorCorrectionLevel: "M", color: { dark: "#111111ff", light: "#ffffffff" } });
}

export const createOtpQrDataUrl = createQrDataUrl;

export async function decodeOtpQrImage(file: Blob): Promise<string> {
  const content = (await scanQrImage(file))?.trim();
  if (!content) throw new Error("图片中没有识别到 OTP 二维码。");
  return content;
}
