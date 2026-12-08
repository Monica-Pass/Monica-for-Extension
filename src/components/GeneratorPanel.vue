<script setup lang="ts">
import { writeSecretClipboard } from '../lib/secret-clipboard';
import "@m3e/web/slider";
import { materialSelectTag, materialOptionTag } from "../lib/material-controls";
import { tr, locale } from '../i18n';

import { computed, onMounted, reactive, ref, watch } from "vue";
import { DEFAULT_SYMBOLS, generatePassphrase, generatePassword, generatePin, generateWordPassword, passwordStrengthBits } from "../core/credential-generator";
import { DEFAULT_GENERATOR_PREFERENCES, GeneratorPreferencesStore, normalizeGeneratorPreferences, resolveAllowedSymbols, type GeneratorPreferences } from "../core/generator-preferences";
import { generateSshKeyPair, type SshKeyPairData } from "../core/ssh-key-generator";
import type { ProviderAccount } from "../core/model";
import { vaultClient } from "../runtime/client";
import type { AndroidGeneratorHistoryEntry } from "../runtime/messages";
import M3eIconBadge from "./M3eIconBadge.vue";
import { generatorStrengthTone } from "../lib/m3e-icon-tones";

const props = defineProps<{ providers: ProviderAccount[] }>();

interface GeneratorHistoryRow extends AndroidGeneratorHistoryEntry {
  providerId: string;
  providerName: string;
}

type Mode = "password" | "word" | "pin" | "passphrase" | "ssh";
const mode = ref<Mode>("password");
const result = ref("");
const status = ref("");
const history = ref<GeneratorHistoryRow[]>([]);
const historyBusy = ref(false);
const historyError = ref("");
const revealedHistory = ref(new Set<string>());
const pendingDelete = ref("");
const preferencesStore = new GeneratorPreferencesStore();
let restored = false;
const password = reactive({ length: DEFAULT_GENERATOR_PREFERENCES.symbolLength, uppercase: true, lowercase: true, numbers: true, symbols: true, excludeSimilar: DEFAULT_GENERATOR_PREFERENCES.excludeSimilar, excludeAmbiguous: false, uppercaseMin: DEFAULT_GENERATOR_PREFERENCES.uppercaseMin, lowercaseMin: DEFAULT_GENERATOR_PREFERENCES.lowercaseMin, numbersMin: DEFAULT_GENERATOR_PREFERENCES.numbersMin, symbolsMin: DEFAULT_GENERATOR_PREFERENCES.symbolsMin, useSymbolExclusionMode: true, excludedSymbols: "", customSymbols: DEFAULT_GENERATOR_PREFERENCES.customSymbols });
const pin = reactive({ length: DEFAULT_GENERATOR_PREFERENCES.pinLength });
const phrase = reactive({ length: DEFAULT_GENERATOR_PREFERENCES.passphraseWordCount, delimiter: DEFAULT_GENERATOR_PREFERENCES.passphraseDelimiter, capitalize: false, includeNumber: false, customWord: "" });
const words = reactive({ length: DEFAULT_GENERATOR_PREFERENCES.passwordLength, firstLetterUppercase: DEFAULT_GENERATOR_PREFERENCES.firstLetterUppercase, includeNumbers: DEFAULT_GENERATOR_PREFERENCES.includeNumbersInPassword, separator: DEFAULT_GENERATOR_PREFERENCES.customSeparator, separatorCountsTowardsLength: DEFAULT_GENERATOR_PREFERENCES.separatorCountsTowardsLength, segmentLength: DEFAULT_GENERATOR_PREFERENCES.segmentLength });
const ssh = reactive({ algorithm: DEFAULT_GENERATOR_PREFERENCES.sshKeyAlgorithm, rsaSize: DEFAULT_GENERATOR_PREFERENCES.sshKeyRsaSize });
const sshResult = ref<SshKeyPairData | null>(null);
const revealedPrivateKey = ref(false);
const generating = ref(false);
const entropy = computed(() => mode.value === "password" ? passwordStrengthBits(result.value) : 0);
const resultBadge = computed(() => {
  if (mode.value === "password") {
    const tone = generatorStrengthTone(entropy.value);
    return { tone, icon: "verified_user" };
  }
  if (mode.value === "word") return { tone: "primary" as const, icon: "abc" };
  if (mode.value === "pin") return { tone: "tertiary" as const, icon: "pin" };
  if (mode.value === "ssh") return { tone: "primary" as const, icon: "key" };
  return { tone: "secondary" as const, icon: "text_fields" };
});
const symbolSource = computed({
  get: () => password.useSymbolExclusionMode ? "exclusion" : "custom",
  set: (value: string) => { password.useSymbolExclusionMode = value !== "custom"; }
});
const hasCustomPasswordRules = computed(() =>
  password.uppercaseMin !== DEFAULT_GENERATOR_PREFERENCES.uppercaseMin ||
  password.lowercaseMin !== DEFAULT_GENERATOR_PREFERENCES.lowercaseMin ||
  password.numbersMin !== DEFAULT_GENERATOR_PREFERENCES.numbersMin ||
  password.symbolsMin !== DEFAULT_GENERATOR_PREFERENCES.symbolsMin ||
  !password.useSymbolExclusionMode ||
  password.excludedSymbols.length > 0 ||
  password.excludeAmbiguous ||
  password.excludeSimilar !== DEFAULT_GENERATOR_PREFERENCES.excludeSimilar
);
const hasWordSegmentRules = computed(() =>
  Boolean(words.separator) || words.segmentLength > 0 || words.separatorCountsTowardsLength !== DEFAULT_GENERATOR_PREFERENCES.separatorCountsTowardsLength
);

