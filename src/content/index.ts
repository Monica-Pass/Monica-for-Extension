import type { CredentialCaptureInput, ExtensionResponse, PasskeyPromptContext, PasskeyRequest, PasskeyResult, SavePromptContext, WalletFillPayload } from "../runtime/messages";
import { installCredentialCapture } from "./content-lifecycle";
import { fillCredential, scanPageWithFieldContext, type FillCredentialInput } from "./dom";
import { createCurrentFieldContext } from "./field-signature";
import { createFieldContextsForRoot } from "./field-signature";
import { renderSavePrompt } from "./save-prompt";
import { fillWallet, installWalletFocusTracking } from "./wallet-dom";
import { closePasskeyPrompt, renderPasskeyPrompt } from "./passkey-prompt";
import { initializeUiLocale, translateRuntimeError } from "../i18n/runtime";
import { installInlineAutofill } from "./inline-autofill";
import type { InlineAutofillResult } from "../autofill/inline-contract";
import { extensionContextUnavailable, isInvalidatedExtensionError, passkeyFailureGuidance, PASSKEY_REFRESH_GUIDANCE } from '../passkey/diagnostics';
import { renderPasskeyNotice } from './passkey-notice';
import { tr } from '../i18n/runtime';

installWalletFocusTracking();
// Cache application labels while this context can still read extension resources.
// A page may first request a Passkey only after the extension has been reloaded.
void initializeUiLocale().catch(() => undefined);
const inlineAutofill = installInlineAutofill({
  query: sessionId => sendRuntime<InlineAutofillResult>({ type: "AUTOFILL_INLINE_QUERY", sessionId }),
  fill: (sessionId, itemId) => sendRuntime({ type: "AUTOFILL_INLINE_FILL", sessionId, itemId }),
  openManager: sessionId => sendRuntime({ type: "AUTOFILL_INLINE_OPEN", sessionId }),
  openPicker: sessionId => sendRuntime({ type: "AUTOFILL_PICKER_OPEN", sessionId })
});

