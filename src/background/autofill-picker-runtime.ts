import { assertExtensionPage, assertWebPageSender } from './request-access';
import type { CommandHandlers } from './command-router';
import type { ExtensionRequest } from '../runtime/messages';
import type { SecureVaultService } from '../security/secure-vault-service';
import type { CommandEffects } from './command-effects';
import { isSecureSensitivePageUrl } from '../runtime/sender-policy';
import { currentFrameDocument } from '../runtime/document-target';
import { isFirefoxExtension } from '../runtime/browser-platform';
import { assertInlineSessionId } from '../autofill/inline-contract';
import { readInlineAutofillEnabled, INLINE_AUTOFILL_ENABLED_KEY } from '../autofill/inline-preferences';
import { AUTOFILL_PICKER_EXPIRED, AUTOFILL_PICKER_TTL_MS, type AutofillPickerFillResult, type AutofillPickerPage } from '../autofill/picker-contract';
import { normalizeLoginSummaryQuery, type LoginSummaryPage } from '../autofill/login-summaries';
import { normalizeBlockedFieldSignature } from '../autofill/field-policy';
import { isAutofillBlocked } from '../autofill/site-policy';
import { isLoginItem } from '../core/model';
import { resolveLoginOtp } from '../core/login-otp';
import { websiteAutofillFields } from '../autofill/custom-fields';

interface Dependencies {
  service: Pick<SecureVaultService, 'status' | 'readAutofillContext' | 'dispatchAutofill' | 'listLoginSummaries' | 'consumeHotp' | 'getItem' | 'upsertItem'>;
  afterRuntimeRequest: CommandEffects['afterRuntimeRequest'];
}
type PickerRequest = Extract<ExtensionRequest, { type: 'AUTOFILL_PICKER_OPEN' | 'AUTOFILL_PICKER_LIST' | 'AUTOFILL_PICKER_FILL' | 'AUTOFILL_PICKER_CANCEL' | 'AUTOFILL_PICKER_CHECK' }>;
interface Pending {
  id: string;
  sessionId: string;
  vaultSession: string;
  tabId: number;
  windowId: number;
  frameId: number;
  documentId: string;
  topDocumentId: string;
  url: string;
  topUrl: string;
  signature: string;
  expiresAt: number;
  pickerTab?: number;
  pickerWindow?: number;
  filling: boolean;
}
const SESSION_KEY = 'monica.secureVault.session.v1';

