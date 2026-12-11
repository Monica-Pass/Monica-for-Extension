import { focusedWalletCombobox } from './wallet-combobox';
import { queryComposedAll } from "./composed-dom";
import { loginFieldRole } from "./login-field-role";
import { walletFieldName } from "./wallet-dom";
import type { AutofillFieldRole } from "../autofill/field-policy";

export type { AutofillFieldRole } from "../autofill/field-policy";

export interface AutofillFieldContext {
  signature: string;
  hostname: string;
  frameScope: "top-level" | "frame";
  role: AutofillFieldRole;
  hints: AutofillFieldRole[];
}

const MAX_STRUCTURAL_CONTROLS = 512;
const MAX_CREDENTIAL_TARGETS = 128;

export async function createCurrentFieldContext(rootDocument: Document = document, pageLocation: Location = location): Promise<AutofillFieldContext | undefined> {
  const active = deepActiveControl(rootDocument);
  if (!active) {
    const combo = focusedWalletCombobox(rootDocument);
    const hostname = normalizeHostname(pageLocation.hostname);
    if (!combo || !hostname) return;
    // Use a separate namespace: pages with custom pickers retain their native-field signatures.
    const index = queryComposedAll(rootDocument, '[role="combobox"]').indexOf(combo.button);
    const frameScope = isTopLevel(rootDocument) ? "top-level" : "frame";
    const signature = await sha256Hex([hostname, frameScope, 'combobox', combo.token, index].join('|'));
    return { hostname, frameScope, role: 'wallet', hints: ['wallet'], signature };
  }
  return createFieldContext(active, rootDocument, pageLocation);
}

export async function createFieldContextsForRoot(root: ParentNode, rootDocument: Document = document, pageLocation: Location = location): Promise<AutofillFieldContext[]> {
  const controls = queryComposedAll<AutofillControl>(root, "input,select,textarea").slice(0, MAX_CREDENTIAL_TARGETS);
  if (!controls.length) return [];
  // All descriptions in this call belong to the same synchronous DOM snapshot.
  // Never reuse it across messages, focus changes or a page's input handlers.
  const describe = describeDocument(rootDocument, pageLocation);
  const contexts = await Promise.all(controls.map(control => describe(control)));
  return contexts.filter((context): context is AutofillFieldContext => Boolean(context));
}

export async function createFieldContext(active: AutofillControl, rootDocument: Document, pageLocation: Location): Promise<AutofillFieldContext | undefined> {
  const role = fieldRole(active, rootDocument);
  if (!role) return undefined;
  return describeDocument(rootDocument, pageLocation)(active, role);
}

function describeDocument(rootDocument: Document, pageLocation: Location) {
  const allControls = queryComposedAll<AutofillControl>(rootDocument, "input,select,textarea");
  const indices = new Map(allControls.map((control, index) => [control, index]));
  const forms = queryComposedAll<HTMLFormElement>(rootDocument, "form").slice(0, MAX_STRUCTURAL_CONTROLS);
  const hostname = normalizeHostname(pageLocation.hostname);
  const frameScope = isTopLevel(rootDocument) ? "top-level" : "frame";
  const describe = (control: AutofillControl, role: AutofillFieldRole) =>
    `${role}@${boundedIndex(indices.get(control) ?? -1)}@${control.form ? forms.indexOf(control.form) : -1}@${isVisible(control) ? 1 : 0}`;
  // The role used to hash a saved exclusion is versioned independently of filling heuristics.
  const policyRoles = new Map<AutofillControl, AutofillFieldRole | undefined>();
  const targets: string[] = [], hints = new Set<AutofillFieldRole>();
  for (const control of allControls.slice(0, MAX_STRUCTURAL_CONTROLS)) {
    const role = fieldRole(control, rootDocument, "policy-v1");
    policyRoles.set(control, role);
    if (role) { targets.push(describe(control, role)); hints.add(role); }
    if (targets.length === MAX_CREDENTIAL_TARGETS) break;
  }
  const structural = targets.join('|');
  return async (active: AutofillControl, knownRole?: AutofillFieldRole): Promise<AutofillFieldContext | undefined> => {
    const role = knownRole ?? fieldRole(active, rootDocument);
    if (!hostname || !role) return;
    const policyRole = (policyRoles.has(active) ? policyRoles.get(active) : fieldRole(active, rootDocument, "policy-v1")) ?? role;
    const current = describe(active, policyRole), index = indices.get(active) ?? -1;
    const append = (index < 0 || index >= MAX_STRUCTURAL_CONTROLS) && targets.length < MAX_CREDENTIAL_TARGETS;
    const suffix = append ? (structural ? structural + '|' + current : current) : structural;
    return { signature: await sha256Hex(`${hostname}|${frameScope}|${current}|${suffix}`), hostname, frameScope, role,
      hints: [...new Set([...hints, role])] };
  };
}

type AutofillControl = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

function deepActiveControl(rootDocument: Document): AutofillControl | undefined {
  let active: Element | null = rootDocument.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  const view = rootDocument.defaultView;
  if (!view || !active) return undefined;
  return active instanceof view.HTMLInputElement || active instanceof view.HTMLSelectElement || active instanceof view.HTMLTextAreaElement ? active : undefined;
}

function fieldRole(control: AutofillControl, rootDocument: Document, mode: 'fill' | 'policy-v1' = 'fill'): AutofillFieldRole | undefined {
  const view = rootDocument.defaultView;
  if (!view) return undefined;
  if (control instanceof view.HTMLInputElement) {
    const role = loginFieldRole(control, rootDocument, mode);
    if (role !== "other") return role;
  }
  return walletFieldName(control, mode) ? "wallet" : undefined;
}

function isVisible(control: AutofillControl): boolean {
  const view = control.ownerDocument.defaultView;
  const style = view?.getComputedStyle(control);
  const rect = control.getBoundingClientRect();
  return !control.disabled
    && !(control instanceof control.ownerDocument.defaultView!.HTMLInputElement && control.readOnly)
    && !(control instanceof control.ownerDocument.defaultView!.HTMLTextAreaElement && control.readOnly)
    && style?.display !== "none"
    && style?.visibility !== "hidden"
    && rect.width > 0
    && rect.height > 0;
}

function isTopLevel(rootDocument: Document): boolean {
  try { return rootDocument.defaultView?.top === rootDocument.defaultView; }
  catch { return false; }
}

function boundedIndex(index: number): number {
  if (index < 0) return -1;
  return Math.min(index, MAX_STRUCTURAL_CONTROLS);
}

function normalizeHostname(value: string): string {
  try { return new URL(`https://${value.toLowerCase().replace(/\.+$/, "")}`).hostname; }
  catch { return ""; }
}

async function sha256Hex(value: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error("当前环境不支持字段签名。");
  const digest = await subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
