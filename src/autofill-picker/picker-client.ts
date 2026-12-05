import type { AutofillPickerFillResult, AutofillPickerPage } from "../autofill/picker-contract";
import { translateRuntimeError } from "../i18n/runtime";
import { UNSUPPORTED_COMMAND_ERROR, type ExtensionResponse } from "../runtime/messages";

export interface AutofillPickerQuery {
  page?: number;
  text?: string;
  passwordLabel?: string;
}

type AutofillPickerRequest =
  | { type: "AUTOFILL_PICKER_CHECK"; requestId: string }
  | { type: "AUTOFILL_PICKER_LIST"; requestId: string; query?: AutofillPickerQuery }
  | { type: "AUTOFILL_PICKER_FILL"; requestId: string; itemId: string; associateOrigin: boolean }
  | { type: "AUTOFILL_PICKER_CANCEL"; requestId: string };

export interface OriginDisplayParts {
  scheme: string;
  authority: string;
}

const REQUEST_UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class PickerRuntimeError extends Error {
  constructor(message: string, readonly code?: string) {
    super(message);
    this.name = "PickerRuntimeError";
  }
}

export function parsePickerRequestId(href: string): string {
  try {
    const candidate = new URL(href).searchParams.get("request")?.trim() ?? "";
    return REQUEST_UUID_PATTERN.test(candidate) ? candidate : "";
  } catch {
    return "";
  }
}

export function splitOriginDisplay(rawOrigin: string): OriginDisplayParts {
  const trimmed = rawOrigin.trim();
  if (!trimmed) return { scheme: "", authority: "" };
  try {
    const parsed = new URL(trimmed);
    return {
      scheme: `${parsed.protocol}//`,
      authority: parsed.host || trimmed
    };
  } catch {
    return { scheme: "", authority: trimmed };
  }
}

/**
 * Splits origins, hosts, and usernames at natural punctuation boundaries so
 * narrow viewports and enlarged text wrap between segments instead of mid-word.
 */
export function splitBreakableText(value: string): string[] {
  if (!value) return [];
  const segments: string[] = [];
  let current = "";
  for (let index = 0; index < value.length; index += 1) {
    const ch = value[index]!;
    if ((ch === "@" || ch === ":") && current) {
      segments.push(current);
      current = ch;
      continue;
    }
    current += ch;
    if (
      (ch === "." || ch === "/" || ch === "-" || ch === "_" || ch === "+")
      && index < value.length - 1
    ) {
      segments.push(current);
      current = "";
    }
  }
  if (current) segments.push(current);
  return segments;
}

export function formatFilledFieldsSummary(
  result: Pick<AutofillPickerFillResult, "filledUsername" | "filledPassword" | "filledTotp" | "filledCustomFields">,
  translate: (source: string, params?: Record<string, unknown>) => string
): string[] {
  const fields: string[] = [];
  if (result.filledUsername) fields.push(translate("用户名"));
  if (result.filledPassword) fields.push(translate("密码"));
  if (result.filledTotp) fields.push(translate("验证码"));
  if (result.filledCustomFields > 0) {
    fields.push(translate("自定义字段"));
  }
  return fields;
}

function isTransportFailure(cause: unknown): boolean {
  const message = cause instanceof Error ? cause.message : String(cause);
  return message === "Could not establish connection. Receiving end does not exist."
    || message === "The message port closed before a response was received."
    || message === "A listener indicated an asynchronous response by returning true, but the message channel closed before a response was received";
}

function toRuntimeError(cause: unknown): PickerRuntimeError {
  if (cause instanceof PickerRuntimeError) return cause;
  if (cause instanceof Error && cause.message.includes("Extension context invalidated")) {
    return new PickerRuntimeError(
      translateRuntimeError("Monica 已更新，请重新加载扩展后再解锁。"),
      "RUNTIME_RELOAD_REQUIRED"
    );
  }
  if (isTransportFailure(cause)) {
    return new PickerRuntimeError(
      translateRuntimeError("暂时无法连接 Monica 后台，请稍后重新打开页面。"),
      "RUNTIME_UNAVAILABLE"
    );
  }
  return new PickerRuntimeError(
    translateRuntimeError(cause instanceof Error && cause.message ? cause.message : "插件后台没有返回有效响应。")
  );
}

async function sendPickerMessage<T>(request: AutofillPickerRequest): Promise<T> {
  if (typeof chrome === "undefined" || !chrome.runtime?.sendMessage) {
    throw new PickerRuntimeError(
      translateRuntimeError("请在已安装的 Monica 浏览器插件中打开此页面。"),
      "RUNTIME_UNAVAILABLE"
    );
  }
  let response: ExtensionResponse<T> | undefined;
  try {
    response = await chrome.runtime.sendMessage(request) as ExtensionResponse<T> | undefined;
  } catch (cause) {
    throw toRuntimeError(cause);
  }
  if (!response?.ok) {
    if (response?.error === UNSUPPORTED_COMMAND_ERROR) {
      throw new PickerRuntimeError(
        translateRuntimeError("Monica 已更新，请重新加载扩展后再解锁。"),
        "RUNTIME_RELOAD_REQUIRED"
      );
    }
    throw new PickerRuntimeError(
      translateRuntimeError(response?.error || "插件后台没有返回有效响应。"),
      response?.code
    );
  }
  return response.data;
}

export const autofillPickerClient = {
  check: (requestId: string) =>
    sendPickerMessage<{ expiresAt: number }>({ type: "AUTOFILL_PICKER_CHECK", requestId }),
  list: (requestId: string, query?: AutofillPickerQuery) =>
    sendPickerMessage<AutofillPickerPage>({ type: "AUTOFILL_PICKER_LIST", requestId, query }),
  fill: (requestId: string, itemId: string, associateOrigin: boolean) =>
    sendPickerMessage<AutofillPickerFillResult>({ type: "AUTOFILL_PICKER_FILL", requestId, itemId, associateOrigin }),
  cancel: (requestId: string) =>
    sendPickerMessage<{ cancelled: boolean }>({ type: "AUTOFILL_PICKER_CANCEL", requestId })
};
