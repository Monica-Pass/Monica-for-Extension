<script setup lang="ts">
import { ref } from 'vue';
import { tr } from '../i18n';
import { vaultClient } from '../runtime/client';
import { runtimeInfo, type RuntimeInfo } from '../runtime/version';
import { diagnosticReport } from '../runtime/diagnostics';
import M3eIconBadge from './M3eIconBadge.vue';
const report=ref(diagnosticReport()), busy=ref(false), checked=ref(false), failed=ref(false);
async function inspect() {
  busy.value=true; failed.value=false;
  try {
    const results=await Promise.allSettled([chrome.runtime.sendMessage({type:'RUNTIME_INFO'}),vaultClient.mdbx2HostStatus(),vaultClient.windowsHelloStatus()]);
    const background=results[0].status==='fulfilled'&&results[0].value?.ok?results[0].value.data as RuntimeInfo:undefined;
    report.value=diagnosticReport(background,results[1].status==='fulfilled'?results[1].value:undefined,results[2].status==='fulfilled'?results[2].value:undefined);
    failed.value=results.some(row=>row.status==='rejected')||!background;checked.value=true;
  } finally {busy.value=false;}
}
function download() {
  const url=URL.createObjectURL(new Blob([JSON.stringify(report.value,null,2)],{type:'application/json'}));
  const link=document.createElement('a');link.href=url;link.download='monica-runtime-diagnostics.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
</script>
<template>
  <section class="settings-content diagnostics-card" aria-labelledby="runtime-diagnostics-title">
    <header class="diagnostics-head">
      <M3eIconBadge class="diagnostics-badge" tone="secondary" size="44px" icon-size="22px" :animate-on-hover="false" aria-hidden="true">
        <m3e-icon name="monitoring" aria-hidden="true" />
      </M3eIconBadge>
      <div class="diagnostics-head-copy">
        <h2 id="runtime-diagnostics-title">{{ tr('运行诊断') }}</h2>
        <p>{{ tr('按需检查当前页面、后台、浏览器数据库引擎和系统验证组件。不打开数据库，不读取密码项目。') }}</p>
      </div>
      <span class="diagnostics-version-pill">v{{ runtimeInfo.version }}</span>
    </header>

    <dl class="diagnostics-metrics">
      <div class="diagnostics-metric">
        <dt>{{ tr('扩展版本') }}</dt>
        <dd>{{ runtimeInfo.version }}</dd>
      </div>
      <div class="diagnostics-metric">
        <dt>{{ tr('构建标识') }}</dt>
        <dd class="diagnostics-build-id">{{ runtimeInfo.buildId }}</dd>
      </div>
      <div class="diagnostics-metric">
        <dt>{{ tr('读取范围') }}</dt>
        <dd>{{ tr('仅状态') }}</dd>
      </div>
    </dl>

    <div class="diagnostics-actions">
      <m3e-button variant="filled" :disabled="busy" @click="inspect">
        <m3e-icon slot="icon" name="query_stats" aria-hidden="true" />
        {{ busy?tr('正在检查…'):tr('检查运行状态') }}
      </m3e-button>
      <m3e-button variant="tonal" :disabled="!checked || busy" @click="download">
        <m3e-icon slot="icon" name="download" aria-hidden="true" />
        {{ tr('下载脱敏诊断') }}
      </m3e-button>
    </div>

    <div v-if="checked || failed" class="diagnostics-result" :class="{ 'is-error': failed || !report.background?.compatible }">
      <p v-if="checked" role="status" class="diagnostics-status-line">
        <m3e-icon :name="report.background?.compatible ? 'check_circle' : 'warning'" aria-hidden="true" />
        <span>{{ report.background?.compatible?tr('页面与后台构建一致。'):tr('后台未连接或构建不一致，请在扩展管理页重新加载 Monica，再重新打开页面。') }}</span>
      </p>
      <p v-if="checked" class="diagnostics-detail-line">{{ tr('数据库引擎') }}: {{ report.engine?.availability==='ready'?tr('可用'):tr('未就绪') }} · Windows Hello: {{ report.systemVerifier?.available?tr('可用'):tr('未就绪') }}</p>
      <p v-if="failed" role="alert" class="diagnostics-alert-line">{{ tr('部分组件未能完成检查。请先确认本机辅助程序安装状态，再重新检查；不要删除浏览器配置来排错。') }}</p>
    </div>

    <div class="diagnostics-notes">
      <p class="supporting">{{ tr('加载异常时，先保存独立加密备份；重新加载扩展后再打开 Monica。ZIP 解压加载的目录需要保留在固定位置。') }}</p>
      <p class="supporting">{{ tr('诊断仅包含版本和白名单状态，不含项目、密码、站点、路径、设备标识或服务端地址。') }}</p>
    </div>
  </section>
</template>
<style scoped>
.diagnostics-card { display: grid; gap: 16px; min-width: 0; }
.diagnostics-head {
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr) auto;
  align-items: center;
  gap: 14px;
  min-width: 0;
}
.diagnostics-head-copy { min-width: 0; display: grid; gap: 2px; }
.diagnostics-head-copy h2 { margin: 0; font-size: 1.125rem; font-weight: 600; letter-spacing: -0.015em; overflow-wrap: anywhere; }
.diagnostics-head-copy p { margin: 0; font-size: .875rem; line-height: 1.5; color: var(--md-sys-color-on-surface-variant, var(--app-muted)); overflow-wrap: anywhere; }
.diagnostics-version-pill {
  display: inline-flex;
  align-items: center;
  padding: 5px 12px;
  border-radius: 999px;
  background: var(--md-sys-color-secondary-container, var(--app-selected));
  color: var(--md-sys-color-on-secondary-container, var(--app-text));
  font-size: .8125rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.diagnostics-metrics {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 3px;
  margin: 0;
  min-width: 0;
}
.diagnostics-metric {
  display: grid;
  gap: 4px;
  padding: 12px 14px;
  min-width: 0;
  border-radius: 6px;
  background: var(--md-sys-color-surface-container-low, var(--app-bg));
}
.diagnostics-metric:first-child { border-start-start-radius: 18px; border-end-start-radius: 18px; }
.diagnostics-metric:last-child { border-start-end-radius: 18px; border-end-end-radius: 18px; }
.diagnostics-metric dt { font-size: .75rem; color: var(--md-sys-color-on-surface-variant, var(--app-muted)); }
.diagnostics-metric dd { margin: 0; font-size: .875rem; font-weight: 600; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.diagnostics-build-id { font-family: ui-monospace, 'Cascadia Mono', Consolas, monospace; font-size: .8125rem; }
.diagnostics-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.diagnostics-actions m3e-button { max-width: 100%; }
.diagnostics-result {
  display: grid;
  gap: 8px;
  padding: 14px 16px;
  border-radius: 18px;
  background: var(--md-sys-color-secondary-container, var(--app-selected));
  color: var(--md-sys-color-on-secondary-container, var(--app-text));
}
.diagnostics-result.is-error {
  background: var(--md-sys-color-error-container, #ffdad6);
  color: var(--md-sys-color-on-error-container, #410002);
}
.diagnostics-result p { margin: 0; font-size: .875rem; line-height: 1.5; }
.diagnostics-status-line { display: flex; align-items: flex-start; gap: 8px; font-weight: 600; }
.diagnostics-status-line m3e-icon { --m3e-icon-size: 20px; flex: 0 0 auto; margin-top: 1px; }
.diagnostics-detail-line { opacity: .9; }
.diagnostics-alert-line { font-weight: 500; }
.diagnostics-notes {
  display: grid;
  gap: 6px;
  padding: 14px 16px;
  border-radius: 18px;
  background: var(--md-sys-color-surface-container-low, var(--app-bg));
}
.diagnostics-notes p { margin: 0; font-size: .8125rem; line-height: 1.55; color: var(--md-sys-color-on-surface-variant, var(--app-muted)); }
@media (max-width: 640px) {
  .diagnostics-metrics { grid-template-columns: minmax(0, 1fr); }
  .diagnostics-metric:first-child { border-radius: 18px 18px 6px 6px; }
  .diagnostics-metric:last-child { border-radius: 6px 6px 18px 18px; }
}
@media (max-width: 520px) {
  .diagnostics-head { grid-template-columns: 44px minmax(0, 1fr); }
  .diagnostics-version-pill { grid-column: 1 / -1; justify-self: start; }
  .diagnostics-actions m3e-button { width: 100%; }
}
</style>
