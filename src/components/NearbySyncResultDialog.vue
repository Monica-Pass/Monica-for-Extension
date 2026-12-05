<script setup lang="ts">
import { tr } from '../i18n';
import type { NearbySyncResult } from '../nearby/local-coordinator';
import type { NearbySyncMode } from '../nearby/preferences';
import M3eIconBadge from './M3eIconBadge.vue';
defineProps<{ result: NearbySyncResult; peerName?: string; mode?: NearbySyncMode; incrementalOnly?: boolean }>();
const emit=defineEmits<{close:[]}>();
const labels:Record<string,string>={login:'登录项','ssh-key':'SSH 密钥',totp:'动态验证码',note:'安全笔记',card:'银行卡',identity:'身份','billing-address':'地址','payment-account':'支付账户',passkey:'Passkey','api-token':'API 密钥','steam-mafile':'Steam',folder:'文件夹','vault-metadata':'密码库信息','document-ref':'附件',unknown:'其他项目'};
</script>

<template>
  <m3e-dialog v-material-dialog open class="material-dialog nearby-result-dialog" :close-label="tr('关闭')" @closed.self="emit('close')">
    <div slot="header" class="nearby-result-header">
      <M3eIconBadge class="nearby-result-badge" tone="primary" size="38px" icon-size="20px" :animate-on-hover="false" aria-hidden="true">
        <m3e-icon name="check_circle" />
      </M3eIconBadge>
      <h2>{{ tr('同步结果') }}</h2>
    </div>
    <div class="nearby-result" data-nearby-result>
      <div class="nearby-result-hero">
        <p class="nearby-result-headline"><strong>{{ tr('同步完成') }}</strong><span v-if="peerName"> · {{ peerName }}</span></p>
        <p>{{ tr('双方已确认保存。') }} {{ tr(result.sent ? '发送已由对方确认。' : '本次未发送内容。') }}</p>
      </div>
      <div v-if="mode === 'receive_only' || mode === 'send_only' || result.includedDeletions || incrementalOnly" class="nearby-result-notes">
        <p v-if="mode === 'receive_only'">{{ tr('当前为「仅接收」：本机的修改和删除不会发送。要同步这些更改，请改用「双向同步」或「仅发送」，并让另一端允许接收。') }}</p>
        <p v-else-if="mode === 'send_only'">{{ tr('当前为「仅发送」：本机内容会发送，但不会接收另一端的更改。') }}</p>
        <p v-if="result.includedDeletions">{{ tr('本次按你的选择包含 {0} 条历史删除记录。', { 0: result.includedDeletions }) }}</p>
        <p v-else-if="incrementalOnly && mode !== 'receive_only'">{{ tr('「只同步新增和修改」已开启：本机进行的删除和清空回收站没有发送到另一端。') }}</p>
      </div>
      <p class="nearby-result-summary">{{ tr('本机处理 {0} 项：保存 {1} 项，删除 {2} 项。',{0:result.processed,1:result.processed-result.deleted,2:result.deleted}) }}</p>
      <p v-if="!result.processed" class="nearby-result-empty">{{ tr('本机没有需要写入的更新。') }}</p>
      <ul v-else>
        <li v-for="(item,index) in result.items" :key="index">
          <strong>{{ item.title || tr(item.deleted ? '已删除项目' : '未命名项目') }}</strong>
          <small>{{ tr(labels[item.type]) }} · {{ tr(item.deleted ? '删除' : '保存') }}</small>
        </li>
      </ul>
      <p v-if="result.processed>result.items.length" class="nearby-result-footnote">{{ tr('仅展示前 {0} 项。',{0:result.items.length}) }}</p>
    </div>
    <m3e-button slot="actions" variant="filled" @click="emit('close')">{{ tr('知道了') }}</m3e-button>
  </m3e-dialog>
</template>

<style scoped>
.nearby-result-dialog {
  --m3e-dialog-max-width: min(500px, calc(100vw - 24px));
  --m3e-dialog-container-color: var(--md-sys-color-surface-container-low, var(--app-surface));
}
.nearby-result-header { display: flex; align-items: center; gap: 12px; min-width: 0; }
.nearby-result-header h2 { margin: 0; font-size: clamp(1.05rem, 0.95rem + 0.35vw, 1.2rem); font-weight: 600; line-height: 1.3; letter-spacing: -0.015em; overflow-wrap: anywhere; }
.nearby-result { display: grid; gap: 10px; min-width: 0; }
.nearby-result p { margin: 0; line-height: 1.45; overflow-wrap: anywhere; }
.nearby-result-hero {
  display: grid;
  gap: 3px;
  padding: 12px 14px;
  border-radius: 16px;
  background: var(--md-sys-color-secondary-container);
  color: var(--md-sys-color-on-secondary-container);
  font-size: .84rem;
}
.nearby-result-headline { font-size: .92rem; }
.nearby-result-notes {
  display: grid;
  gap: 4px;
  padding: 10px 12px;
  border-radius: 14px;
  background: var(--md-sys-color-surface-container-lowest, var(--app-surface));
  color: var(--md-sys-color-on-surface-variant, var(--app-muted));
  font-size: .8rem;
}
.nearby-result-summary { font-size: .84rem; font-weight: 600; color: var(--md-sys-color-on-surface); font-variant-numeric: tabular-nums; }
.nearby-result-empty, .nearby-result-footnote { font-size: .8rem; color: var(--md-sys-color-on-surface-variant, var(--app-muted)); }
.nearby-result ul { display: grid; gap: 3px; list-style: none; padding: 0; margin: 0; max-height: 40dvh; overflow: auto; }
.nearby-result li {
  display: grid;
  gap: 2px;
  padding: 9px 14px;
  background: var(--md-sys-color-surface-container-lowest, var(--app-surface));
  border-radius: 6px;
  overflow-wrap: anywhere;
}
.nearby-result li:first-child { border-start-start-radius: 18px; border-start-end-radius: 18px; }
.nearby-result li:last-child { border-end-start-radius: 18px; border-end-end-radius: 18px; }
.nearby-result li:only-child { border-radius: 18px; }
.nearby-result li strong { font-size: .88rem; font-weight: 600; }
.nearby-result small { display: block; font-size: .78rem; color: var(--md-sys-color-on-surface-variant); }
@media (max-width: 380px) {
  .nearby-result-badge { display: none; }
}
</style>