/** Deliberately ephemeral: a worker restart revokes every manual fill grant. */
export function createAutofillPickerRuntime(deps: Dependencies) {
  const pending = new Map<string, Pending>();
  const fail = () => new Error(AUTOFILL_PICKER_EXPIRED);

  async function sessionId() {
    const value = (await chrome.storage.session.get(SESSION_KEY))[SESSION_KEY] as { id?: string; expiresAt?: number } | undefined;
    if (!value?.id || !value.expiresAt || value.expiresAt <= Date.now()) throw fail();
    return value.id;
  }
  function active(p: Pending) {
    if (pending.get(p.id) !== p || Date.now() >= p.expiresAt) throw fail();
  }
  async function authorized(p: Pending) {
    active(p);
    if (await sessionId() !== p.vaultSession || !await readInlineAutofillEnabled()) throw fail();
    active(p);
  }
  function cancel(p: Pending) {
    pending.delete(p.id);
    void chrome.tabs.sendMessage(p.tabId, { type: 'MONICA_PICKER_CANCEL', sessionId: p.sessionId }, { documentId: p.documentId }).catch(() => undefined);
  }
  function senderRequest(requestId: string, sender: chrome.runtime.MessageSender) {
    assertExtensionPage(sender);
    const p = pending.get(requestId);
    if (!p || sender.frameId !== 0 || sender.tab?.id !== p.pickerTab || sender.tab?.windowId !== p.pickerWindow
      || sender.url !== chrome.runtime.getURL(`autofill-picker.html?request=${p.id}`)) throw fail();
    active(p);
    return p;
  }
  async function target(p: Pending) {
    await authorized(p);
    const [tab, frame, top] = await Promise.all([
      chrome.tabs.get(p.tabId), chrome.webNavigation.getFrame({ tabId: p.tabId, frameId: p.frameId }),
      chrome.webNavigation.getFrame({ tabId: p.tabId, frameId: 0 })
    ]);
    if (!tab.active || tab.windowId !== p.windowId
      || !currentFrameDocument(frame, p.documentId, isFirefoxExtension()) || frame.url !== p.url
      || !currentFrameDocument(top, p.topDocumentId, isFirefoxExtension()) || top.url !== p.topUrl
      || !isSecureSensitivePageUrl(frame.url) || !isSecureSensitivePageUrl(top.url)) throw fail();
    const response = await chrome.tabs.sendMessage(p.tabId, { type: 'MONICA_PICKER_CONTEXT', sessionId: p.sessionId }, { documentId: p.documentId });
    if (!response?.ok || response.context?.signature !== p.signature) throw fail();
    await authorized(p);
    return normalizeBlockedFieldSignature({ ...response.context, blockedAt: new Date().toISOString() });
  }
  async function policy(p: Pending) {
    const context = await deps.service.readAutofillContext('');
    if (context.locked || context.blockedFieldSignatures.includes(p.signature)
      || [p.url, p.topUrl].some(url => isAutofillBlocked(url, { blockedHosts: context.blockedHosts, saveBlockedHosts: [] }))) throw fail();
    return context;
  }
  async function open(request: Extract<PickerRequest, { type: 'AUTOFILL_PICKER_OPEN' }>, sender: chrome.runtime.MessageSender) {
    const source = assertWebPageSender(sender);
    assertInlineSessionId(request.sessionId);
    if (!await readInlineAutofillEnabled() || await deps.service.status() !== 'unlocked') throw fail();
    const vaultSession = await sessionId();
    const [tab, frame, top] = await Promise.all([
      chrome.tabs.get(source.tabId), chrome.webNavigation.getFrame({ tabId: source.tabId, frameId: source.frameId }),
      chrome.webNavigation.getFrame({ tabId: source.tabId, frameId: 0 })
    ]);
    if (!tab.active || tab.windowId === undefined || !currentFrameDocument(frame, source.documentId, isFirefoxExtension())
      || !currentFrameDocument(top, undefined, isFirefoxExtension()) || new URL(frame.url).origin !== source.origin
      || !isSecureSensitivePageUrl(frame.url) || !isSecureSensitivePageUrl(top.url)) throw fail();
    const response = await chrome.tabs.sendMessage(source.tabId, { type: 'MONICA_INLINE_GET_FIELD_CONTEXT', sessionId: request.sessionId }, { documentId: source.documentId });
    if (!response?.ok || !response.context) throw fail();
    const field = normalizeBlockedFieldSignature({ ...response.context, blockedAt: new Date().toISOString() });
    if (!['username', 'current-password', 'totp'].includes(field.role) || field.hostname !== new URL(frame.url).hostname.toLowerCase()
      || field.frameScope !== (source.frameId === 0 ? 'top-level' : 'frame')) throw fail();
    for (const p of pending.values()) if (p.tabId === source.tabId || Date.now() >= p.expiresAt) cancel(p);
    if (pending.size >= 8) throw fail();
    const p: Pending = { id: crypto.randomUUID(), sessionId: request.sessionId, vaultSession, tabId: source.tabId, windowId: tab.windowId,
      frameId: source.frameId, documentId: source.documentId, topDocumentId: top.documentId, url: frame.url, topUrl: top.url,
      signature: field.signature, expiresAt: Date.now() + AUTOFILL_PICKER_TTL_MS, filling: false };
    pending.set(p.id, p);
    try {
      await policy(p);
      await authorized(p);
      const held = await chrome.tabs.sendMessage(p.tabId, { type: 'MONICA_INLINE_HOLD', sessionId: p.sessionId }, { documentId: p.documentId });
      if (!held?.ok) throw fail();
      await target(p);
      // Bind the browser-created tab before loading executable picker UI.
      const window = await chrome.windows.create({ url: 'about:blank', type: 'popup', width: 480, height: 680, focused: false });
      p.pickerWindow = window?.id;
      p.pickerTab = window?.tabs?.[0]?.id;
      if (p.pickerTab === undefined || p.pickerWindow === undefined) throw fail();
      await authorized(p);
      await chrome.tabs.update(p.pickerTab, { url: chrome.runtime.getURL(`autofill-picker.html?request=${p.id}`) });
      await chrome.windows.update(p.pickerWindow, { focused: true });
      return { opened: true };
    } catch (error) {
      cancel(p);
      if (p.pickerWindow !== undefined) void chrome.windows.remove(p.pickerWindow).catch(() => undefined);
      throw error;
    }
  }
  async function list(request: Extract<PickerRequest, { type: 'AUTOFILL_PICKER_LIST' }>, sender: chrome.runtime.MessageSender): Promise<AutofillPickerPage> {
    const p = senderRequest(request.requestId, sender);
    if (p.filling) throw fail();
    const query = normalizeLoginSummaryQuery(request.query || {});
    await target(p);
    const context = await policy(p);
    const page = await deps.service.listLoginSummaries({ page: query.page, text: query.text, passwordLabel: query.passwordLabel }) as LoginSummaryPage;
    await authorized(p);
    return deps.service.dispatchAutofill(context, async () => {
      active(p);
      return { ...page, origin: new URL(p.url).origin, topOrigin: new URL(p.topUrl).origin, expiresAt: p.expiresAt };
    });
  }
  async function fill(request: Extract<PickerRequest, { type: 'AUTOFILL_PICKER_FILL' }>, sender: chrome.runtime.MessageSender): Promise<AutofillPickerFillResult> {
    const p = senderRequest(request.requestId, sender);
    if (p.filling || typeof request.itemId !== 'string' || !request.itemId || request.itemId.length > 512 || typeof request.associateOrigin !== 'boolean') throw fail();
    p.filling = true; // Consume the action synchronously, before any await.
    try {
      const field = await target(p);
      const context = await deps.service.readAutofillContext(request.itemId);
      if (context.locked || context.blockedFieldSignatures.includes(p.signature)
        || [p.url, p.topUrl].some(url => isAutofillBlocked(url, { blockedHosts: context.blockedHosts, saveBlockedHosts: [] }))) throw fail();
      const item = context.items.find(item => item.id === request.itemId);
      if (!item || !isLoginItem(item) || item.deletedAt || item.archivedAt) throw fail();
      const otp = await resolveLoginOtp(item, context.items);
      await target(p);
      await chrome.windows.update(p.windowId, { focused: true });
      await target(p);
      const response = await deps.service.dispatchAutofill(context, () => {
        active(p);
        return chrome.tabs.sendMessage(p.tabId, { type: 'MONICA_FILL_PICKER_CREDENTIAL', sessionId: p.sessionId,
          expectedOrigin: new URL(p.url).origin,
          credential: field.role === 'totp' ? { totpCode: otp?.code }
            : { username: item.username, password: item.password, totpCode: otp?.code, customFields: websiteAutofillFields(item.customFields) }
        }, { documentId: p.documentId });
      });
      if (response?.filledTotp === true && otp?.usage && await deps.service.consumeHotp(otp.usage))
        void deps.afterRuntimeRequest({ type: 'VAULT_CONSUME_HOTP', usage: otp.usage }).catch(() => undefined);
      if (!response?.ok) throw new Error(response?.error || AUTOFILL_PICKER_EXPIRED);
      const result: AutofillPickerFillResult = { filledUsername: Boolean(response.filledUsername), filledPassword: Boolean(response.filledPassword),
        filledTotp: Boolean(response.filledTotp), filledCustomFields: Number(response.filledCustomFields) || 0, associated: false };
      if (request.associateOrigin) {
        try {
          await authorized(p);
          // Re-read after HOTP acknowledgement, append only the canonical origin,
          // and use the existing optimistic/provider-aware encrypted write path.
          const latest = await deps.service.getItem(item.id);
          if (!latest || !isLoginItem(latest) || latest.deletedAt || latest.archivedAt) throw fail();
          const origin = new URL(p.url).origin;
          if (!latest.uris.includes(origin)) {
            const saved = await deps.service.upsertItem({ ...latest, uris: [...latest.uris, origin] }, undefined, latest.updatedAt, () => authorized(p));
            void deps.afterRuntimeRequest({ type: 'VAULT_UPSERT_ITEM', item: saved }).catch(() => undefined);
          }
          result.associated = true;
        } catch {
          result.associationError = '已填写，但未能关联网站。请在 Monica 中检查此账号的网站设置。';
        }
      }
      return result;
    } finally { cancel(p); }
  }
  function navigationCommitted(details: { tabId: number; frameId: number }) {
    for (const p of pending.values()) if (p.tabId === details.tabId && (details.frameId === 0 || details.frameId === p.frameId)) cancel(p);
  }
  function tabRemoved(tabId: number) {
    for (const p of pending.values()) if (p.tabId === tabId || p.pickerTab === tabId) cancel(p);
  }
  function tabActivated(info: { tabId: number; windowId: number }) {
    for (const p of pending.values()) if (p.windowId === info.windowId && p.tabId !== info.tabId) cancel(p);
  }
  function storageChanged(changes: Record<string, chrome.storage.StorageChange>, area: string) {
    const change = changes[SESSION_KEY];
    const previous = change?.oldValue as { id?: string } | undefined;
    const next = change?.newValue as { id?: string } | undefined;
    if (area === 'session' && change && previous?.id !== next?.id
      || area === 'local' && changes[INLINE_AUTOFILL_ENABLED_KEY]?.newValue === false)
      for (const p of pending.values()) cancel(p);
  }
  const handlers: CommandHandlers<PickerRequest> = {
    'AUTOFILL_PICKER_OPEN': async (request, sender) => open(request, sender),
    'AUTOFILL_PICKER_LIST': async (request, sender) => list(request, sender),
    'AUTOFILL_PICKER_FILL': async (request, sender) => fill(request, sender),
    'AUTOFILL_PICKER_CHECK': async (request, sender) => {
      const p = senderRequest(request.requestId, sender);
      if (p.filling) throw fail();
      await target(p);
      await policy(p);
      await authorized(p);
      return { expiresAt: p.expiresAt };
    },
    'AUTOFILL_PICKER_CANCEL': async (request, sender) => {
      cancel(senderRequest(request.requestId, sender));
      return { cancelled: true };
    }
  };
  return { handlers, navigationCommitted, tabRemoved, tabActivated, storageChanged };
}