function toPreferences() {
  return normalizeGeneratorPreferences({
    selectedGenerator: mode.value === "pin" ? "PIN" : mode.value === "passphrase" ? "PASSPHRASE" : mode.value === "word" ? "PASSWORD" : mode.value === "ssh" ? "SSH_KEY" : "SYMBOL",
    symbolLength: password.length,
    includeUppercase: password.uppercase,
    includeLowercase: password.lowercase,
    includeNumbers: password.numbers,
    includeSymbols: password.symbols,
    useSymbolExclusionMode: password.useSymbolExclusionMode,
    excludedSymbols: password.excludedSymbols,
    customSymbols: password.customSymbols,
    excludeSimilar: password.excludeSimilar,
    excludeAmbiguous: password.excludeAmbiguous,
    uppercaseMin: password.uppercase ? password.uppercaseMin : 0,
    lowercaseMin: password.lowercase ? password.lowercaseMin : 0,
    numbersMin: password.numbers ? password.numbersMin : 0,
    symbolsMin: password.symbols ? password.symbolsMin : 0,
    passphraseWordCount: phrase.length,
    passphraseDelimiter: phrase.delimiter,
    passphraseCapitalize: phrase.capitalize,
    passphraseIncludeNumber: phrase.includeNumber,
    passphraseCustomWord: phrase.customWord,
    pinLength: pin.length,
    passwordLength: words.length,
    firstLetterUppercase: words.firstLetterUppercase,
    includeNumbersInPassword: words.includeNumbers,
    customSeparator: words.separator,
    separatorCountsTowardsLength: words.separatorCountsTowardsLength,
    segmentLength: words.segmentLength,
    sshKeyAlgorithm: ssh.algorithm,
    sshKeyRsaSize: ssh.rsaSize
  });
}

function applyPreferences(preferences: ReturnType<typeof normalizeGeneratorPreferences>) {
  password.length = preferences.symbolLength;
  password.uppercase = preferences.includeUppercase;
  password.lowercase = preferences.includeLowercase;
  password.numbers = preferences.includeNumbers;
  password.symbols = preferences.includeSymbols;
  password.useSymbolExclusionMode = preferences.useSymbolExclusionMode;
  password.excludedSymbols = preferences.excludedSymbols;
  password.customSymbols = preferences.customSymbols;
  password.excludeSimilar = preferences.excludeSimilar;
  password.excludeAmbiguous = preferences.excludeAmbiguous;
  password.uppercaseMin = preferences.uppercaseMin || 1;
  password.lowercaseMin = preferences.lowercaseMin || 1;
  password.numbersMin = preferences.numbersMin || 1;
  password.symbolsMin = preferences.symbolsMin || 1;
  pin.length = preferences.pinLength;
  phrase.length = preferences.passphraseWordCount;
  phrase.delimiter = preferences.passphraseDelimiter;
  phrase.capitalize = preferences.passphraseCapitalize;
  phrase.includeNumber = preferences.passphraseIncludeNumber;
  phrase.customWord = preferences.passphraseCustomWord;
  words.length = preferences.passwordLength;
  words.firstLetterUppercase = preferences.firstLetterUppercase;
  words.includeNumbers = preferences.includeNumbersInPassword;
  words.separator = preferences.customSeparator;
  words.separatorCountsTowardsLength = preferences.separatorCountsTowardsLength;
  words.segmentLength = preferences.segmentLength;
  ssh.algorithm = preferences.sshKeyAlgorithm;
  ssh.rsaSize = preferences.sshKeyRsaSize;
  mode.value = preferences.selectedGenerator === "PIN" ? "pin" : preferences.selectedGenerator === "PASSPHRASE" ? "passphrase" : preferences.selectedGenerator === "PASSWORD" ? "word" : preferences.selectedGenerator === "SSH_KEY" ? "ssh" : "password";
}

async function restore() {
  try { applyPreferences(await preferencesStore.load()); }
  catch { /* 首次运行使用默认值。 */ }
  restored = true;
}

function persist() {
  if (!restored) return;
  void preferencesStore.save(toPreferences()).catch(() => { /* 偏好保存失败不影响生成。 */ });
}

