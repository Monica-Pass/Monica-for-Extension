import { afterEach, describe, expect, it, vi } from "vitest";
import {
  autofillPickerClient,
  formatFilledFieldsSummary,
  parsePickerRequestId,
  PickerRuntimeError,
  splitBreakableText,
  splitOriginDisplay
} from "./picker-client";
import { UNSUPPORTED_COMMAND_ERROR } from "../runtime/messages";

describe("autofill-picker client helpers", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("extracts only valid UUID request IDs from the window URL", () => {
    const id = "550e8400-e29b-41d4-a716-446655440000";
    expect(parsePickerRequestId(`chrome-extension://abc/autofill-picker.html?request=${id}`)).toBe(id);
    expect(parsePickerRequestId("chrome-extension://abc/autofill-picker.html")).toBe("");
    expect(parsePickerRequestId("chrome-extension://abc/autofill-picker.html?request=not-a-uuid")).toBe("");
    expect(parsePickerRequestId("not a url")).toBe("");
  });

  it("splits canonical origins into quiet scheme and emphasized authority", () => {
    expect(splitOriginDisplay("https://accounts.example.com")).toEqual({
      scheme: "https://",
      authority: "accounts.example.com"
    });
    expect(splitOriginDisplay("http://127.0.0.1:8443")).toEqual({
      scheme: "http://",
      authority: "127.0.0.1:8443"
    });
    expect(splitOriginDisplay("malformed-origin")).toEqual({
      scheme: "",
      authority: "malformed-origin"
    });
    expect(splitOriginDisplay("   ")).toEqual({ scheme: "", authority: "" });
  });

  it("splits domains and emails at natural punctuation boundaries for narrow wrapping", () => {
    expect(splitBreakableText("manual.example.test")).toEqual(["manual.", "example.", "test"]);
    expect(splitBreakableText("same-account@example.test")).toEqual(["same-", "account", "@example.", "test"]);
    expect(splitBreakableText("127.0.0.1:8443")).toEqual(["127.", "0.", "0.", "1", ":8443"]);
    expect(splitBreakableText("original.example.org")).toEqual(["original.", "example.", "org"]);
    expect(splitBreakableText("")).toEqual([]);
  });

  it("formats filled field labels cleanly for partial success notices", () => {
    const identity = (key: string) => key;
    expect(formatFilledFieldsSummary({
      filledUsername: true,
      filledPassword: true,
      filledTotp: false,
      filledCustomFields: 0
    }, identity)).toEqual(["用户名", "密码"]);

    expect(formatFilledFieldsSummary({
      filledUsername: false,
      filledPassword: false,
      filledTotp: true,
      filledCustomFields: 2
    }, identity)).toEqual(["验证码", "自定义字段"]);
  });

  it("sends AUTOFILL_PICKER_LIST, AUTOFILL_PICKER_FILL and AUTOFILL_PICKER_CANCEL with typed payloads", async () => {
    const sendMessage = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        data: {
          origin: "https://login.example.com",
          topOrigin: "https://login.example.com",
          expiresAt: Date.now() + 60_000,
          items: [],
          page: 1,
          total: 0
        }
      })
      .mockResolvedValueOnce({
        ok: true,
        data: {
          filledUsername: true,
          filledPassword: true,
          filledTotp: false,
          filledCustomFields: 0,
          associated: true
        }
      })
      .mockResolvedValueOnce({
        ok: true,
        data: { cancelled: true }
      });

    vi.stubGlobal("chrome", { runtime: { sendMessage } });

    const page = await autofillPickerClient.list("req-1", { page: 2, text: "work", passwordLabel: "密码 {0}" });
    expect(page.origin).toBe("https://login.example.com");
    expect(sendMessage).toHaveBeenNthCalledWith(1, {
      type: "AUTOFILL_PICKER_LIST",
      requestId: "req-1",
      query: { page: 2, text: "work", passwordLabel: "密码 {0}" }
    });

    const fill = await autofillPickerClient.fill("req-1", "item-42", true);
    expect(fill.associated).toBe(true);
    expect(sendMessage).toHaveBeenNthCalledWith(2, {
      type: "AUTOFILL_PICKER_FILL",
      requestId: "req-1",
      itemId: "item-42",
      associateOrigin: true
    });

    const cancelled = await autofillPickerClient.cancel("req-1");
    expect(cancelled.cancelled).toBe(true);
    expect(sendMessage).toHaveBeenNthCalledWith(3, {
      type: "AUTOFILL_PICKER_CANCEL",
      requestId: "req-1"
    });
  });

  it("propagates backend errors, codes, and reload-required errors cleanly", async () => {
    const sendMessage = vi.fn()
      .mockResolvedValueOnce({ ok: false, error: "填写请求已失效，请返回网页重新选择输入框。", code: "VAULT_LOCKED" })
      .mockResolvedValueOnce({ ok: false, error: UNSUPPORTED_COMMAND_ERROR });

    vi.stubGlobal("chrome", { runtime: { sendMessage } });

    await expect(autofillPickerClient.list("req-2")).rejects.toMatchObject({
      name: "PickerRuntimeError",
      code: "VAULT_LOCKED"
    });

    try {
      await autofillPickerClient.cancel("req-2");
      expect.unreachable("Expected reload error");
    } catch (cause) {
      expect(cause).toBeInstanceOf(PickerRuntimeError);
      expect((cause as PickerRuntimeError).code).toBe("RUNTIME_RELOAD_REQUIRED");
    }
  });
});
