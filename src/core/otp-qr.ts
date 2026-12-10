export async function createQrDataUrl(content: string): Promise<string> {
  if (!content.trim()) throw new Error("二维码内容为空。");
  const { default: QRCode } = await import("qrcode");
  return QRCode.toDataURL(content, { width: 240, margin: 2, errorCorrectionLevel: "M", color: { dark: "#111111ff", light: "#ffffffff" } });
}

export const createOtpQrDataUrl = createQrDataUrl;

const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const MAX_BITMAP_PIXELS = 24_000_000;
const MAX_SCAN_EDGE = 1536;

export async function decodeOtpQrImage(file: Blob): Promise<string> {
  if (file.size > MAX_IMAGE_BYTES) throw new Error("二维码图片太大，请裁剪后重试。");
  if (!file.size || file.type === "image/svg+xml") throw new Error("无法读取二维码图片。");
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error("无法读取二维码图片。"); });
  try {
    if (bitmap.width * bitmap.height > MAX_BITMAP_PIXELS) throw new Error("二维码图片太大，请裁剪后重试。");
    const scale = Math.min(1, MAX_SCAN_EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("无法读取二维码图片。");
    try {
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

      const Detector = (globalThis as typeof globalThis & { BarcodeDetector?: BarcodeDetectorConstructor }).BarcodeDetector;
      if (Detector) {
        try {
          const detector = new Detector({ formats: ["qr_code"] });
          const values = await detector.detect(canvas);
          const content = values.find((value) => value.rawValue.trim())?.rawValue.trim();
          if (content) return content;
        } catch {
          // Some browsers expose the API but cannot run its platform detector.
        }
      }
      const { default: scanQr } = await import("jsqr");
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
      const content = scanQr(pixels.data, pixels.width, pixels.height)?.data.trim();
      if (!content) throw new Error("图片中没有识别到 OTP 二维码。");
      return content;
    } finally { canvas.width = canvas.height = 0; }
  } finally { bitmap.close(); }
}

interface BarcodeDetectorConstructor { new(options?: { formats?: string[] }): { detect(source: HTMLCanvasElement): Promise<Array<{ rawValue: string }>> }; }
