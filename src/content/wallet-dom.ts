import { fillWalletCombobox, focusedWalletCombobox } from './wallet-combobox';
import { isVerificationWidget, verificationFocused } from './verification-widget';
import type { WalletFieldName, WalletFillKind, WalletFillPayload, WalletFillResult } from "../runtime/messages";
import { elementByIdInRoot, queryComposedAll } from "./composed-dom";
import { walletBirthPart, walletPhoneSegment, walletSelectOption } from './wallet-values';

type WalletControl = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

interface WalletField {
  element: WalletControl;
  name: WalletFieldName;
  kinds: WalletFillKind[];
  token?: string;
  section: string;
  addressKind: string;
  contact: string;
  cardPart?: number;
}

const AUTOCOMPLETE_FIELDS: Record<string, WalletFieldName> = {
  name: "fullName",
  "given-name": "firstName",
  "additional-name": "middleName",
  "family-name": "lastName",
  bday: "birthDate",
  'bday-day': 'birthDate', 'bday-month': 'birthDate', 'bday-year': 'birthDate',
  organization: "company",
  "street-address": "streetAddress",
  "address-line1": "streetAddress",
  "address-line2": "apartment",
  "address-line3": "addressLine3",
  "address-level3": "district",
  "address-level2": "city",
  "address-level1": "stateProvince",
  "postal-code": "postalCode",
  country: "country",
  "country-name": "country",
  tel: "phone",
  'tel-country-code': 'phone', 'tel-national': 'phone', 'tel-area-code': 'phone',
  'tel-local': 'phone', 'tel-local-prefix': 'phone', 'tel-local-suffix': 'phone', 'tel-extension': 'phone',
  email: "email",
  "cc-name": "cardholderName",
  'cc-given-name': 'cardholderFirstName', 'cc-additional-name': 'cardholderMiddleName', 'cc-family-name': 'cardholderLastName',
  "cc-number": "cardNumber",
  "cc-exp-month": "cardExpiryMonth",
  "cc-exp-year": "cardExpiryYear",
  "cc-exp": "cardExpiry",
  "cc-csc": "cardSecurityCode",
  "cc-type": "cardBrand",
  "transaction-currency": "currency"
};

const FIELD_KINDS: Record<WalletFieldName, WalletFillKind[]> = {
  fullName: ["identity", "billing-address"], firstName: ["identity", "billing-address"], middleName: ["identity", "billing-address"], lastName: ["identity", "billing-address"],
  addressLine3: ['identity', 'billing-address'], district: ['identity', 'billing-address'],
  homeEmail: ['identity', 'billing-address'], homePhone: ['identity', 'billing-address'], workEmail: ['identity', 'billing-address'], workPhone: ['identity', 'billing-address'],
  cardholderFirstName: ['card'], cardholderMiddleName: ['card'], cardholderLastName: ['card'],
  birthDate: ["identity"], nationality: ["identity"], documentNumber: ["identity"], documentType: ["identity"],
  documentIssuedDate: ["identity"], documentExpiryDate: ["identity"], documentIssuedBy: ["identity"],
  passportNumber: ["identity"], licenseNumber: ["identity"], ssn: ["identity"], company: ["identity", "billing-address"],
  streetAddress: ["identity", "billing-address"], apartment: ["identity", "billing-address"], city: ["identity", "billing-address"],
  stateProvince: ["identity", "billing-address"], postalCode: ["identity", "billing-address"], country: ["identity", "billing-address"],
  phone: ["identity", "billing-address", "payment-account"], email: ["identity", "billing-address", "payment-account"],
  cardholderName: ["card"], cardNumber: ["card"], cardExpiryMonth: ["card"], cardExpiryYear: ["card"], cardExpiry: ["card"],
  cardSecurityCode: ["card"], cardBrand: ["card"], cardPin: ["card"], paymentProvider: ["card", "payment-account"], paymentAccountName: ["payment-account"],
  paymentAccountHolder: ["payment-account"], paymentUsername: ["payment-account"], paymentAccountId: ["payment-account"],
  paymentAccountNumber: ["card", "payment-account"], routingNumber: ["card", "payment-account"], iban: ["card", "payment-account"], swiftBic: ["card", "payment-account"],
  branchCode: ["card"], currency: ["card", "payment-account"]
};

