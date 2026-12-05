<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { tr } from '../i18n';
import { vaultClient } from '../runtime/client';
import type { Mdbx2ConflictDecision, Mdbx2ConflictReview } from '../providers/mdbx2/native-contract';

const props = defineProps<{ providerId: string; conflictId: string; disabled: boolean }>();
const emit = defineEmits<{ busy: [value: '' | 'review' | 'resolve']; resolved: [label: string] }>();
const review = ref<Mdbx2ConflictReview>();
const revealed = ref<string[]>([]), incoming = ref<string[]>([]);
const pending = ref<Mdbx2ConflictDecision>();
const attempted = ref(false), busy = ref(false), error = ref('');
let epoch = 0;
const fields = computed(() => review.value?.fields.filter(f => f.localJson !== f.incomingJson) || []);
function clear() {
  epoch++; review.value = undefined; revealed.value = []; incoming.value = []; pending.value = undefined;
  attempted.value = false; busy.value = false; error.value = ''; emit('busy', '');
}
function visibility() { if (document.visibilityState !== 'visible') clear(); }
onMounted(() => document.addEventListener('visibilitychange', visibility));
onBeforeUnmount(() => { document.removeEventListener('visibilitychange', visibility); clear(); });
watch(() => [props.providerId, props.conflictId], clear);
function label(choice: Mdbx2ConflictDecision['choice']) {
  switch (choice) {
    case 'local-wins': return tr('保留本机版本');
    case 'incoming-wins': return tr('采用传入版本');
    case 'merge': return tr('合并所选字段');
    case 'keep-both': return tr('保留两份');
  }
}
function fieldLabel(id: string) {
  switch (id) {
    case 'title': return tr('标题');
    case 'type': return tr('类型');
    case 'collection': return tr('位置');
    case 'deleted': return tr('删除状态');
    case 'schema': return tr('数据版本');
    case 'payload:username': case 'payload:username_plain': return tr('用户名');
    case 'payload:password': case 'payload:password_plain': return tr('密码');
    case 'payload:notes': case 'payload:notes_plain': return tr('备注');
    case 'payload:content': case 'payload:content_plain': return tr('内容');
    case 'payload:url': case 'payload:website': return tr('网址');
    default: return id.startsWith('payload:') ? id.slice(8) : id;
  }
}
function value(json: string | null) {
  if (json === null) return tr('此版本没有该字段');
  if (json.startsWith('"')) { try { return String(JSON.parse(json)); } catch { /* Already validated by the native client. */ } }
  return json;
}
function toggle(list: string[], id: string) { return list.includes(id) ? list.filter(v => v !== id) : [...list, id]; }
async function load() {
  if (busy.value || props.disabled) return;
  clear(); const stamp = epoch; busy.value = true; emit('busy', 'review');
  try {
    const result = await vaultClient.reviewMdbx2Conflict(props.providerId, props.conflictId);
    if (stamp === epoch) review.value = result;
  } catch { if (stamp === epoch) error.value = tr('无法安全读取双方版本。请确认密码库仍已解锁；权限范围不同、旧版助手或不受支持的内容需要使用完整备份处理。'); }
  finally { if (stamp === epoch) { busy.value = false; emit('busy', ''); } }
}
function choose(choice: Mdbx2ConflictDecision['choice']) {
  if (!review.value || busy.value || props.disabled) return;
  pending.value = { operationId:crypto.randomUUID(), conflictId:props.conflictId, token:review.value.token, choice,
    incomingFields:choice === 'merge' ? [...incoming.value].sort() : [] };
  revealed.value = []; attempted.value = false; error.value = '';
}
async function save() {
  if (!pending.value || busy.value || props.disabled) return;
  const decision = { ...pending.value, incomingFields:[...pending.value.incomingFields] }, stamp = epoch;
  busy.value = true; attempted.value = true; error.value = ''; emit('busy', 'resolve');
  try {
    await vaultClient.resolveReviewedMdbx2Conflict(props.providerId, decision);
    if (stamp === epoch) { clear(); emit('resolved', label(decision.choice)); }
  } catch { if (stamp === epoch) error.value = tr('尚未确认这次选择。可重试同一选择；若版本已变化，请重新读取双方内容。'); }
  finally { if (stamp === epoch) { busy.value = false; emit('busy', ''); } }
}
</script>

