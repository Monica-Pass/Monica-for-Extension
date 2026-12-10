<script setup lang="ts">
import InlinePasswordGenerator from "./InlinePasswordGenerator.vue";
import { computed, nextTick, reactive, ref } from 'vue';
import type { LoginForm } from '../manager/login-form';
import { addProjectCredentialGroup, setProjectCredentialGroupLabel, setProjectCredentialGroupNote, addProjectCredentialPassword, projectCredentialFormGroups, setProjectCredentialFormValue, moveProjectCredentialPassword, projectCredentialRowBindingId, projectCredentialRowHasBinding, setProjectCredentialAuthenticator } from '../manager/project-credential-form';
import ContentOrderList from './ContentOrderList.vue';
import LoginAuthenticatorSetup from './LoginAuthenticatorSetup.vue';
import type { TotpItem, VaultItem } from '../core/model';
import { projectRemovalRows, selectProjectPasswordRemoval } from '../manager/project-removal-form';
import { tr } from '../i18n';

const props = defineProps<{ form: LoginForm; items: VaultItem[]; canAdd: boolean; canRemoveOriginal: boolean; editing: boolean; hideAddGroup?: boolean; groupLabels: Record<string, string>; groups: NonNullable<ReturnType<typeof projectCredentialFormGroups>> }>();
const selected = computed(() => new Set(props.form.removedPasswordIds ?? []));
const otpUri = computed(() => props.form.uriRules.find(rule => rule.uri.trim())?.uri);
const groupPreviews = computed(() => {
  const linked = new Map(props.items.filter((item): item is TotpItem => item.kind === 'totp' && !item.deletedAt && !item.archivedAt)
    .map(item => [item.id, item]));
  return new Map(props.groups.map(group => {
    const choices = new Set(group.rows.filter(row => !selected.value.has(row.metadata!.passwordId)).map(row =>
      linked.get(projectCredentialRowBindingId(props.form, row.index, props.items) ?? '')));
    return [group.id, { ambiguous: choices.size > 1, item: choices.values().next().value }] as const;
  }));
});
const removalRows = computed(() => projectRemovalRows(props.form));
const activeCount = computed(() => removalRows.value.filter(row => !row.removed).length);
type Group = NonNullable<ReturnType<typeof projectCredentialFormGroups>>[number];
const allRemoved = (group: Group) => group.rows.every(row => selected.value.has(row.metadata!.passwordId));
function removable(index: number) { return props.canRemoveOriginal || (index === -1 ? !props.editing : !props.form.groupMembers[index].original); }
function canRemoveGroup(group: Group) { return group.rows.every(row => removable(row.index)) && group.rows.filter(row => !selected.value.has(row.metadata!.passwordId)).length < activeCount.value; }
async function mark(ids: string[], remove: boolean, event: Event) {
  const button = event.currentTarget as HTMLElement;
  const section = button.closest('section');
  const row = button.closest('[data-password-row]');
  try { selectProjectPasswordRemoval(props.form, ids, remove); error.value = ''; }
  catch (cause) { error.value = cause instanceof Error ? cause.message : String(cause); }
  await nextTick();
  if (button.isConnected) button.focus();
  else (row?.isConnected ? row.querySelector<HTMLElement>('[data-remove-password]') : section?.querySelector<HTMLElement>('[data-remove-group]'))?.focus();
}
const error = ref('');
function add(groupId: string) { try { addProjectCredentialPassword(props.form, groupId); error.value = ''; } catch (cause) { error.value = cause instanceof Error ? cause.message : String(cause); } }
function addGroup() { try { addProjectCredentialGroup(props.form); error.value = ''; } catch (cause) { error.value = cause instanceof Error ? cause.message : String(cause); } }
function label(groupId: string, text: string) { try { setProjectCredentialGroupLabel(props.form, groupId, text); error.value = ''; } catch (cause) { error.value = cause instanceof Error ? cause.message : String(cause); } }
function note(groupId: string, text: string) { try { setProjectCredentialGroupNote(props.form, groupId, text); error.value = ''; } catch (cause) { error.value = cause instanceof Error ? cause.message : String(cause); } }
function move(groupId: string, token: string, target: string, after: boolean) { try { moveProjectCredentialPassword(props.form, groupId, token, target, after); error.value = ''; } catch (cause) { error.value = cause instanceof Error ? cause.message : String(cause); } }
const revealed = ref(new Set<number>());
const otpRevealed = ref(new Set<string>());
const generatorOpen = reactive<Record<string, boolean>>({});
function toggle(index: number) { const next = new Set(revealed.value); if (!next.delete(index)) next.add(index); revealed.value = next; }
function toggleOtp(groupId: string) { const next = new Set(otpRevealed.value); if (!next.delete(groupId)) next.add(groupId); otpRevealed.value = next; }
function applyAuthenticator(groupId: string, otp: string) {
  const group = projectCredentialFormGroups(props.form)?.find(group => group.id === groupId);
  if (group && !allRemoved(group)) setProjectCredentialAuthenticator(props.form, group.rows.map(row => row.index), otp, props.items);
}
const value = (event: Event) => (event.target as HTMLInputElement).value;
</script>
<template>
  <div class="project-credential-groups" data-project-credential-editor>
    <section v-for="group in groups" :key="group.id" class="project-credential-group" :data-credential-group="group.id" :aria-label="groupLabels[`CREDENTIAL:${group.id}`]">
      <div class="credential-group-heading">
        <h3>{{ groupLabels[`CREDENTIAL:${group.id}`] }}</h3>
        <m3e-button v-if="group.rows.every(row => removable(row.index))" type="button" variant="text" data-remove-group :disabled="!allRemoved(group) && !canRemoveGroup(group)" @click="mark(group.rows.map(row => row.metadata!.passwordId), !allRemoved(group), $event)">{{ allRemoved(group) ? tr('撤销移除整组') : tr('移除整组') }}</m3e-button>
      </div>
      <p v-if="allRemoved(group)" class="removed-group" role="status">{{ tr('整组待移除，保存项目后生效。') }}</p>
      <template v-else>
        <m3e-expansion-panel v-if="canAdd && group.rows.length > 1 && !selected.size" class="password-order editor-disclosure">
          <span slot="header" class="editor-disclosure-head"><m3e-icon name="swap_vert" aria-hidden="true" /><span>{{ tr('密码顺序') }}</span></span>
          <ContentOrderList :tokens="group.rows.map(row => row.metadata!.passwordId)" :label="token => tr('密码 {0}', {0: group.rows.findIndex(row => row.metadata!.passwordId === token) + 1})" @move="(token,target,after) => move(group.id,token,target,after)" />
        </m3e-expansion-panel>
        <m3e-form-field class="credential-label" v-field-label variant="filled" hide-subscript="always">
          <m3e-icon slot="prefix" name="label" aria-hidden="true" />
          <label slot="label">{{ tr('凭据组名称') }}</label>
          <input :value="group.label" autocomplete="off" @input="label(group.id, value($event))" />
        </m3e-form-field>
        <div class="credential-joined-fields">
          <m3e-form-field v-field-label variant="filled" hide-subscript="always" class="credential-first">
            <m3e-icon slot="prefix" name="person" aria-hidden="true" />
            <label slot="label">{{ tr('用户名') }}</label>
            <input :value="group.rows[0].username" autocomplete="off" @input="setProjectCredentialFormValue(props.form, group.rows.map(row => row.index), 'username', value($event))" />
          </m3e-form-field>
          <div v-for="(row, index) in group.rows" :key="row.metadata!.passwordId" class="password-row" :data-password-row="row.metadata!.passwordId" :data-removed="selected.has(row.metadata!.passwordId)">
            <div v-if="selected.has(row.metadata!.passwordId)" class="password-row-heading">
              <span>{{ tr('密码 {0}', {0: index + 1}) }}<small>{{ tr('待移除 · 保存后生效') }}</small></span>
              <m3e-icon-button v-if="removable(row.index)" type="button" data-remove-password :disabled="!selected.has(row.metadata!.passwordId) && activeCount <= 1" :aria-label="selected.has(row.metadata!.passwordId) ? tr('撤销移除密码 {0}', {0: index + 1}) : tr('移除密码 {0}', {0: index + 1})" @click="mark([row.metadata!.passwordId], !selected.has(row.metadata!.passwordId), $event)">
                <m3e-icon :name="selected.has(row.metadata!.passwordId) ? 'undo' : 'remove_circle'" />
              </m3e-icon-button>
            </div>
            <template v-else>
              <m3e-form-field v-field-label variant="filled" hide-subscript="always">
                <m3e-icon slot="prefix" name="lock" aria-hidden="true" />
                <label slot="label">{{ group.rows.length > 1 ? tr('密码 {0}', {0: index + 1}) : tr('密码') }}</label>
                <input :value="row.password" :aria-label="tr('密码 {0}', {0: index + 1})" :type="revealed.has(row.index) ? 'text' : 'password'" autocomplete="new-password" @input="setProjectCredentialFormValue(props.form, [row.index], 'password', value($event))" />
                <span slot="suffix" class="password-row-actions">
                  <m3e-icon-button type="button" toggle :selected.prop="revealed.has(row.index)" :aria-label="revealed.has(row.index) ? tr('隐藏') : tr('显示')" @beforeinput.prevent @click="toggle(row.index)">
                    <m3e-icon :name="revealed.has(row.index) ? 'visibility_off' : 'visibility'" />
                  </m3e-icon-button>
                  <m3e-icon-button type="button" :aria-label="tr('生成密码')" :aria-expanded="Boolean(generatorOpen[row.metadata!.passwordId])" @click="generatorOpen[row.metadata!.passwordId] = !generatorOpen[row.metadata!.passwordId]">
                    <m3e-icon name="refresh" />
                  </m3e-icon-button>
                  <m3e-icon-button v-if="removable(row.index)" type="button" data-remove-password :disabled="activeCount <= 1" :aria-label="tr('移除密码 {0}', {0: index + 1})" @click="mark([row.metadata!.passwordId], true, $event)">
                    <m3e-icon name="remove_circle" />
                  </m3e-icon-button>
                </span>
              </m3e-form-field>
              <InlinePasswordGenerator v-model:open="generatorOpen[row.metadata!.passwordId]" hide-trigger @use="setProjectCredentialFormValue(props.form, [row.index], 'password', $event)" />
            </template>
          </div>
          <m3e-form-field v-field-label variant="filled" hide-subscript="always">
            <m3e-icon slot="prefix" name="vpn_key" aria-hidden="true" />
            <label slot="label">{{ tr('验证码密钥（可选）') }}</label>
            <input :value="group.rows[0].otp" :type="otpRevealed.has(group.id) ? 'text' : 'password'" autocomplete="new-password" :placeholder="tr('Base32 或 otpauth URI')" @input="setProjectCredentialFormValue(props.form, group.rows.map(row => row.index), 'totpSecret', value($event))" />
            <m3e-icon-button slot="suffix" type="button" toggle :selected.prop="otpRevealed.has(group.id)" :aria-label="otpRevealed.has(group.id) ? tr('隐藏') : tr('显示')" @beforeinput.prevent @click="toggleOtp(group.id)">
              <m3e-icon :name="otpRevealed.has(group.id) ? 'visibility_off' : 'visibility'" />
            </m3e-icon-button>
          </m3e-form-field>
          <LoginAuthenticatorSetup :model-value="group.rows[0].otp" :issuer="form.name" :account-name="group.rows[0].username" :uri="otpUri"
            :bound="group.rows.some(row => projectCredentialRowHasBinding(form, row.index, items))"
            :bound-item="groupPreviews.get(group.id)?.item" :ambiguous-preview="groupPreviews.get(group.id)?.ambiguous"
            @apply="applyAuthenticator(group.id, $event)" />
          <m3e-form-field v-field-label variant="filled" hide-subscript="always" class="credential-last">
            <m3e-icon slot="prefix" name="notes" aria-hidden="true" />
            <label slot="label">{{ tr('凭据备注') }}</label>
            <textarea :value="group.note" rows="2" @input="note(group.id, value($event))" />
          </m3e-form-field>
        </div>
        <div v-if="canAdd" class="credential-group-footer">
          <m3e-button class="add-password" type="button" variant="text" :disabled="form.groupMembers.length >= 99" @click="add(group.id)">
            <m3e-icon slot="icon" name="add" />{{ tr('添加密码') }}
          </m3e-button>
        </div>
      </template>
    </section>
    <div v-if="canAdd && !hideAddGroup" class="credential-group-footer">
      <m3e-button class="add-group" type="button" variant="text" :disabled="form.groupMembers.length >= 99" @click="addGroup">
        <m3e-icon slot="icon" name="add" />{{ tr('添加凭据组') }}
      </m3e-button>
    </div>
    <p v-if="error" role="alert" class="form-error">{{ tr(error) }}</p>
  </div>
