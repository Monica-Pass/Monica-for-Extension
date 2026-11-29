import { describe, expect, it } from "vitest";
import { createCode128DataUrl } from "./barcode";
import bwipjs from 'bwip-js';

describe("local barcode rendering", () => {
  it("renders a Code 128 payload as a local SVG data URL", async () => {
    const dataUrl = await createCode128DataUrl("MONICA-123456789");
    expect(dataUrl).toMatch(/^data:image\/svg\+xml;base64,/);
    expect(atob(dataUrl.split(",")[1])).toContain("<svg");
  });

  it("rejects an empty or oversized payload", async () => {
    await expect(createCode128DataUrl(" ")).rejects.toThrow(/为空/);
    await expect(createCode128DataUrl("x".repeat(4_097))).rejects.toThrow(/过长/);
  });

  it.each(['MONICA-123456789', '01234567890123456789', 'aBc!#$%&()[]{}<>', 'A'.repeat(80)])('preserves the complete previous SVG for %s', async text => {
    const previous = bwipjs.toSVG({ bcid: 'code128', text, scale: 3, height: 18, includetext: true,
      textxalign: 'center', paddingwidth: 8, paddingheight: 6, backgroundcolor: 'ffffff', barcolor: '111111', textcolor: '111111' });
    const actual = await createCode128DataUrl(text);
    expect(new TextDecoder().decode(Uint8Array.from(atob(actual.split(',')[1]), char => char.charCodeAt(0)))).toBe(previous);
  });

  it.each(['A'.repeat(4000), '不可编码', '\u0000'])('preserves upstream rejection for unsupported input', async text => {
    let previous: string | undefined;
    try { bwipjs.toSVG({ bcid: 'code128', text }); } catch (error) { previous = (error as Error).message; }
    if (previous) await expect(createCode128DataUrl(text)).rejects.toThrow(previous);
    else expect(await createCode128DataUrl(text)).toMatch(/^data:image\/svg\+xml;base64,/);
  });
});
