import { afterEach, describe, expect, it, vi } from 'vitest';
import { actionPopupApi, backgroundPageURL, isFirefoxExtension, nativeInstallerBrowser } from './browser-platform';
describe('platform capabilities come from the owned extension URL',()=>{
  const firefox={getURL:(p:string)=>`moz-extension://uuid/${p}`};
  const chromium={getURL:(p:string)=>`chrome-extension://id/${p}`};
  afterEach(() => vi.unstubAllGlobals());
  it('selects Firefox despite a spoofed page UA and preserves Chromium choices',()=>{
    expect(isFirefoxExtension(firefox as typeof chrome.runtime)).toBe(true);
    expect(nativeInstallerBrowser(firefox as typeof chrome.runtime,'Edg/1')).toBe('Firefox');
    expect(nativeInstallerBrowser(chromium as typeof chrome.runtime,'Edg/1')).toBe('Edge');
    expect(nativeInstallerBrowser(chromium as typeof chrome.runtime,'Firefox/155')).toBe('Chrome');
    expect(backgroundPageURL(firefox)).toBe('moz-extension://uuid/_generated_background_page.html');
    expect(backgroundPageURL(chromium)).toBe('chrome-extension://id/background.js');
  });
  it('selects the browser-owned action popup API and preserves undefined when unavailable',()=>{
    const firefoxAction={openPopup:vi.fn()};
    const chromeAction={openPopup:vi.fn()};
    vi.stubGlobal('browser',{action:firefoxAction});
    vi.stubGlobal('chrome',{action:chromeAction});
    expect(actionPopupApi(firefox as typeof chrome.runtime)).toBe(firefoxAction);
    expect(actionPopupApi(chromium as typeof chrome.runtime)).toBe(chromeAction);
    vi.stubGlobal('browser',undefined);
    expect(actionPopupApi(firefox as typeof chrome.runtime)).toBe(chromeAction);
    vi.stubGlobal('chrome',{});
    expect(actionPopupApi(chromium as typeof chrome.runtime)).toBeUndefined();
  });
});