const HEURISTICS: Array<[WalletFieldName, RegExp]> = [
  ['addressLine3', /^(addressline3|address3|地址第三行)$/], ['district', /^(district|county|区县)$/],
  ['homeEmail', /^(homeemail|家庭邮箱)$/], ['homePhone', /^(homephone|家庭电话)$/],
  ['workEmail', /^(workemail|工作邮箱)$/], ['workPhone', /^(workphone|工作电话)$/],
  ['cardholderFirstName', /^(cardholderfirstname|ccgivenname|持卡人名)$/],
  ['cardholderMiddleName', /^(cardholdermiddlename|ccadditionalname|持卡人中间名)$/],
  ['cardholderLastName', /^(cardholderlastname|ccfamilyname|持卡人姓)$/],
  ["cardSecurityCode", /^(cvv|cvc|cardsecuritycode|cardverificationcode|银行卡安全码|信用卡安全码|卡片安全码)$/],
  ["cardPin", /^(cardpin|creditcardpin|bankcardpin|银行卡pin|信用卡pin|卡片pin)$/],
  ["cardExpiryMonth", /^(card|cc)?expir(y|ation)?month$/],
  ["cardExpiryYear", /^(card|cc)?expir(y|ation)?year$/],
  ["cardExpiry", /^(card|cc)?expir(y|ation)?(date)?$|^(银行卡|信用卡|卡片)(有效期|到期日|到期日期)$/],
  ["cardholderName", /^(cardholder|cardholdername|nameoncard|持卡人|持卡人姓名|持有人姓名)$/],
  ["cardNumber", /^(card|cc)(number|no)$|^(银行卡号|信用卡号|借记卡号|卡号)$/],
  ["passportNumber", /^(passport|passportnumber|护照号|护照号码)$/],
  ["licenseNumber", /^(driverslicen[cs]enumber|licen[cs]enumber|驾照号|驾驶证号|驾驶证号码)$/],
  ["ssn", /^(socialsecuritynumber|ssn|社保号|社会保障号码)$/],
  ["documentNumber", /^(documentnumber|identitynumber|idcardnumber|证件号|证件号码|身份证号|身份证号码)$/],
  ["documentType", /^(documenttype|identitytype|idtype|证件类型)$/],
  ["documentIssuedDate", /^(document)?(issuedate|issueddate|dateofissue)$|^(签发日期|签发日)$/],
  ["documentExpiryDate", /^(document|passport|license)?(expirydate|expirationdate|dateofexpiry)$|^(证件|护照|驾驶证)?(到期日期|有效期至)$/],
  ["documentIssuedBy", /^(issuedby|issuingauthority|签发机关)$/],
  ["birthDate", /^(birthdate|dateofbirth|dob|出生日期|出生年月日)$/],
  ["nationality", /^(nationality|国籍)$/],
  ["routingNumber", /^(routing|routingnumber|abarn|路由号码|银行路由号码)$/],
  ["branchCode", /^(branchcode|bankbranchcode|分行代码|银行分行代码)$/],
  ["swiftBic", /^(swift|swiftbic|bic|biccode|swift代码|swift码|银行识别码)$/],
  ["iban", /^(iban(number)?|国际银行账号|国际银行账户)$/],
  ["paymentAccountId", /^(payment)?accountid$|^(支付账户标识|账户标识)$/],
  ["paymentAccountNumber", /^(bank|payment)accountnumber$|^(银行账号|银行账户号码|支付账户号码)$/],
  ["paymentAccountHolder", /^(account)?holder(name)?$|^(账户持有人|账户持有人姓名)$/],
  ["paymentProvider", /^(payment)?provider$|^(支付机构|支付服务商|银行名称)$/],
  ["paymentAccountName", /^paymentaccountname$|^(支付账户名称|账户名称)$/],
  ["paymentUsername", /^paymentusername$|^支付用户名$/],
  ["firstName", /^(firstname|givenname|名)$/], ["middleName", /^(middlename|additionalname|中间名)$/], ["lastName", /^(lastname|surname|familyname|姓)$/],
  ["fullName", /^(fullname|recipientname|姓名|收件人姓名|收货人姓名)$/], ["company", /^(company|organization|公司|公司名称|单位|单位名称)$/],
  ["streetAddress", /^(streetaddress|addressline1|address1|地址|街道地址|详细地址|收货地址)$/], ["apartment", /^(apartment|addressline2|address2|公寓|房间号|单元号)$/],
  ["city", /^(city|town|城市|市)$/], ["stateProvince", /^(state|province|stateprovince|省|省份|州|州省)$/], ["postalCode", /^(postalcode|postcode|zipcode|zip|邮编|邮政编码)$/],
  ["country", /^(country|countryname|国家|国家或地区|国家地区)$/], ["phone", /^(phone|phonenumber|telephone|tel|电话|电话号码|手机|手机号|手机号码)$/], ["email", /^(email|emailaddress|邮箱|电子邮箱)$/],
  ["currency", /^(currency|transactioncurrency|币种|货币)$/]
];