watch([password, pin, phrase, words, ssh, mode], persist, { deep: true });

async function generate() {
  if (generating.value) return;
  status.value = "";
  try {
    if (mode.value === "password") result.value = generatePassword({ length: password.length, uppercaseChars: password.uppercase ? undefined : "", lowercaseChars: password.lowercase ? undefined : "", numberChars: password.numbers ? undefined : "", symbolChars: password.symbols ? resolveAllowedSymbols(toPreferences()) : "", uppercaseMin: password.uppercase ? password.uppercaseMin : 0, lowercaseMin: password.lowercase ? password.lowercaseMin : 0, numbersMin: password.numbers ? password.numbersMin : 0, symbolsMin: password.symbols ? password.symbolsMin : 0, excludeSimilar: password.excludeSimilar, excludeAmbiguous: password.excludeAmbiguous });
    else if (mode.value === "word") result.value = generateWordPassword({ length: words.length, firstLetterUppercase: words.firstLetterUppercase, includeNumbers: words.includeNumbers, separator: words.separator, separatorCountsTowardsLength: words.separatorCountsTowardsLength, segmentLength: words.segmentLength });
    else if (mode.value === "pin") result.value = generatePin(pin.length);
    else if (mode.value === "ssh") {
      generating.value = true;
      revealedPrivateKey.value = false;
      sshResult.value = await generateSshKeyPair({ algorithm: ssh.algorithm === "RSA" ? "RSA" : "ED25519", rsaKeySize: ssh.rsaSize });
      result.value = "";
      generating.value = false;
      return;
    }
    else result.value = generatePassphrase(phrase);
  } catch (error) { status.value = error instanceof Error ? error.message : tr('无法生成。'); }
  generating.value = false;
}

async function copyText(value: string) {
  try { await writeSecretClipboard(value); status.value = tr('已复制到剪贴板。'); }
  catch { status.value = tr('复制失败，请手动选择内容。'); }
}

function toggleExcludedSymbol(symbol: string) {
  password.excludedSymbols = password.excludedSymbols.includes(symbol)
    ? [...password.excludedSymbols].filter((value) => value !== symbol).join("")
    : password.excludedSymbols + symbol;
}

async function copyResult() {
  if (!result.value) return;
  await copyText(result.value);
}

function changeMode(value: Mode) {
  mode.value = value;
  if (value !== "ssh") { sshResult.value = null; revealedPrivateKey.value = false; }
  void generate();
}

async function loadHistory() {
  historyBusy.value = true;
  historyError.value = "";
  try {
    const pages = await Promise.all(props.providers
      .filter((provider) => provider.kind === "monica-webdav" && provider.enabled)
      .map(async (provider) => (await vaultClient.listAndroidGeneratorHistory(provider.id))
        .map((entry) => ({ ...entry, providerId: provider.id, providerName: provider.name }))));
    history.value = pages.flat().sort((left, right) => right.timestamp - left.timestamp);
  } catch (error) {
    historyError.value = error instanceof Error ? error.message : tr('无法读取 Android 生成历史。');
  } finally {
    historyBusy.value = false;
  }
}