chrome.runtime.onMessage.addListener((message: { type?: string; reason?: string; credential?: FillCredentialInput; context?: SavePromptContext | null; wallet?: WalletFillPayload; expectedOrigin?: string; candidateId?: string; sessionId?: string }, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || !sender.url?.startsWith(chrome.runtime.getURL("")) || sender.tab !== undefined) return false;
  if (message?.type === "MONICA_INLINE_HOLD" && message.sessionId) {
    sendResponse({ ok: inlineAutofill.holdForPicker(message.sessionId) });
    return false;
  }
  if (message?.type === "MONICA_PICKER_CONTEXT" && message.sessionId) {
    void inlineAutofill.pickerContext(message.sessionId).then(context => sendResponse({ ok: Boolean(context), context })).catch(() => sendResponse({ ok: false }));
    return true;
  }
  if (message?.type === "MONICA_PICKER_CANCEL" && message.sessionId) {
    inlineAutofill.cancelPicker(message.sessionId);
    sendResponse({ ok: true });
    return false;
  }
  if (message?.type === "MONICA_FILL_PICKER_CREDENTIAL" && message.sessionId) {
    if (message.expectedOrigin !== location.origin) return void sendResponse({ ok: false });
    sendResponse(inlineAutofill.applyPickerCredential(message.sessionId, message.credential || {}));
    return false;
  }
  if (message?.type === "MONICA_INLINE_INVALIDATE") {
    if (message.reason === "items-changed") inlineAutofill.refreshCandidates();
    else inlineAutofill.dismiss();
    return false;
  }
  if (message?.type === "MONICA_INLINE_GET_FIELD_CONTEXT" && message.sessionId) {
    void inlineAutofill.fieldContext(message.sessionId).then(context => sendResponse({ ok: Boolean(context), context })).catch(() => sendResponse({ ok: false }));
    return true;
  }
  if (message?.type === "MONICA_FILL_INLINE_CREDENTIAL" && message.sessionId) {
    if (message.expectedOrigin !== location.origin) return void sendResponse({ ok: false, error: "页面来源已变化，已阻止填充。" });
    sendResponse(inlineAutofill.applyCredential(message.sessionId, message.credential || {}));
    return false;
  }
  if (message?.type === "MONICA_SCAN_PAGE") {
    void scanPageWithFieldContext().then(sendResponse).catch(() => sendResponse({ ok: false }));
    return true;
  }
  if (message?.type === "MONICA_GET_FIELD_CONTEXT") {
    void createCurrentFieldContext().then((context) => sendResponse({ ok: true, context })).catch(() => sendResponse({ ok: false }));
    return true;
  }
  if (message?.type === "MONICA_FILL_CREDENTIAL") {
    if (message.expectedOrigin !== location.origin) return void sendResponse({ ok: false, error: "页面来源已变化，已阻止填充。" });
    sendResponse(fillCredential(message.credential || {}));
    return false;
  }
  if (message?.type === "MONICA_FILL_WALLET" && message.wallet) {
    if (message.expectedOrigin !== location.origin) return void sendResponse({ ok: false, error: "页面来源已变化，已阻止敏感信息填充。" });
    sendResponse(fillWallet(message.wallet));
    return false;
  }
  if (message?.type === "MONICA_SHOW_SAVE_PROMPT" && message.context !== undefined) {
    if (message.context) inlineAutofill.dismiss();
    void showPrompt(message.context).catch((error) => { console.warn("[Monica] Save prompt failed:", error instanceof Error ? error.message : "unknown error"); });
    return false;
  }
  if (message?.type === "MONICA_CANCEL_PASSKEY" && message.candidateId) {
    const active = [...activePasskeyRequests.values()].find((request) => request.candidateId === message.candidateId);
    if (active) active.cancelFromBackground();
    else pendingBackgroundPasskeyCancellations.add(message.candidateId);
    window.setTimeout(() => pendingBackgroundPasskeyCancellations.delete(message.candidateId!), 120_000);
    return false;
  }
  return false;
});

installCredentialCapture({ onCandidate: submitCandidate, onUsernameContext: rememberUsernameContext });

if (window.top === window) void restorePendingPrompt();

interface PasskeyCancellationReason { message: string; name: "AbortError" | "NotAllowedError" | "NotSupportedError"; }
const activePasskeyRequests = new Map<string, { candidateId: string; dismiss: (reason?: PasskeyCancellationReason) => Promise<boolean>; cancelFromBackground: () => void }>();
const pendingPasskeyCancellations = new Map<string, PasskeyCancellationReason>();
const pendingBackgroundPasskeyCancellations = new Set<string>();
let currentPasskeyRequestId: string | undefined;

window.addEventListener("message", (event) => {
  if (event.source !== window || event.origin !== location.origin || !event.data?.requestId) return;
  const requestId = String(event.data.requestId);
  if (requestId.length > 128) return;
  if ((event.data.source === 'monica-passkey-ready-check' || event.data.source === 'monica-passkey-page') && extensionContextUnavailable()) {
    renderPasskeyNotice(PASSKEY_REFRESH_GUIDANCE);
    window.postMessage({ source: 'monica-passkey-extension', requestId, error: tr(PASSKEY_REFRESH_GUIDANCE), name: 'NotAllowedError' }, location.origin);
    return;
  }
  if (event.data.source === "monica-passkey-ready-check") {
    window.postMessage({ source: "monica-passkey-extension", requestId, ready: true }, location.origin);
    return;
  }
  if (event.data.source === "monica-passkey-page-cancel") {
    const reason = cancellationReason(event.data);
    const active = activePasskeyRequests.get(requestId);
    if (active) void active.dismiss(reason).then((cancelled) => { if (cancelled) closePasskeyPrompt(); });
    else pendingPasskeyCancellations.set(requestId, reason);
    window.setTimeout(() => pendingPasskeyCancellations.delete(requestId), 120_000);
    return;
  }
  if (event.data.source !== "monica-passkey-page") return;
  if (requestId.length > 128 || !isBoundedBridgeRequest(event.data.request)) {
    window.postMessage({ source: "monica-passkey-extension", requestId: requestId.slice(0, 128), error: "Passkey 请求格式无效或过大。", name: "DataError" }, location.origin);
    return;
  }
  window.postMessage({ source: "monica-passkey-extension", requestId, ack: true }, location.origin);
  void handlePasskeyRequest(requestId, event.data.request as PasskeyRequest);
});
window.postMessage({ source: "monica-passkey-extension", ready: true }, location.origin);

