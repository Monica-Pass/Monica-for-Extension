import type { ProviderConflictSummary } from '../core/model';
import type { vaultClient } from '../runtime/client';
import { tr } from '../i18n';

export type ProviderQueueStatus = Awaited<ReturnType<typeof vaultClient.providerQueueStatus>>[number];
export type SourceState = { label: string; tone: 'healthy' | 'local-only' | 'attention' };

export function conflictTitle(conflict: ProviderConflictSummary) {
  return conflict.local?.title || conflict.remote?.title || tr('密码源级冲突');
}

export function queueState(queue?: ProviderQueueStatus): SourceState | undefined {
  if (queue?.failed) return { label: tr('需要处理'), tone: 'attention' };
  if (queue?.recovering) return { label: tr('正在恢复'), tone: 'attention' };
  if (queue?.pending) return { label: tr('待同步'), tone: 'attention' };
}