export function scanWalletKinds(rootDocument: Document = document): WalletFillKind[] {
  const combo = focusedWalletCombobox(rootDocument);
  if (combo) return FIELD_KINDS[combo.name];
  const found = new Set(findWalletFields(rootDocument).flatMap((field) => field.kinds));
  return (["identity", "billing-address", "card", "payment-account"] as WalletFillKind[]).filter((kind) => found.has(kind));
}

export function fillWallet(payload: WalletFillPayload, rootDocument: Document = document): { ok: boolean; error?: string } & WalletFillResult {
  const filledFields: WalletFieldName[] = [];
  const combo = focusedWalletCombobox(rootDocument);
  if (combo) {
    if (fillWalletCombobox(combo, payload)) return { ok: true, filledCount: 1, filledFields: [combo.name] };
    return { ok: false, error: '当前页面没有与此项目对应的安全可填写字段。', filledCount: 0, filledFields: [] };
  }
  const fields = () => scopedWalletFields(findWalletFields(rootDocument).filter(f => f.kinds.includes(payload.kind)), rootDocument);
  let pending = fields();
  // A country selector may synchronously replace state and postal code controls.
  // Rediscover once, anchored to the same visible selector and the same form/section.
  const country = pending.find(f => f.name === 'country' && f.element.tagName === 'SELECT');
  if (payload.kind === 'billing-address' && country && payload.fields.country) {
    const owner = country.element.form, root = country.element.getRootNode(), value = payload.fields.country;
    const option = walletSelectOption(country.element as HTMLSelectElement, 'country', value);
    if (option && option.value !== country.element.value && setControlValue(country.element, value, 'country')) {
      filledFields.push('country');
      pending = country.element.isConnected && country.element.form === owner && country.element.getRootNode() === root && visibleControl(country.element)
        ? scopedWalletFields(findWalletFields(rootDocument).filter(f => f.kinds.includes(payload.kind)), rootDocument, country.element)
          .filter(f => f.name !== 'country' && f.element.form === owner && f.element.getRootNode() === root && f.section === country.section && f.addressKind === country.addressKind) : [];
    }
  }
  // A short card-number widget must accept the complete PAN before we deliver the expiry or CVC.
  const shortNumbers = pending.filter(f => f.name === 'cardNumber' && f.element.tagName === 'INPUT'
    && (f.element as HTMLInputElement).maxLength >= 0 && (f.element as HTMLInputElement).maxLength < 12);
  if (shortNumbers.length && payload.fields.cardNumber) {
    const digits = payload.fields.cardNumber.replace(/[ -]/g, '');
    const refused = () => ({ ok: false, error: '当前页面没有与此项目对应的安全可填写字段。', filledCount: 0, filledFields: [] });
    if (!/^\d{16}$/.test(digits) || shortNumbers.length !== 4 || shortNumbers.some((f,i) => f.cardPart !== i)) return refused();
    const cells = shortNumbers.map((f, i) => {
      const input = f.element as HTMLInputElement, owner = input.form, parent = input.parentElement, token = input.autocomplete, type = input.type;
      return { input, value: digits.slice(i * 4, i * 4 + 4), valid: () => input.isConnected && input.form === owner
        && input.parentElement === parent && input.autocomplete === token && input.type === type && input.maxLength === 4 && visibleControl(input) };
    });
    for (const cell of cells) {
      if (!cells.every(c => c.valid()) || !setControlValue(cell.input, cell.value, 'cardNumber')) return refused();
    }
    if (!cells.every(c => c.valid() && c.input.value === c.value)) return refused();
    filledFields.push(...shortNumbers.map(f => f.name));
    pending = pending.filter(f => f.cardPart === undefined);
  }
  for (const field of pending) {
    let value = payload.fields[field.name];
    if (value && field.token?.startsWith('bday-')) value = walletBirthPart(value, field.token);
    if (field.token === 'street-address') value = [payload.fields.streetAddress, payload.fields.apartment, payload.fields.addressLine3].filter(Boolean).join('\n');
    if (value && field.token?.startsWith('tel-')) value = walletPhoneSegment(value, payload.fields.country, field.token, rootDocument.documentElement.lang || 'en');
    if (!value || !field.element.isConnected || !visibleControl(field.element) || !setControlValue(field.element, value, field.name)) continue;
    filledFields.push(field.name);
  }
  if (!filledFields.length) return { ok: false, error: "当前页面没有与此项目对应的安全可填写字段。", filledCount: 0, filledFields: [] };
  return { ok: true, filledCount: filledFields.length, filledFields: [...new Set(filledFields)] };
}