async function handlePasskeyRequest(requestId: string, request: PasskeyRequest): Promise<void> {
  inlineAutofill.dismiss();
  if (currentPasskeyRequestId && currentPasskeyRequestId !== requestId) {
    window.postMessage({ source: "monica-passkey-extension", requestId, error: "已有另一个 Passkey 请求正在处理。", name: "NotAllowedError" }, location.origin);
    return;
  }
  currentPasskeyRequestId = requestId;
  try {
    await initializeUiLocale();
    let context = await sendRuntime<PasskeyPromptContext>({ type: "PASSKEY_BEGIN", request });
    let settled = false;
    let accepting = false;
    let requestedCancellation: PasskeyCancellationReason | undefined;
    let dismissalInFlight: Promise<boolean> | undefined;
    const finish = () => {
      activePasskeyRequests.delete(requestId);
      pendingPasskeyCancellations.delete(requestId);
      if (currentPasskeyRequestId === requestId) currentPasskeyRequestId = undefined;
    };
    const rejectPage = (reason: PasskeyCancellationReason | { message: string; name: "InvalidStateError" | "NotSupportedError" }) => {
      if (settled) return;
      settled = true;
      finish();
      window.postMessage({ source: "monica-passkey-extension", requestId, error: reason.message, name: reason.name }, location.origin);
    };
    const resolvePage = (result: PasskeyResult) => {
      if (settled) return;
      settled = true;
      finish();
      window.postMessage({ source: "monica-passkey-extension", requestId, result }, location.origin);
    };
    const resolveDismissal = async (reason: PasskeyCancellationReason): Promise<boolean> => {
      const deadline = Math.max(context.expiresAt, Date.now()) + 125_000;
      while (!settled && Date.now() < deadline) {
        try {
          const result = await sendRuntimeWithTransportRetry<{ cancelled: boolean; pending?: boolean; result?: PasskeyResult }>({ type: "PASSKEY_DISMISS", candidateId: context.candidateId }, 2);
          if (result.result) {
            resolvePage(result.result);
            closePasskeyPrompt();
            return false;
          }
          if (result.cancelled !== false) {
            rejectPage(requestedCancellation || reason);
            return true;
          }
          if (!result.pending) return false;
        } catch {
          if (!accepting) {
            rejectPage(requestedCancellation || reason);
            return true;
          }
        }
        await new Promise((resolve) => window.setTimeout(resolve, 100));
      }
      if (!settled) {
        rejectPage(requestedCancellation || reason);
        return true;
      }
      return false;
    };
    const dismiss = (reason: PasskeyCancellationReason = { message: "用户取消了 Passkey 操作。", name: "NotAllowedError" }): Promise<boolean> => {
      if (settled) return Promise.resolve(false);
      if (!requestedCancellation || reason.name === "AbortError") requestedCancellation = reason;
      if (dismissalInFlight) return dismissalInFlight;
      dismissalInFlight = resolveDismissal(requestedCancellation).finally(() => { dismissalInFlight = undefined; });
      return dismissalInFlight;
    };
    const cancelFromBackground = () => {
      if (settled) return;
      rejectPage({ message: "密码库已锁定，Passkey 请求已取消。", name: "NotAllowedError" });
      closePasskeyPrompt();
    };
    activePasskeyRequests.set(requestId, { candidateId: context.candidateId, dismiss, cancelFromBackground });
    if (pendingBackgroundPasskeyCancellations.delete(context.candidateId)) return void cancelFromBackground();
    const pendingCancellation = pendingPasskeyCancellations.get(requestId);
    if (pendingCancellation) return void await dismiss(pendingCancellation);
    renderPasskeyPrompt(context, async (itemId, providerId, useNativeAuthenticator) => {
      if (settled) return;
      if (useNativeAuthenticator && context.operation === "get") {
        // Release Monica's pending request before MAIN resumes the original native get.
        const cancelled = await dismiss({ message: "已选择系统 Passkey 验证器。", name: "NotSupportedError" });
        if (cancelled) closePasskeyPrompt();
        return;
      }
      accepting = true;
      let result: PasskeyResult;
      try {
        if (context.unlockRequired) {
          context = await sendRuntimeWithTransportRetry<PasskeyPromptContext>({ type: "PASSKEY_UNLOCK_CONTINUE", candidateId: context.candidateId }, 2);
          accepting = false;
          if (settled) return;
          if (requestedCancellation) { await dismiss(requestedCancellation); return; }
          return context;
        }
        result = await sendRuntimeWithTransportRetry<PasskeyResult>({ type: "PASSKEY_ACCEPT", candidateId: context.candidateId, itemId, providerId }, 2);
      } catch (error) {
        if (settled) return;
        if (isInvalidatedExtensionError(error)) {
          rejectPage({ message: tr(PASSKEY_REFRESH_GUIDANCE), name: 'NotAllowedError' });
          closePasskeyPrompt();
          renderPasskeyNotice([PASSKEY_REFRESH_GUIDANCE, passkeyFailureGuidance('PASSKEY_COMMIT_UNKNOWN')]);
          return;
        }
        if (error instanceof RuntimeRequestError && error.code === "PASSKEY_UNAVAILABLE") {
          rejectPage({ message: error.message, name: "NotSupportedError" });
          closePasskeyPrompt();
          renderPasskeyNotice(passkeyFailureGuidance(error.code));
          return;
        }
        if (error instanceof RuntimeRequestError && (error.code === "PASSKEY_CANCELLED" || error.code === "PASSKEY_EXCLUDED")) {
          const reason = error.code === "PASSKEY_EXCLUDED"
            ? { message: error.message, name: "InvalidStateError" as const }
            : requestedCancellation || { message: error.message, name: "NotAllowedError" as const };
          rejectPage(reason);
          closePasskeyPrompt();
          if (error.code === 'PASSKEY_EXCLUDED') renderPasskeyNotice(passkeyFailureGuidance(error.code));
          return;
        }
        if (error instanceof RuntimeRequestError && error.code !== "PASSKEY_COMMIT_UNKNOWN") accepting = false;
        if (requestedCancellation) {
          const cancelled = await dismiss(requestedCancellation);
          if (cancelled) closePasskeyPrompt();
          if (settled) return;
        }
        throw error;
      }
      if (settled) return;
      resolvePage(result);
    }, async () => { await dismiss(); });
  } catch (error) {
    activePasskeyRequests.delete(requestId);
    if (currentPasskeyRequestId === requestId) currentPasskeyRequestId = undefined;
    const cancellation = pendingPasskeyCancellations.get(requestId);
    pendingPasskeyCancellations.delete(requestId);
    if (!cancellation && isInvalidatedExtensionError(error)) {
      renderPasskeyNotice(PASSKEY_REFRESH_GUIDANCE);
      window.postMessage({ source: 'monica-passkey-extension', requestId, error: tr(PASSKEY_REFRESH_GUIDANCE), name: 'NotAllowedError' }, location.origin);
      return;
    }
    const code = error instanceof RuntimeRequestError ? error.code : undefined;
    if (!cancellation && code && code !== 'PASSKEY_CANCELLED') renderPasskeyNotice(passkeyFailureGuidance(code));
    const name = cancellation?.name || (code === "PASSKEY_EXCLUDED"
      ? "InvalidStateError"
      : code === "VAULT_LOCKED" || code === "PASSKEY_UNAVAILABLE" || !(error instanceof RuntimeRequestError)
        ? "NotSupportedError"
        : "NotAllowedError");
    window.postMessage({ source: "monica-passkey-extension", requestId, error: cancellation?.message || (error instanceof Error ? error.message : "Passkey 请求失败。"), name }, location.origin);
  }
}

