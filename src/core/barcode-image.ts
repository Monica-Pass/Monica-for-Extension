import { withCodeImage } from "./code-image";
import type { DecodeHintType as ZXingHint } from "@zxing/library";

export async function decodeBarcodeImage(file: Blob): Promise<{ text: string; mode: "qr" | "code128" }> {
  return withCodeImage(file, async (_canvas, pixels) => {
    const { BarcodeFormat, BinaryBitmap, DecodeHintType, HybridBinarizer, MultiFormatReader, RGBLuminanceSource, NotFoundException } =
      await import("@zxing/library");
    // Match the formats accepted by Android's general scanner. The saved item stores text;
    // its existing display modes remain QR and Code 128.
    const formats = [BarcodeFormat.QR_CODE, BarcodeFormat.CODE_128, BarcodeFormat.CODE_39, BarcodeFormat.CODE_93,
      BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E,
      BarcodeFormat.ITF, BarcodeFormat.CODABAR, BarcodeFormat.DATA_MATRIX, BarcodeFormat.AZTEC, BarcodeFormat.PDF_417];
    const reader = new MultiFormatReader();
    reader.setHints(new Map<ZXingHint, unknown>([[DecodeHintType.POSSIBLE_FORMATS, formats], [DecodeHintType.TRY_HARDER, true]]));
    const { data, width, height } = pixels();
    const luminance = new Uint8ClampedArray(width * height);
    for (let i = 0; i < luminance.length; i++) {
      const offset = i * 4;
      luminance[i] = (data[offset] + 2 * data[offset + 1] + data[offset + 2]) >> 2;
    }
    function read(luma: Uint8ClampedArray, w: number, h: number) {
      try {
        return reader.decodeWithState(new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(luma, w, h))));
      } catch (error) {
        if (!(error instanceof NotFoundException)) throw error;
        return undefined;
      }
    }
    let result = read(luminance, width, height);
    if (!result) {
      // The RGB array source cannot rotate itself. Try the other orientation for linear barcodes.
      const turned = new Uint8ClampedArray(luminance.length);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) turned[x * height + height - 1 - y] = luminance[y * width + x];
      }
      result = read(turned, height, width);
    }
    const text = result?.getText().trim();
    if (!text) throw new Error("图片中没有识别到条码。");
    return { text, mode: result?.getBarcodeFormat() === BarcodeFormat.CODE_128 ? "code128" : "qr" };
  });
}