function findWalletFields(rootDocument: Document): WalletField[] {
  if (verificationFocused(rootDocument)) return [];
  const controls = queryComposedAll<WalletControl>(rootDocument, "input,select,textarea");
  const fields: WalletField[] = controls.flatMap((element) => {
    if (!visibleControl(element)) return [];
    const parsed = describeWalletField(element);
    return parsed ? [{ element, ...parsed, kinds: FIELD_KINDS[parsed.name] }] : [];
  });
  // Short cc-number fields are meaningful only as one complete, consecutive
  // 4×4 group. Never send an entire card to a short field or mix two cards.
  const groups = new Map<Element, WalletField[]>();
  for (const field of fields) {
    const el = field.element;
    if (el.tagName !== 'INPUT' || field.token !== 'cc-number' || (el as HTMLInputElement).maxLength !== 4 || !el.parentElement) continue;
    const owner = el.closest('fieldset,[role="group"]') ?? el.parentElement;
    const group = groups.get(owner) ?? []; group.push(field); groups.set(owner, group);
  }
  for (const group of groups.values()) {
    if (group.length !== 4) continue;
    const base = controls.indexOf(group[0].element);
    if (group.every((f,i) => controls[base+i] === f.element && f.section === group[0].section && f.addressKind === group[0].addressKind && f.element.form === group[0].element.form))
      group.forEach((f,i) => { f.cardPart=i; });
  }
  return fields;
}

export function walletFieldName(element: WalletControl, mode: 'fill' | 'policy-v1' = 'fill'): WalletFieldName | undefined {
  return describeWalletField(element, mode)?.name;
}

function describeWalletField(element: WalletControl, mode: 'fill' | 'policy-v1' = 'fill'): Omit<WalletField, 'element' | 'kinds'> | undefined {
  if (mode === 'fill' && isVerificationWidget(element)) return;
  const tokens = (element.getAttribute('autocomplete') || '').toLowerCase().trim().split(/\s+/).filter(Boolean);
  let section = '', addressKind = '', contact = '', token: string | undefined, name: WalletFieldName | undefined;
  if (tokens.length && !['on', 'off'].includes(tokens[0])) {
    if (tokens[0]?.startsWith('section-') && tokens[0].length > 8) section = tokens.shift()!;
    if (['shipping', 'billing'].includes(tokens[0])) addressKind = tokens.shift()!;
    if (['home', 'work', 'mobile', 'fax', 'pager'].includes(tokens[0])) contact = tokens.shift()!;
    token = tokens.shift();
    if (tokens.length || !token || !AUTOCOMPLETE_FIELDS[token] || contact && token !== 'email' && !token.startsWith('tel')) return;
    if (contact && contact !== 'home' && contact !== 'work') return; // No independent stored value for other contact groups.
    if (mode === 'policy-v1' && token.startsWith('bday-')) return;
    name = AUTOCOMPLETE_FIELDS[token];
    if (contact) name = `${contact}${name === 'email' ? 'Email' : 'Phone'}` as WalletFieldName;
  } else name = heuristicField(element);
  if (!name) return;
  if (element instanceof element.ownerDocument.defaultView!.HTMLInputElement) {
    if (mode === 'fill' && name === 'cardNumber' && heuristicField(element) === 'phone') return;
    if (element.type === 'tel' && !['phone', 'homePhone', 'workPhone'].includes(name)) {
      if (mode === 'policy-v1' || !(token === 'cc-number' && element.maxLength === 4 || token === 'cc-csc' && [3,4].includes(element.maxLength))) return;
    }
    if (element.type === 'email' && !['email', 'homeEmail', 'workEmail'].includes(name)) return;
  }
  if (!contact && /^(home|work)(Email|Phone)$/.test(name)) contact = name.startsWith('home') ? 'home' : 'work';
  return { name, token, section, addressKind, contact };
}