function cancellationReason(input: Record<string, unknown>): PasskeyCancellationReason {
  return {
    message: typeof input.message === "string" && input.message.length <= 512 ? input.message : "Passkey 请求已取消。",
    name: input.name === "AbortError" ? "AbortError" : "NotAllowedError"
  };
}

function isBoundedBridgeRequest(request: unknown): request is PasskeyRequest {
  if (!request || typeof request !== "object") return false;
  try {
    return JSON.stringify(request).length <= 64 * 1024;
  } catch {
    return false;
  }
}

async function submitCandidate(candidate: CredentialCaptureInput, root: ParentNode): Promise<void> {
  try {
    const contexts = await createFieldContextsForRoot(root);
    const context = await sendRuntime<SavePromptContext | null>({ type: "CREDENTIAL_CAPTURE", candidate: { ...candidate, fieldSignatures: [...new Set(contexts.map((field) => field.signature))] } });
    if (window.top === window) void showPrompt(context).catch((error) => { console.warn("[Monica] Save prompt failed:", error instanceof Error ? error.message : "unknown error"); });
  } catch (error) {
    // Locked vaults and unsupported pages fail closed without retaining the password in page state.
    console.warn("[Monica] Credential candidate rejected:", error instanceof Error ? error.message : "unknown error");
  }
}