</template>
<style scoped>
.project-credential-groups { display: grid; gap: 14px; min-width: 0; }
.credential-group-footer { display: flex; justify-content: center; margin-top: 2px; }
.credential-label { width: 100%; margin-bottom: 8px; --m3e-form-field-container-shape: 22px; }
.password-order { margin-bottom: 8px; }
.project-credential-group { min-width: 0; }
.credential-group-heading, .password-row-heading { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0; }
.credential-group-heading { margin-bottom: 6px; padding-inline: 4px; flex-wrap: wrap; }
.credential-group-heading h3 { margin: 0; font-size: 0.8125rem; font-weight: 600; color: var(--md-sys-color-primary, var(--app-primary)); overflow-wrap: anywhere; }
.password-row { min-width: 0; display: grid; gap: 3px; }
.password-row-heading { padding: 4px 6px 4px 14px; min-height: 48px; background: var(--md-sys-color-surface-container, var(--app-surface)); border-radius: 6px; }
.password-row-heading > span { min-width: 0; overflow-wrap: anywhere; }
.password-row-heading small { display: block; color: var(--md-sys-color-on-surface-variant, var(--app-muted)); font-size: 0.75rem; }
.password-row-actions { display: inline-flex; align-items: center; }
.removed-group { padding: 14px 16px; border-radius: 20px; background: var(--md-sys-color-surface-container, var(--app-surface)); margin: 0; }
.credential-joined-fields { display: grid; gap: 3px; min-width: 0; }
.credential-joined-fields m3e-form-field { width: 100%; min-width: 0; --m3e-form-field-container-shape: 6px; }
.credential-joined-fields .credential-first { --m3e-form-field-container-shape: 22px 22px 6px 6px; }
.credential-joined-fields .credential-last { --m3e-form-field-container-shape: 6px 6px 22px 22px; }
</style>