const lastFocused = new WeakMap<Document, Element>();
export function installWalletFocusTracking(rootDocument: Document = document): void {
  rootDocument.addEventListener('focusin', event => {
    const element = event.composedPath()[0];
    if (element instanceof rootDocument.defaultView!.Element) lastFocused.set(rootDocument, element);
  }, true);
}
function scopedWalletFields(fields: WalletField[], doc: Document, selected?: Element): WalletField[] {
  let focus = selected ?? doc.activeElement;
  while (focus?.shadowRoot?.activeElement) focus = focus.shadowRoot.activeElement;
  if (!focus || focus === doc.body || focus === doc.documentElement) focus = lastFocused.get(doc) ?? null;
  const anchor = fields.find(f => f.element === focus);
  const groups: WalletField[][] = [];
  for (const field of fields) {
    let group = [...groups].reverse().find(g => g[0].element.form === field.element.form && g[0].element.getRootNode() === field.element.getRootNode()
      && g[0].section === field.section && g[0].addressKind === field.addressKind);
    // Repeated unmarked blocks are separated in document order.
    if (group?.some(f => f.name === field.name && f.token === field.token) &&
        !(field.cardPart !== undefined && field.cardPart > 0 && group[group.length - 1]?.cardPart === field.cardPart-1)) group = undefined;
    if (!group) { group = []; groups.push(group); }
    group.push(field);
  }
  const chosen = anchor ? groups.find(g => g.includes(anchor)) : groups.length === 1 && (!focus || focus === doc.body || focus === doc.documentElement) ? groups[0] : undefined;
  if (!chosen) return [];
  return anchor?.contact ? chosen.filter(f => f.contact === anchor.contact) : chosen;
}

function heuristicField(element: WalletControl): WalletFieldName | undefined {
  const labelledBy = (element.getAttribute("aria-labelledby") || "").split(/\s+/).filter(Boolean)
    .map((id) => elementByIdInRoot(element, id)?.textContent);
  const hints = [element.id, element.getAttribute("name"), element.getAttribute("aria-label"), element.getAttribute("placeholder"), ...labelledBy, ...Array.from(element.labels || []).map((label) => label.textContent)]
    .map((value) => normalizeHint(value || "")).filter(Boolean);
  return HEURISTICS.find(([, pattern]) => hints.some((hint) => pattern.test(hint)))?.[0];
}

function normalizeHint(value: string): string {
  return value.toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

function visibleControl(element: WalletControl): boolean {
  if (isVerificationWidget(element)) return false;
  if (element instanceof element.ownerDocument.defaultView!.HTMLSelectElement && element.multiple) return false;
  if (element.matches(':disabled') || element.closest('[inert],[aria-hidden="true"]') || element.disabled || element instanceof element.ownerDocument.defaultView!.HTMLInputElement && (element.readOnly || /^(hidden|password|file|submit|button|checkbox|radio)$/i.test(element.type))) return false;
  if (element instanceof element.ownerDocument.defaultView!.HTMLTextAreaElement && element.readOnly) return false;
  const style = element.ownerDocument.defaultView?.getComputedStyle(element);
  const rect = element.getBoundingClientRect();
  return !element.closest('[hidden]') && (!element.checkVisibility || element.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
    && style?.display !== "none" && style?.visibility !== "hidden" && rect.width > 0 && rect.height > 0;
}

function setControlValue(element: WalletControl, requestedValue: string, name: WalletFieldName): boolean {
  const view = element.ownerDocument.defaultView;
  if (!view || verificationFocused(element.ownerDocument)) return false;
  let value = requestedValue;
  let prototype: object;
  if (element instanceof view.HTMLSelectElement) {
    const option = walletSelectOption(element, name, requestedValue);
    if (!option) return false;
    value = option.value;
    prototype = view.HTMLSelectElement.prototype;
  } else if (element instanceof view.HTMLTextAreaElement) {
    prototype = view.HTMLTextAreaElement.prototype;
  } else {
    value = value.replace(/\r?\n/g, ', ');
    if (element.maxLength >= 0 && value.length > element.maxLength) return false;
    prototype = view.HTMLInputElement.prototype;
  }
  const descriptor = Object.getOwnPropertyDescriptor(prototype, "value");
  if (!descriptor?.set) return false;
  try { descriptor.set.call(element, value); } catch { return false; }
  element.dispatchEvent(new view.InputEvent("input", { bubbles: true, inputType: "insertText", data: value }));
  if (isVerificationWidget(element) || verificationFocused(element.ownerDocument)) return false;
  element.dispatchEvent(new view.Event("change", { bubbles: true }));
  if (!element.isConnected || !visibleControl(element)) return false;
  if (name === 'cardNumber') return element.value.replace(/[ -]/g,'') === value.replace(/[ -]/g,'');
  return element.value === value;
}
