export interface WebPageSenderContext {
  tabId: number;
  frameId: number;
  documentId: string;
  url: string;
  origin: string;
}

export function assertTrustedExtensionPage(
  sender: chrome.runtime.MessageSender,
  runtimeId: string,
  extensionRoot: string
): void {
  if (sender.id !== runtimeId || !sender.url?.startsWith(extensionRoot)) {
    throw new Error("此命令只允许 Monica 插件页面调用。");
  }
}

export function assertTrustedManagerPage(
  sender: chrome.runtime.MessageSender,
  runtimeId: string,
  extensionRoot: string,
  managerPath = "/index.html"
): void {
  assertTrustedExtensionPage(sender, runtimeId, extensionRoot);
  let actual: URL;
  try {
    actual = new URL(sender.url || "");
  } catch {
    throw new Error("此命令只允许 Monica 管理页调用。");
  }
  const manager = new URL(`${extensionRoot}${managerPath.replace(/^\//, "")}`);
  if (actual.origin !== manager.origin || actual.pathname !== manager.pathname) {
    throw new Error("此命令只允许 Monica 管理页调用。");
  }
}

export function assertTrustedUnlockPage(
  sender: chrome.runtime.MessageSender,
  runtimeId: string,
  extensionRoot: string
): void {
  assertTrustedExtensionPage(sender, runtimeId, extensionRoot);
  let actual: URL;
  let expected: URL;
  try {
    actual = new URL(sender.url || "");
    expected = new URL(extensionRoot);
  } catch {
    throw new Error("此命令只允许 Monica 管理页或工具栏弹窗调用。");
  }
  const canonicalOrigin = actual.origin === "null" ? `${actual.protocol}//${actual.host}` : actual.origin;
  const rawPath = (sender.url || "").slice(extensionRoot.length).split(/[?#]/, 1)[0];
  if (
    actual.protocol !== expected.protocol ||
    actual.host !== expected.host ||
    (sender.origin !== undefined && sender.origin !== canonicalOrigin) ||
    (rawPath !== "index.html" && rawPath !== "popup.html") ||
    (actual.pathname !== "/index.html" && actual.pathname !== "/popup.html") ||
    (sender.frameId ?? 0) !== 0
  ) {
    throw new Error("此命令只允许 Monica 管理页或工具栏弹窗调用。");
  }
}

export function requireTrustedWebPageSender(sender: chrome.runtime.MessageSender, runtimeId: string): WebPageSenderContext {
  let parsed: URL;
  try {
    parsed = new URL(sender.url || "");
  } catch {
    throw new Error("此命令只允许 Monica 网页内容脚本调用。");
  }
  const frameId = sender.frameId ?? 0;
  const documentId = sender.documentId || "";
  if (
    sender.id !== runtimeId ||
    sender.tab?.id === undefined ||
    !Number.isInteger(sender.tab.id) ||
    sender.tab.id < 0 ||
    !Number.isInteger(frameId) ||
    frameId < 0 ||
    !/^[0-9a-f-]{16,64}$/i.test(documentId) ||
    (parsed.protocol !== "https:" && parsed.protocol !== "http:") ||
    (sender.origin !== undefined && sender.origin !== parsed.origin)
  ) {
    throw new Error("此命令只允许 Monica 网页内容脚本调用。");
  }
  return { tabId: sender.tab.id, frameId, documentId, url: parsed.toString(), origin: parsed.origin };
}

export function isSecureSensitivePageUrl(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  return url.protocol === "https:" || (url.protocol === "http:" && isLoopbackHost(url.hostname));
}

function isLoopbackHost(hostname: string): boolean {
  return hostname === "localhost" || hostname === "[::1]" || /^127(?:\.\d{1,3}){3}$/.test(hostname);
}