<template>
  <div class="conflict-review" data-conflict-review>
    <p>{{ tr('经授权读取本机当前版本与传入版本。内容默认隐藏，锁定、关闭或切换页面后清除。') }}</p>
    <p v-if="error" role="alert" class="form-error">{{ error }}</p>
    <m3e-button v-if="!review" variant="tonal" type="button" :disabled="busy || disabled" @click="load">
      {{ busy ? tr('正在读取…') : tr('授权读取双方内容') }}
    </m3e-button>
    <template v-else-if="!pending">
      <p v-if="!fields.length">{{ tr('可比较的字段内容相同，仍需选择如何结束此冲突。') }}</p>
      <div v-for="field in fields" :key="field.id" class="comparison-field">
        <div class="field-heading"><strong>{{ fieldLabel(field.id) }}</strong>
          <m3e-button variant="text" type="button" :disabled="busy || disabled" :aria-pressed="revealed.includes(field.id)" @click="revealed = toggle(revealed, field.id)">
            {{ revealed.includes(field.id) ? tr('隐藏内容') : tr('显示这一项') }}
          </m3e-button>
        </div>
        <div class="versions">
          <div><strong>{{ tr('本机') }}</strong><pre>{{ revealed.includes(field.id) ? value(field.localJson) : '••••••' }}</pre></div>
          <div><strong>{{ tr('传入') }}</strong><pre>{{ revealed.includes(field.id) ? value(field.incomingJson) : '••••••' }}</pre></div>
        </div>
        <m3e-button v-if="field.mergeable" variant="tonal" type="button" :disabled="busy || disabled" :aria-pressed="incoming.includes(field.id)" @click="incoming = toggle(incoming, field.id)">
          {{ incoming.includes(field.id) ? tr('合并时采用传入值') : tr('合并时保留本机值') }}
        </m3e-button>
      </div>
      <p v-if="!review.canMerge || !review.canKeepBoth">{{ tr('附件、关系、Passkey、删除状态及未知结构可能需要整对象处理，不支持拆分合并或直接复制。') }}</p>
      <div class="actions">
        <m3e-button variant="tonal" type="button" :disabled="busy || disabled" @click="choose('local-wins')">{{ tr('保留本机版本') }}</m3e-button>
        <m3e-button variant="tonal" type="button" :disabled="busy || disabled" @click="choose('incoming-wins')">{{ tr('采用传入版本') }}</m3e-button>
        <m3e-button v-if="review.canMerge" variant="filled" type="button" :disabled="busy || disabled || !incoming.length" @click="choose('merge')">{{ tr('合并所选字段') }}</m3e-button>
        <m3e-button v-if="review.canKeepBoth" variant="tonal" type="button" :disabled="busy || disabled" @click="choose('keep-both')">{{ tr('保留两份') }}</m3e-button>
        <m3e-button variant="text" type="button" :disabled="busy || disabled" @click="clear">{{ tr('关闭比较') }}</m3e-button>
      </div>
    </template>
    <div v-else role="group" :aria-label="tr('确认冲突选择')">
      <strong>{{ tr('确认{0}？', { 0:label(pending.choice) }) }}</strong>
      <p v-if="pending.choice === 'merge'">{{ tr('仅所选字段采用传入值，其他字段保留本机值：{0}', { 0:pending.incomingFields.map(fieldLabel).join('、') }) }}</p>
      <p v-else-if="pending.choice === 'keep-both'">{{ tr('保留本机项目，并为传入内容创建独立身份的新项目。此操作会作为新的同步变更发布。') }}</p>
      <p v-else>{{ tr('所选版本会成为新的同步变更。保存时重新核对双方版本，变化时停止。') }}</p>
      <div class="actions">
        <m3e-button variant="text" type="button" :disabled="busy || disabled" @click="attempted ? load() : (pending = undefined)">{{ attempted ? tr('重新读取双方内容') : tr('返回比较') }}</m3e-button>
        <m3e-button variant="filled" type="button" :disabled="busy || disabled" @click="save">{{ busy ? tr('正在保存…') : attempted ? tr('重试同一选择') : tr('确认保存') }}</m3e-button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.conflict-review { display:grid; gap:12px; min-width:0; }
p { margin:0; font-size:0.84375rem; line-height:1.5; color:var(--md-sys-color-on-surface-variant, var(--app-muted)); overflow-wrap:anywhere; }
.comparison-field { padding:14px; border-radius:18px; background:var(--md-sys-color-surface-container-low, var(--md-sys-color-surface-container)); display:grid; gap:10px; min-width:0; }
.field-heading, .actions { display:flex; align-items:center; flex-wrap:wrap; gap:8px; }
.field-heading { justify-content:space-between; overflow-wrap:anywhere; }
.versions { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px; }
.versions > div { padding:10px 12px; border-radius:12px; background:var(--md-sys-color-surface-container-lowest, var(--app-surface)); min-width:0; }
.versions > div > strong { display:block; font-size:0.75rem; color:var(--md-sys-color-on-surface-variant, var(--app-muted)); margin-bottom:4px; }
pre { margin:0; white-space:pre-wrap; overflow-wrap:anywhere; max-height:180px; overflow:auto; font:inherit; font-size:0.84375rem; user-select:text; }
m3e-button { max-width:100%; }
@media(max-width:420px) { .versions { grid-template-columns:1fr; } }
</style>
