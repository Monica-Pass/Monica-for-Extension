import { describe, expect, it } from "vitest";
import { assertTrustedExtensionPage, assertTrustedManagerPage, assertTrustedUnlockPage, isSecureSensitivePageUrl, requireTrustedWebPageSender } from "./sender-policy";

const runtimeId = "monica-extension-id";
const extensionRoot = `chrome-extension://${runtimeId}/`;

function sender(value: Partial<chrome.runtime.MessageSender>): chrome.runtime.MessageSender {
  return value as chrome.runtime.MessageSender;
}

describe("runtime sender policy", () => {
  it('compares Firefox extension hosts even when URL.origin is opaque outside the browser',()=>{
    const root='moz-extension://12345678-1234-1234-1234-123456789abc/';
    expect(()=>assertTrustedManagerPage(sender({id:runtimeId,url:root+'index.html?surface=sidepanel'}),runtimeId,root)).not.toThrow();
    for(const url of ['moz-extension://attacker/index.html',root+'popup.html',root+'../popup.html','https://attacker/index.html'])
      expect(()=>assertTrustedManagerPage(sender({id:runtimeId,url}),runtimeId,root)).toThrow();
  });
  it("accepts only a same-extension page for privileged commands", () => {
    expect(() => assertTrustedExtensionPage(sender({ id: runtimeId, url: `${extensionRoot}index.html` }), runtimeId, extensionRoot)).not.toThrow();
    expect(() => assertTrustedExtensionPage(sender({ id: "other", url: `${extensionRoot}index.html` }), runtimeId, extensionRoot)).toThrow();
    expect(() => assertTrustedExtensionPage(sender({ id: runtimeId, url: "https://example.com" }), runtimeId, extensionRoot)).toThrow();
    expect(() => assertTrustedExtensionPage(sender({ id: runtimeId, url: `${extensionRoot}index.html`, tab: { id: 1 } as chrome.tabs.Tab }), runtimeId, extensionRoot)).not.toThrow();
  });

  it("binds page commands to a same-extension content script and consistent origin", () => {
    expect(requireTrustedWebPageSender(sender({ id: runtimeId, url: "https://login.example/path", origin: "https://login.example", tab: { id: 7 } as chrome.tabs.Tab, frameId: 2, documentId: "12345678-1234-1234-1234-123456789abc" }), runtimeId)).toEqual({
      tabId: 7,
      frameId: 2,
      documentId: "12345678-1234-1234-1234-123456789abc",
      url: "https://login.example/path",
      origin: "https://login.example"
    });
    expect(() => requireTrustedWebPageSender(sender({ id: "other", url: "https://login.example", tab: { id: 7 } as chrome.tabs.Tab }), runtimeId)).toThrow();
    expect(() => requireTrustedWebPageSender(sender({ id: runtimeId, url: "https://login.example", origin: "https://attacker.example", tab: { id: 7 } as chrome.tabs.Tab }), runtimeId)).toThrow();
    expect(() => requireTrustedWebPageSender(sender({ id: runtimeId, url: "https://login.example", origin: "https://login.example", tab: { id: 7 } as chrome.tabs.Tab, documentId: "" }), runtimeId)).toThrow();
    expect(() => requireTrustedWebPageSender(sender({ id: runtimeId, url: `${extensionRoot}index.html`, tab: { id: 7 } as chrome.tabs.Tab }), runtimeId)).toThrow();
  });

  it("keeps batch transfer commands on the manager page and rejects popup callers", () => {
    expect(() => assertTrustedManagerPage(sender({ id: runtimeId, url: `${extensionRoot}index.html` }), runtimeId, extensionRoot)).not.toThrow();
    expect(() => assertTrustedManagerPage(sender({ id: runtimeId, url: `${extensionRoot}popup.html` }), runtimeId, extensionRoot)).toThrow("管理页");
    expect(() => assertTrustedManagerPage(sender({ id: runtimeId, url: "https://example.com/index.html" }), runtimeId, extensionRoot)).toThrow();
    expect(() => assertTrustedManagerPage(sender({
      id: runtimeId,
      url: "https://example.com/login",
      origin: "https://example.com",
      tab: { id: 7 } as chrome.tabs.Tab,
      frameId: 0
    }), runtimeId, extensionRoot)).toThrow("插件页面");
  });

  it("treats the real side panel as the same trusted manager without granting popup or web pages its privileges", () => {
    expect(() => assertTrustedManagerPage(sender({ id: runtimeId, url: `${extensionRoot}index.html?surface=sidepanel` }), runtimeId, extensionRoot)).not.toThrow();
    expect(() => assertTrustedManagerPage(sender({ id: runtimeId, url: `${extensionRoot}popup.html?surface=sidepanel` }), runtimeId, extensionRoot)).toThrow();
    expect(() => assertTrustedManagerPage(sender({ id: runtimeId, url: "https://synthetic.invalid/index.html?surface=sidepanel" }), runtimeId, extensionRoot)).toThrow();
  });

  it("allows sensitive operations only on HTTPS or exact loopback HTTP", () => {
    expect(isSecureSensitivePageUrl("https://login.example")).toBe(true);
    expect(isSecureSensitivePageUrl("http://localhost:3000")).toBe(true);
    expect(isSecureSensitivePageUrl("http://127.0.0.1:8080")).toBe(true);
    expect(isSecureSensitivePageUrl("http://login.example")).toBe(false);
    expect(isSecureSensitivePageUrl("ftp://login.example")).toBe(false);
  });

  it("restricts unlock pages strictly to top-level manager and toolbar popup URLs", () => {
    const firefoxRoot = 'moz-extension://12345678-1234-1234-1234-123456789abc/';
    for (const [root, origin] of [[extensionRoot, `chrome-extension://${runtimeId}`], [firefoxRoot, undefined]] as const) {
      expect(() => assertTrustedUnlockPage(sender({ id: runtimeId, url: `${root}index.html`, origin, frameId: 0 }), runtimeId, root)).not.toThrow();
      expect(() => assertTrustedUnlockPage(sender({ id: runtimeId, url: `${root}index.html?surface=sidepanel`, origin, frameId: 0 }), runtimeId, root)).not.toThrow();
      expect(() => assertTrustedUnlockPage(sender({ id: runtimeId, url: `${root}popup.html`, origin, frameId: 0, tab: { id: 3 } as chrome.tabs.Tab }), runtimeId, root)).not.toThrow();
      for (const bad of [
        sender({ id: runtimeId, url: `${root}autofill-picker.html`, origin, frameId: 0 }),
        sender({ id: runtimeId, url: `${root}passkey-verify.html`, origin, frameId: 0 }),
        sender({ id: runtimeId, url: `${root}mdbx-offscreen.html`, origin, frameId: 0 }),
        sender({ id: runtimeId, url: `${root}popup.html`, origin, frameId: 1 }),
        sender({ id: runtimeId, url: `${root}index.html/evil`, origin, frameId: 0 }),
        sender({ id: runtimeId, url: `${root}../popup.html`, origin, frameId: 0 }),
        sender({ id: runtimeId, url: `${root}popup.html`, origin: 'https://attacker.example', frameId: 0 }),
        sender({ id: runtimeId, url: `${root}popup.html`, origin: 'null', frameId: 0 }),
        sender({ id: runtimeId, url: 'https://attacker.example/popup.html', origin: 'https://attacker.example', frameId: 0 }),
        sender({ id: 'other', url: `${root}popup.html`, origin, frameId: 0 })
      ]) {
        expect(() => assertTrustedUnlockPage(bad, runtimeId, root)).toThrow();
      }
    }
  });
});