function toggleHistorySecret(id: string) {
  const next = new Set(revealedHistory.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  revealedHistory.value = next;
}

function historyEntryKey(entry: GeneratorHistoryRow): string {
  return `${entry.providerId}:${entry.id}`;
}

async function deleteHistoryEntry(entry: GeneratorHistoryRow) {
  if (pendingDelete.value !== historyEntryKey(entry)) {
    pendingDelete.value = historyEntryKey(entry);
    return;
  }
  historyBusy.value = true;
  historyError.value = "";
  try {
    await vaultClient.deleteAndroidGeneratorHistory(entry.providerId, entry.id);
    pendingDelete.value = "";
    await loadHistory();
  } catch (error) {
    historyError.value = error instanceof Error ? error.message : tr('无法删除 Android 生成历史。');
    historyBusy.value = false;
  }
}

function historyTypeLabel(type: string): string {
  return ({ SYMBOL: tr('密码'), PASSWORD: tr('单词密码'), PASSPHRASE: tr('密码短语'), PIN: "PIN", AUTOFILL: tr('自动填充') } as Record<string, string>)[type.toUpperCase()] || type;
}

function historyContext(entry: GeneratorHistoryRow): string {
  return entry.username || entry.domain || entry.packageName || tr('未关联账号');
}

function historyTime(timestamp: number): string {
  return new Intl.DateTimeFormat(locale.value, { dateStyle: "medium", timeStyle: "short" }).format(new Date(timestamp));
}

onMounted(async () => {
  await restore();
  generate();
  await loadHistory();
});
</script>

<template>
  <section class="generator-panel" aria-labelledby="generator-result-title">
    <m3e-card variant="filled" class="generator-result" :class="{ 'generator-result--ssh': mode === 'ssh' }">
      <div v-if="mode !== 'ssh'" slot="content" class="generator-result-content">
        <div class="generator-result-lead">
          <m3e-loading-indicator v-if="generating" class="generator-loading" variant="contained" aria-hidden="true"></m3e-loading-indicator>
          <M3eIconBadge v-else class="generator-strength-badge" :tone="resultBadge.tone" :animate-on-hover="false" size="48px" icon-size="22px" aria-hidden="true"><m3e-icon :name="resultBadge.icon" /></M3eIconBadge>
          <div class="generator-result-copy"><span id="generator-result-title">{{ tr('生成结果') }}</span><output aria-live="polite">{{ result }}</output><small v-if="mode === 'password'" class="generator-entropy-pill">{{ tr('约 {0} bit', { 0: entropy }) }}</small></div>
        </div>
        <div class="generator-result-actions"><m3e-icon-button :aria-label="tr('重新生成')" :title="tr('重新生成')" @click="generate"><m3e-icon name="refresh"></m3e-icon></m3e-icon-button><m3e-icon-button :aria-label="tr('复制结果')" :title="tr('复制结果')" @click="copyResult"><m3e-icon name="content_copy"></m3e-icon></m3e-icon-button></div>
      </div>

      <div v-else slot="content" class="generator-ssh-card">
        <div class="generator-ssh-head">
          <m3e-loading-indicator v-if="generating" class="generator-loading" variant="contained" aria-hidden="true"></m3e-loading-indicator>
          <M3eIconBadge v-else class="generator-strength-badge" :tone="resultBadge.tone" :animate-on-hover="false" size="48px" icon-size="22px" aria-hidden="true"><m3e-icon :name="resultBadge.icon" /></M3eIconBadge>
          <div class="generator-ssh-heading">
            <span id="generator-result-title" class="generator-ssh-title">{{ tr('SSH 密钥') }}</span>
            <small v-if="sshResult" class="generator-ssh-algo-pill">{{ tr('{0} · {1} 位', { 0: sshResult.algorithm, 1: sshResult.keySize }) }}</small>
          </div>
        </div>

        <div v-if="sshResult" class="generator-ssh-result">
          <dl class="generator-ssh-facts">
            <div><dt>{{ tr('算法') }}</dt><dd>{{ tr('{0} · {1} 位', { 0: sshResult.algorithm, 1: sshResult.keySize }) }}</dd></div>
            <div><dt>{{ tr('指纹') }}</dt><dd><code>{{ sshResult.fingerprintSha256 }}</code></dd></div>
          </dl>
          <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field field-wide"><label slot="label">{{ tr('公钥（OpenSSH）') }}</label><textarea class="generator-ssh-text" readonly rows="3" :value="sshResult.publicKeyOpenSsh" :aria-label="tr('公钥内容')"></textarea></m3e-form-field>
          <div class="generator-ssh-actions">
            <m3e-button variant="tonal" type="button" @click="copyText(sshResult.publicKeyOpenSsh)"><m3e-icon slot="icon" name="content_copy" aria-hidden="true"></m3e-icon>{{ tr('复制公钥') }}</m3e-button>
            <m3e-button variant="outlined" type="button" @click="revealedPrivateKey = !revealedPrivateKey"><m3e-icon slot="icon" :name="revealedPrivateKey ? 'visibility_off' : 'visibility'" aria-hidden="true"></m3e-icon>{{ revealedPrivateKey ? tr('隐藏私钥') : tr('显示私钥') }}</m3e-button>
            <m3e-button v-if="revealedPrivateKey" variant="outlined" type="button" @click="copyText(sshResult.privateKeyOpenSsh)"><m3e-icon slot="icon" name="content_copy" aria-hidden="true"></m3e-icon>{{ tr('复制私钥') }}</m3e-button>
          </div>
          <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" v-if="revealedPrivateKey" class="field field-wide"><label slot="label">{{ tr('私钥（OpenSSH，请妥善保管）') }}</label><textarea class="generator-ssh-text" readonly rows="8" :value="sshResult.privateKeyOpenSsh" :aria-label="tr('私钥内容')"></textarea></m3e-form-field>
          <p class="generator-ssh-note"><m3e-icon name="shield_lock" aria-hidden="true"></m3e-icon><span>{{ tr('私钥仅保存在本页面内存中，不会写入密码库或同步数据。') }}</span></p>
        </div>
      </div>
    </m3e-card>

    <m3e-tabs variant="primary" stretch class="generator-tabs" :aria-label="tr('生成类型')">
      <m3e-tab v-for="entry in ([['password','密码','password'],['word','单词','abc'],['pin','PIN','pin'],['passphrase','短语','text_fields'],['ssh','SSH 密钥','key']] as const)" :key="entry[0]" :selected.prop="mode === entry[0]" @input="changeMode(entry[0])"><m3e-icon slot="icon" :name="entry[2]"></m3e-icon><span>{{ tr(entry[1]) }}</span></m3e-tab>
    </m3e-tabs>

    <form class="generator-form" @submit.prevent="generate">
      <template v-if="mode === 'password'">
        <div class="field field-wide generator-slider-field">
          <div class="generator-slider-head">
            <span>{{ tr('长度：{0}', { 0: password.length }) }}</span>
          </div>
          <m3e-slider labelled :min.prop="4" :max.prop="64" :step.prop="1"><m3e-slider-thumb :value.prop="password.length" :aria-label="tr('长度：{0}', { 0: password.length })" @input="password.length = ($event.target as HTMLElement &amp; { value: number }).value" /></m3e-slider>
        </div>
        <fieldset class="generator-options generator-options--primary field-wide">
          <legend>{{ tr('字符类型') }}</legend>
          <label v-choice-label><m3e-checkbox :checked.prop="password.uppercase" @input="password.uppercase = ($event.target as HTMLElement &amp; { checked: boolean }).checked" />{{ tr('大写字母') }}</label>
          <label v-choice-label><m3e-checkbox :checked.prop="password.lowercase" @input="password.lowercase = ($event.target as HTMLElement &amp; { checked: boolean }).checked" />{{ tr('小写字母') }}</label>
          <label v-choice-label><m3e-checkbox :checked.prop="password.numbers" @input="password.numbers = ($event.target as HTMLElement &amp; { checked: boolean }).checked" />{{ tr('数字') }}</label>
          <label v-choice-label><m3e-checkbox :checked.prop="password.symbols" @input="password.symbols = ($event.target as HTMLElement &amp; { checked: boolean }).checked" />{{ tr('符号') }}</label>
        </fieldset>
        <m3e-expansion-panel class="generator-advanced field-wide">
          <span slot="header" class="generator-advanced-header">
            <m3e-icon name="tune" aria-hidden="true" />
            <span>{{ tr('高级规则与符号') }}</span>
            <small v-if="hasCustomPasswordRules" class="generator-advanced-badge">{{ tr('已自定义') }}</small>
          </span>
          <div class="generator-advanced-body">
            <fieldset class="generator-suboptions"><legend>{{ tr('最少数量') }}</legend><div class="generator-min-grid"><m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always"><input v-model.number="password.uppercaseMin" class="generator-min-input" type="number" min="0" max="32" :disabled="!password.uppercase" :aria-label="tr('大写最少数量')" /><label slot="label">{{ tr('大写') }}</label></m3e-form-field><m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always"><input v-model.number="password.lowercaseMin" class="generator-min-input" type="number" min="0" max="32" :disabled="!password.lowercase" :aria-label="tr('小写最少数量')" /><label slot="label">{{ tr('小写') }}</label></m3e-form-field><m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always"><input v-model.number="password.numbersMin" class="generator-min-input" type="number" min="0" max="32" :disabled="!password.numbers" :aria-label="tr('数字最少数量')" /><label slot="label">{{ tr('数字') }}</label></m3e-form-field><m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always"><input v-model.number="password.symbolsMin" class="generator-min-input" type="number" min="0" max="32" :disabled="!password.symbols" :aria-label="tr('符号最少数量')" /><label slot="label">{{ tr('符号') }}</label></m3e-form-field></div></fieldset>
            <fieldset class="generator-suboptions"><legend>{{ tr('符号来源') }}</legend><m3e-radio-group class="generator-radio-options" :aria-label="tr('符号来源')"><label v-choice-label><m3e-radio :checked.prop="symbolSource === 'exclusion'" @input="symbolSource = 'exclusion'" value="exclusion" name="symbol-source" />{{ tr('排除默认符号') }}</label><label v-choice-label><m3e-radio :checked.prop="symbolSource === 'custom'" @input="symbolSource = 'custom'" value="custom" name="symbol-source" />{{ tr('自定义符号集') }}</label></m3e-radio-group>
              <div v-if="password.useSymbolExclusionMode" class="generator-symbol-grid">
                <label v-choice-label v-for="symbol in [...DEFAULT_SYMBOLS]" :key="symbol" class="generator-symbol-chip">
                  <m3e-checkbox :checked="!password.excludedSymbols.includes(symbol)" :aria-label="tr('使用符号 {0}', { 0: symbol })" @change="toggleExcludedSymbol(symbol)" />
                  <span>{{ symbol }}</span>
                </label>
              </div>
              <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" v-else class="field"><label slot="label">{{ tr('自定义符号集') }}</label><input v-model="password.customSymbols" :aria-label="tr('自定义符号集')" maxlength="256" /></m3e-form-field>
            </fieldset>
            <fieldset class="generator-suboptions generator-suboptions--inline"><legend>{{ tr('可读性') }}</legend><label v-choice-label><m3e-checkbox :checked.prop="password.excludeSimilar" @input="password.excludeSimilar = ($event.target as HTMLElement &amp; { checked: boolean }).checked" />{{ tr('排除 0 O l 1 I') }}</label><label v-choice-label><m3e-checkbox :checked.prop="password.excludeAmbiguous" @input="password.excludeAmbiguous = ($event.target as HTMLElement &amp; { checked: boolean }).checked" />{{ tr('排除模糊符号') }}</label></fieldset>
          </div>
        </m3e-expansion-panel>
      </template>
      <template v-else-if="mode === 'word'">
        <div class="field field-wide generator-slider-field"><span>{{ tr('长度：{0}', { 0: words.length }) }}</span><m3e-slider labelled :min.prop="4" :max.prop="128" :step.prop="1"><m3e-slider-thumb :value.prop="words.length" :aria-label="tr('单词密码长度')" @input="words.length = ($event.target as HTMLElement &amp; { value: number }).value" /></m3e-slider></div>
        <fieldset class="generator-options generator-options--primary field-wide"><legend>{{ tr('选项') }}</legend><label v-choice-label><m3e-checkbox :checked.prop="words.firstLetterUppercase" @input="words.firstLetterUppercase = ($event.target as HTMLElement &amp; { checked: boolean }).checked" />{{ tr('首字母大写') }}</label><label v-choice-label><m3e-checkbox :checked.prop="words.includeNumbers" @input="words.includeNumbers = ($event.target as HTMLElement &amp; { checked: boolean }).checked" />{{ tr('附加数字') }}</label></fieldset>
        <m3e-expansion-panel class="generator-advanced field-wide" :open.prop="hasWordSegmentRules">
          <span slot="header" class="generator-advanced-header">
            <m3e-icon name="tune" aria-hidden="true" />
            <span>{{ tr('分隔符与分段') }}</span>
            <small v-if="hasWordSegmentRules" class="generator-advanced-badge">{{ tr('已自定义') }}</small>
          </span>
          <div class="generator-advanced-body">
            <m3e-form-field v-field-label variant="filled" hide-required-marker hide-subscript="always" class="field"><label slot="label">{{ tr('自定义分隔符（可选）') }}</label><input v-model="words.separator" maxlength="8" :aria-label="tr('自定义分隔符')" /></m3e-form-field>
            <label v-choice-label class="favorite-row"><m3e-checkbox :checked.prop="words.separatorCountsTowardsLength" @input="words.separatorCountsTowardsLength = ($event.target as HTMLElement &amp; { checked: boolean }).checked" />{{ tr('分隔符计入长度') }}</label>
            <div class="field generator-slider-field"><span>{{ tr('分段长度：{0}', { 0: words.segmentLength }) }}</span><m3e-slider labelled :min.prop="0" :max.prop="20" :step.prop="1"><m3e-slider-thumb :value.prop="words.segmentLength" :aria-label="tr('分段长度')" @input="words.segmentLength = ($event.target as HTMLElement &amp; { value: number }).value" /></m3e-slider></div>
          </div>
        </m3e-expansion-panel>
      </template>
      <template v-else-if="mode === 'pin'"><m3e-form-field v-field-label variant="filled" hide-required-marker class="field field-wide"><label slot="label">{{ tr('PIN 长度') }}</label><input v-model.number="pin.length" type="number" min="1" max="128" inputmode="numeric" /></m3e-form-field></template>
      <template v-else-if="mode === 'ssh'">
        <m3e-form-field v-field-label variant="filled" hide-required-marker class="field"><label slot="label">{{ tr('算法') }}</label><component :is="materialSelectTag" @input="ssh.algorithm = ($event.target as HTMLElement &amp; { value: GeneratorPreferences['sshKeyAlgorithm'] }).value"  :aria-label="tr('SSH 算法')"><component :is="materialOptionTag" :selected.prop="String(ssh.algorithm ?? '') === String('ED25519')" value="ED25519">Ed25519</component><component :is="materialOptionTag" :selected.prop="String(ssh.algorithm ?? '') === String('RSA')" value="RSA">RSA</component></component></m3e-form-field>
        <m3e-form-field v-field-label variant="filled" hide-required-marker v-if="ssh.algorithm === 'RSA'" class="field"><label slot="label">{{ tr('RSA 位数') }}</label><component :is="materialSelectTag" @input="ssh.rsaSize = Number(($event.target as HTMLElement &amp; { value: string }).value)"  :aria-label="tr('RSA 位数')"><component :is="materialOptionTag" :selected.prop="String(ssh.rsaSize ?? '') === String('2048')" value="2048">2048</component><component :is="materialOptionTag" :selected.prop="String(ssh.rsaSize ?? '') === String('3072')" value="3072">3072</component><component :is="materialOptionTag" :selected.prop="String(ssh.rsaSize ?? '') === String('4096')" value="4096">4096</component></component></m3e-form-field>
      </template>
      <template v-else><m3e-form-field v-field-label variant="filled" hide-required-marker class="field"><label slot="label">{{ tr('单词数') }}</label><input v-model.number="phrase.length" type="number" min="1" max="32" /></m3e-form-field><m3e-form-field v-field-label variant="filled" hide-required-marker class="field"><label slot="label">{{ tr('分隔符') }}</label><input v-model="phrase.delimiter" maxlength="8" /></m3e-form-field><m3e-form-field v-field-label variant="filled" hide-required-marker class="field field-wide"><label slot="label">{{ tr('自定义单词（可选）') }}</label><input v-model="phrase.customWord" /></m3e-form-field><label v-choice-label class="favorite-row"><m3e-checkbox :checked.prop="phrase.capitalize" @input="phrase.capitalize = ($event.target as HTMLElement &amp; { checked: boolean }).checked"   />{{ tr('首字母大写') }}</label><label v-choice-label class="favorite-row"><m3e-checkbox :checked.prop="phrase.includeNumber" @input="phrase.includeNumber = ($event.target as HTMLElement &amp; { checked: boolean }).checked"   />{{ tr('附加数字') }}</label></template>
      <p v-if="status" class="generator-status field-wide" aria-live="polite">{{ status }}</p>
      <footer class="field-wide"><m3e-button variant="filled" type="submit"><m3e-icon slot="icon" name="refresh"></m3e-icon>{{ tr('重新生成') }}</m3e-button></footer>
    </form>

    <m3e-expansion-panel class="generator-history">
      <span slot="header">
        <m3e-icon name="history"></m3e-icon><strong>{{ tr('Android 生成历史') }}</strong>
        <span class="generator-history-count">{{ history.length }}</span>
      </span>
      <div class="generator-history-body">
        <div class="generator-history-toolbar">
          <span>{{ props.providers.filter((provider) => provider.kind === 'monica-webdav' && provider.enabled).length ? tr('来自 Monica Android WebDAV') : tr('尚未连接 Android WebDAV') }}</span>
          <m3e-icon-button :aria-label="tr('刷新 Android 生成历史')" :title="tr('刷新')" :disabled="historyBusy" @click="loadHistory"><m3e-icon name="refresh"></m3e-icon></m3e-icon-button>
        </div>
        <p v-if="historyError" class="form-error" role="alert">{{ historyError }}</p>
        <p v-else-if="historyBusy && !history.length" class="generator-history-empty generator-history-loading"><m3e-loading-indicator class="inline-loading-indicator" aria-hidden="true"></m3e-loading-indicator><span>{{ tr('正在读取…') }}</span></p>
        <ul v-else-if="history.length" class="generator-history-list">
          <li v-for="entry in history" :key="`${entry.providerId}:${entry.id}`">
            <div class="generator-history-main">
              <code :aria-label="revealedHistory.has(historyEntryKey(entry)) ? tr('已显示生成值') : tr('生成值已隐藏')">{{ revealedHistory.has(historyEntryKey(entry)) ? entry.password : '••••••••' }}</code>
              <span>{{ historyTypeLabel(entry.type) }}</span>
            </div>
            <div class="generator-history-meta"><span>{{ historyContext(entry) }}</span><time :datetime="new Date(entry.timestamp).toISOString()">{{ historyTime(entry.timestamp) }}</time><span>{{ entry.providerName }}</span></div>
            <div class="generator-history-actions">
              <m3e-icon-button :aria-label="revealedHistory.has(historyEntryKey(entry)) ? tr('隐藏生成值') : tr('显示生成值')" :title="revealedHistory.has(historyEntryKey(entry)) ? tr('隐藏') : tr('显示')" @click="toggleHistorySecret(historyEntryKey(entry))"><m3e-icon :name="revealedHistory.has(historyEntryKey(entry)) ? 'visibility_off' : 'visibility'"></m3e-icon></m3e-icon-button>
              <m3e-button variant="text" v-if="pendingDelete === historyEntryKey(entry)" type="button" class="generator-history-confirm" @click="deleteHistoryEntry(entry)">{{ tr('确认删除') }}</m3e-button>
              <m3e-icon-button v-else :aria-label="tr('删除生成历史')" :title="tr('删除')" @click="deleteHistoryEntry(entry)"><m3e-icon name="delete"></m3e-icon></m3e-icon-button>
              <m3e-icon-button v-if="pendingDelete === historyEntryKey(entry)" :aria-label="tr('取消删除')" :title="tr('取消')" @click="pendingDelete = ''"><m3e-icon name="close"></m3e-icon></m3e-icon-button>
            </div>
          </li>
        </ul>
        <p v-else class="generator-history-empty">{{ tr('没有可读取的 Android 生成历史') }}</p>
      </div>
    </m3e-expansion-panel>
  </section>
</template>

<style scoped>
.generator-ssh-card {
  display: grid;
  gap: 14px;
  min-width: 0;
}
.generator-ssh-head {
  display: flex;
  align-items: center;
  gap: 14px;
  min-width: 0;
}
.generator-ssh-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
  min-width: 0;
  flex: 1 1 auto;
}
.generator-ssh-title {
  font-size: 1rem;
  font-weight: 600;
  line-height: 1.3;
  letter-spacing: -0.01em;
  color: var(--md-sys-color-on-surface, var(--app-text));
  overflow-wrap: anywhere;
}
.generator-ssh-algo-pill {
  display: inline-flex;
  align-items: center;
  width: fit-content;
  max-width: 100%;
  padding: 2px 10px;
  border-radius: 999px;
  background: var(--md-sys-color-primary-container, var(--app-selected));
  color: var(--md-sys-color-on-primary-container, var(--app-primary));
  font-size: 0.75rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.generator-ssh-card .generator-ssh-result {
  display: grid;
  gap: 12px;
  padding: 0;
  border-radius: 0;
  background: transparent;
  min-width: 0;
}
.generator-ssh-card .generator-ssh-facts {
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 12px 14px;
  border-radius: 16px;
  background: var(--md-sys-color-surface-container-low, var(--app-surface-2));
  min-width: 0;
}
.generator-ssh-card .generator-ssh-facts > div {
  display: grid;
  grid-template-columns: minmax(0, auto) minmax(0, 1fr);
  align-items: baseline;
  gap: 4px 12px;
  min-width: 0;
}
.generator-ssh-card .generator-ssh-facts dt {
  font-size: 0.78125rem;
  font-weight: 600;
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
}
.generator-ssh-card .generator-ssh-facts dd {
  margin: 0;
  min-width: 0;
  font-size: 0.875rem;
  color: var(--md-sys-color-on-surface, var(--app-text));
  overflow-wrap: anywhere;
}
.generator-ssh-card .generator-ssh-facts code {
  font-family: ui-monospace, "Cascadia Code", Consolas, monospace;
  font-size: 0.8125rem;
  line-height: 1.45;
  color: var(--md-sys-color-on-surface, var(--app-text));
  overflow-wrap: anywhere;
}
.generator-ssh-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.generator-ssh-actions m3e-button {
  max-width: 100%;
  white-space: normal;
}
.generator-ssh-note {
  margin: 0;
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 14px;
  background: var(--md-sys-color-surface-container-low, var(--app-surface-2));
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
  font-size: 0.8125rem;
  line-height: 1.5;
  overflow-wrap: anywhere;
}
.generator-ssh-note m3e-icon {
  --m3e-icon-size: 18px;
  flex: 0 0 auto;
  margin-top: 1px;
  color: var(--md-sys-color-primary, var(--app-primary));
}
.generator-ssh-note span {
  min-width: 0;
  color: inherit;
}
.generator-options--primary {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 20px;
  padding: 12px 4px;
  border: 0;
  border-top: 1px solid color-mix(in srgb, var(--md-sys-color-outline-variant, var(--app-outline)) 55%, transparent);
  border-radius: 0;
  background: transparent;
}
.generator-options--primary legend {
  padding: 0 4px 4px 0;
  font-size: .8rem;
  font-weight: 600;
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
}
.generator-advanced {
  border-top: 1px solid color-mix(in srgb, var(--md-sys-color-outline-variant, var(--app-outline)) 55%, transparent);
  background: transparent;
  --m3e-expansion-panel-container-color: transparent;
  --m3e-expansion-panel-shape: 12px;
  --m3e-expansion-panel-open-shape: 12px;
  --m3e-expansion-header-collapsed-height: auto;
  --m3e-expansion-header-expanded-height: auto;
  --m3e-expansion-header-padding-left: 4px;
  --m3e-expansion-header-padding-right: 10px;
  --m3e-expansion-panel-content-padding: 4px 4px 12px;
}
.generator-advanced-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 8px;
  font-size: .875rem;
  font-weight: 500;
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
}
.generator-advanced-header m3e-icon { --m3e-icon-size: 18px; flex: 0 0 auto; }
.generator-advanced-badge {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--md-sys-color-secondary-container, var(--app-selected));
  color: var(--md-sys-color-on-secondary-container, var(--app-text));
  font-size: .72rem;
  font-weight: 600;
}
.generator-advanced-body {
  display: grid;
  gap: 16px;
  padding-top: 8px;
}
.generator-suboptions {
  display: grid;
  gap: 10px;
  margin: 0;
  padding: 0;
  border: 0;
  min-width: 0;
}
.generator-suboptions legend {
  padding: 0 0 6px;
  font-size: .8rem;
  font-weight: 600;
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
}
.generator-suboptions--inline {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 20px;
}
.generator-min-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}
@media (max-width: 560px) {
  .generator-ssh-card .generator-ssh-facts > div {
    grid-template-columns: minmax(0, 1fr);
  }
  .generator-ssh-actions m3e-button {
    flex: 1 1 auto;
  }
  .generator-min-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