function rememberUsernameContext(username: string): void {
  void sendRuntime({ type: "CREDENTIAL_USERNAME_REMEMBER", username }).catch(() => {
    // Locked vaults and pages navigating away do not retain username context.
  });
}

async function restorePendingPrompt(): Promise<void> {
  try {
    const context = await sendRuntime<SavePromptContext | null>({ type: "CREDENTIAL_PENDING" });
    if (context) void showPrompt(context).catch((error) => { console.warn("[Monica] Save prompt failed:", error instanceof Error ? error.message : "unknown error"); });
  } catch {
    // No pending candidate is the normal case.
  }
}

let savePromptGeneration = 0;
async function showPrompt(context: SavePromptContext | null): Promise<void> {
  const generation = ++savePromptGeneration;
  if (!context) {
    document.getElementById("monica-save-prompt-host")?.remove();
    return;
  }
  await initializeUiLocale();
  if (generation !== savePromptGeneration) return;
  // Clicking Passkey on a populated login form can also trigger password capture.
  // Its async result must not replace (and cancel) the active WebAuthn ceremony.
  if (currentPasskeyRequestId) return;
  renderSavePrompt(context, {
    accept: (providerId, existingItemId) => sendRuntime<{ action: "saved" | "updated"; title: string; providerName: string; syncPending: boolean }>({ type: "CREDENTIAL_ACCEPT", candidateId: context.candidateId, providerId, existingItemId }),
    dismiss: () => sendRuntime({ type: "CREDENTIAL_DISMISS", candidateId: context.candidateId })
  });
}

async function sendRuntime<T>(request: unknown): Promise<T> {
  const response = await chrome.runtime.sendMessage(request) as ExtensionResponse<T>;
  if (!response?.ok) throw new RuntimeRequestError(translateRuntimeError(response?.error || "Monica 后台操作失败。"), response?.code);
  return response.data;
}

async function sendRuntimeWithTransportRetry<T>(request: unknown, retries: number): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await sendRuntime<T>(request);
    } catch (error) {
      if (error instanceof RuntimeRequestError || isInvalidatedExtensionError(error) || attempt === retries) throw error;
      lastError = error;
      await new Promise((resolve) => window.setTimeout(resolve, 25 * (attempt + 1)));
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Monica 后台通信中断。");
}

class RuntimeRequestError extends Error {
  constructor(message: string, readonly code?: string) { super(message); }
}
