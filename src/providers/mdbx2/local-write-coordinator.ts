import { md5, sha256 } from 'hash-wasm';
import type { NativeRecoverySource, ProviderAccount, ProviderConflict, VaultItem, VaultState } from '../../core/model';
import { preserveLocalPasskeyUsage } from '../../passkey/ownership-policy';
import { preserveLocalPasswordHistory } from '../../core/password-history';
import { decodeMdbx2Object, encodeMdbx2Object } from './mdbx2-item-codec';
import { mdbx2ItemFingerprint, type Mdbx2RuntimeClient } from './mdbx2-provider';
import { assertLocalWriteReceipt, readMdbx2LocalWrites, localWriteItemIds, localWriteFields, sameLocalWriteValue, type Mdbx2LocalWrite, type Mdbx2LocalWriteAck } from './local-write-journal';
import { MDBX2_MAX_OBJECT_BATCH_INTENT_BYTES, Mdbx2NativeHostError } from './native-contract';
import type { Mdbx2NativeClient } from './native-client';

export class Mdbx2LocalWritePendingError extends Error {
  constructor(message = 'MDBX 本地写入结果尚待确认，原草稿已加密保留。请解锁数据库后重试恢复。') { super(message); }
}

export class Mdbx2LocalWriteConflictError extends Error {
  constructor(readonly items: VaultItem[], readonly conflicts: ProviderConflict[]) {
    super('MDBX 保存发生修订冲突，原草稿和已完成的原生操作已保留。请在密码源中处理冲突。');
  }
}

/** No cloud transport or full-vault reveal in the ordinary commit path. The
 * service owns encrypted preparation/projection CAS; the engine owns native CAS. */
export class Mdbx2LocalWriteCoordinator {
  constructor(private readonly runtime: Pick<Mdbx2RuntimeClient, 'vaultStatus' | 'mutateObjects'> &
    Pick<Mdbx2NativeClient, 'revealObject' | 'localWriteCapabilities' | 'readWriteRevision' | 'commitLocalObjects' | 'acknowledgeLocalWrite'> &
    Partial<Pick<Mdbx2NativeClient, 'inspectLocalObjects'>>) {}

  async acknowledge(ack: Mdbx2LocalWriteAck): Promise<void> {
    const status = await this.runtime.vaultStatus(ack.handle);
    if (!status.open || status.vaultId !== ack.vaultId) throw new Mdbx2LocalWritePendingError();
    await this.runtime.acknowledgeLocalWrite(ack.handle, ack.epoch, ack.scope, ack.operationId);
  }

  async inspect(journal: Mdbx2LocalWrite, active: () => Promise<void>): Promise<NativeRecoverySource[]> {
    readMdbx2LocalWrites([journal]);
    const results: NativeRecoverySource[] = [];
    for (const group of journal.groups) {
      await active();
      let outcome: NativeRecoverySource['outcome'] = 'unavailable';
      try {
        const handle = String(group.account.config.vaultHandle), status = await this.runtime.vaultStatus(handle);
        await active();
        if (status.open && status.available && status.vaultHandle === handle && status.vaultId === group.vaultId && group.local && this.runtime.inspectLocalObjects) {
          const result = await this.runtime.inspectLocalObjects(handle, group.scope, group.entries.map(entry => entry.mutation), group.local.epoch, group.local.revision);
          if (result.outcome === 'committed' || result.outcome === 'unchanged') assertLocalWriteReceipt(group, result.result);
          outcome = result.outcome;
        }
      } catch { /* An unavailable source is not evidence of non-execution. */ }
      await active();
      results.push({ providerId: group.account.id, name: group.account.name, outcome });
    }
    return results;
  }

  async observe(journal: Mdbx2LocalWrite, active: () => Promise<void>): Promise<NonNullable<Mdbx2LocalWrite['observations']>> {
    const facts: NonNullable<Mdbx2LocalWrite['observations']> = [];
    for (const group of journal.groups) {
      const handle = String(group.account.config.vaultHandle);
      const status = await this.runtime.vaultStatus(handle); await active();
      if (!status.open || status.vaultId !== group.vaultId) throw new Mdbx2LocalWritePendingError();
      for (const entry of group.entries) {
        const id = entry.remoteId || group.receipt?.items.find(row => row.logicalObjectId === entry.mutation.logicalObjectId)?.objectId
          || await nativeObjectId(group.vaultId, entry.mutation.logicalObjectId);
        let record;
        try { record = await this.runtime.revealObject(handle, id, 30_000, true); }
        catch (error) { if (!(error instanceof Mdbx2NativeHostError) || error.code !== 'object-not-found') throw error; }
        await active();
        const current = record && decodeMdbx2Object(record, { headCommitId: record.headCommitId!, updatedAt: journal.createdAt }, group.account.id).item;
        if (record && !current) throw new Mdbx2LocalWritePendingError();
        facts.push({ providerId: group.account.id, itemId: entry.itemId, ...(current ? { current: { ...current, id: entry.itemId } } : {}) });
      }
    }
    return facts;
  }

  async prepare(before: VaultState, after: VaultState, active: () => Promise<void>): Promise<Mdbx2LocalWrite | undefined> {
    const original = new Map(before.items.map(item => [item.id, item]));
    const accounts = new Map(after.providers.filter(account => account.kind === 'mdbx2').map(account => [account.id, structuredClone(account)]));
    const nativeIds = new Set(after.mutationQueue.filter(row => accounts.has(row.providerId)).map(row => row.itemId));
    const changed = after.items.filter(item => !sameLocalWriteValue(original.get(item.id), item));
    if (!changed.some(item => nativeIds.has(item.id))) return;
    const history = readMdbx2LocalWrites(before.mdbx2LocalWrites);
    if (history.length >= 32) throw new Error('MDBX 恢复记录已满。请先恢复待处理操作，或在密码源中查看并删除不再需要的已审阅草稿。');
    const unfinished = history.filter(row => !row.phase);
    if (history.some(row => row.phase === 'needs-review' && changed.some(item => localWriteItemIds(row).has(item.id))))
      throw new Error('此完整项目需要重新审阅，原草稿及已保存部分已保留。');
    const affectedProviders = new Set(after.mutationQueue.filter(row => changed.some(item => item.id === row.itemId) && accounts.has(row.providerId)).map(row => row.providerId));
    if (unfinished.some(row => row.groups.some(group => affectedProviders.has(group.account.id)))) throw new Mdbx2LocalWritePendingError();
    const ids = new Set(changed.map(item => item.id));
    // Recovery of a legacy queue must happen before preparing a different intent.
    if (before.mutationQueue.some(row => accounts.has(row.providerId) && ids.has(row.itemId)))
      throw new Error('MDBX 仍有旧版待写修改，请先同步并确认原操作后再保存新草稿。');
    if (after.providerConflicts.some(row => ids.has(row.itemId))) throw new Error('请先解决项目的同步冲突，原草稿已保留。');
    const journal: Mdbx2LocalWrite = structuredClone({ version: 1, id: crypto.randomUUID(), createdAt: after.updatedAt,
      items: changed.map(item => ({ before: original.get(item.id), after: item })),
      queueBefore: before.mutationQueue.filter(row => ids.has(row.itemId)), queueAfter: after.mutationQueue.filter(row => ids.has(row.itemId)), groups: [], fields: localWriteFields(before, after),
      supersedes: history.filter(row => row.phase === 'reviewed' && [...localWriteItemIds(row)].some(id => ids.has(id))).map(row => row.id) });
    const unchanged = new Set<string>();
    for (const account of [...accounts.values()].sort((a, b) => a.id.localeCompare(b.id))) {
      const selected = journal.items.map(entry => entry.after).filter(item => journal.queueAfter.some(row => row.itemId === item.id && row.providerId === account.id));
      if (!selected.length) continue;
      if (!account.enabled) throw new Error('MDBX 密码源已停用，原始数据保持不变。');
      const handle = String(account.config.vaultHandle || '');
      const status = await this.runtime.vaultStatus(handle); await active();
      if (!status.open || !status.available || !status.vaultId || status.vaultHandle !== handle
        || typeof account.config.nativeVaultId === 'string' && account.config.nativeVaultId !== status.vaultId)
        throw new Error('MDBX 数据库身份不可确认或尚未解锁。');
      const capability = await this.runtime.localWriteCapabilities(handle); await active();
      if (capability.vaultId !== status.vaultId) throw new Mdbx2LocalWritePendingError();
      // Freeze BEFORE every native read used to construct the plan. Never
      // refresh this guard to accommodate a writer that raced these reads.
      const revision = await this.runtime.readWriteRevision(handle); await active();
      if (revision.vaultId !== status.vaultId) throw new Mdbx2LocalWritePendingError();
      const local = { method: 'object.localBatch' as const, version: 1 as const, epoch: capability.localEpoch, revision };
      const entries: Mdbx2LocalWrite['groups'][number]['entries'] = [];
      for (const item of selected) {
        const reference = item.providerRefs.find(ref => ref.providerId === account.id)!;
        let encoded;
        if (reference.remoteId) {
          if (!reference.revision) throw new Error('MDBX 项目缺少原始版本，请重新读取。');
          const record = await this.runtime.revealObject(handle, reference.remoteId); await active();
          if (record.objectId !== reference.remoteId || record.deleted || record.headCommitId !== reference.revision)
            throw new Error('MDBX 项目已被其他窗口或设备修改，请重新读取，原草稿保留。');
          const source = decodeMdbx2Object(record, { headCommitId: reference.revision, updatedAt: item.updatedAt }, account.id);
          if (!source.item || source.item.kind === 'opaque') throw new Error('此原生类型或版本仅可安全查看。');
          if (item.deletedAt) {
            entries.push({ itemId: item.id, remoteId: reference.remoteId,
              mutation: { kind: 'delete', logicalObjectId: `native:${reference.remoteId}`, expectedHeadCommitId: reference.revision } });
            continue;
          }
          encoded = encodeMdbx2Object(item, source.payload, source.item);
          if (encoded) {
            encoded.logicalObjectId = item.kind === 'api-token' ? `api-token:${reference.remoteId}` : `native:${reference.remoteId}`;
            encoded.expectedHeadCommitId = reference.revision;
            // The current native batch API deliberately emits UpdateEntry even
            // for an equal payload. Do not submit a business write for a read
            // or a save whose encoded content is already present.
            if (encoded.title === record.title && encoded.objectTypeId === record.objectTypeId
              && encoded.payloadJson === record.payloadJson && (encoded.collectionId || record.collectionId) === record.collectionId
              && encoded.apiTokenMetadataJson === record.apiTokenMetadataJson && encoded.apiTokenFavorite === record.apiTokenFavorite) {
              unchanged.add(`${account.id}\0${item.id}`);
              continue;
            }
          }
        } else {
          if (item.deletedAt) throw new Error('未写入数据库的项目不能执行原生删除。');
          encoded = encodeMdbx2Object(item);
        }
        if (!encoded) throw new Error('此项目无法无损写入 MDBX，原始数据保持不变。');
        entries.push({ itemId: item.id, remoteId: reference.remoteId, mutation: { kind: 'upsert', ...encoded } });
      }
      if (entries.length > 50 || new TextEncoder().encode(JSON.stringify(entries.map(row => row.mutation))).length > MDBX2_MAX_OBJECT_BATCH_INTENT_BYTES)
        throw new Error('单次 MDBX 原生保存超过有界事务限制，请分批处理。');
      if (!entries.length) {
        const checked = await this.runtime.readWriteRevision(handle); await active();
        if (checked.vaultId !== revision.vaultId || checked.revisionSha256 !== revision.revisionSha256)
          throw new Error('MDBX 项目已被其他窗口或设备修改，请重新读取，原草稿保留。');
        continue;
      }
      const scope = await sha256(JSON.stringify({ version: 1, id: journal.id, providerId: account.id,
        backend: account.config.runtimeBackend || 'native', handle, vaultId: status.vaultId, local, entries })); await active();
      journal.groups.push({ account, vaultId: status.vaultId, scope, entries, local });
    }
    journal.queueAfter = journal.queueAfter.filter(row => !unchanged.has(`${row.providerId}\0${row.itemId}`));
    if (!journal.groups.length) {
      after.mutationQueue = after.mutationQueue.filter(row => !unchanged.has(`${row.providerId}\0${row.itemId}`));
      return;
    }
    return structuredClone(readMdbx2LocalWrites([journal])[0]);
  }

  async commit(journal: Mdbx2LocalWrite, active: () => Promise<void>, persist: (journal: Mdbx2LocalWrite) => Promise<void>): Promise<VaultItem[]> {
    journal = structuredClone(readMdbx2LocalWrites([journal])[0]);
    if (journal.phase) throw new Error('此操作已结束执行，须重新审阅完整项目。');
    const items = new Map(journal.items.map(entry => [entry.after.id, entry.after]));
    const conflicts: ProviderConflict[] = [];
    const stopped = () => new Mdbx2LocalWritePendingError(journal.stopRequested
      ? '停止决定已保存，部分来源的原操作结果尚待确认。已提交部分不会撤销，原草稿和未知结果继续保留。请解锁相关来源后重试停止。'
      : 'MDBX 原保存项目曾确认缺失，其他来源的旧操作尚待确认。已保留整笔草稿并停止执行剩余操作。请保留原数据库并导出扩展加密备份，交由维护者核对；不要清库或重复提交。');
    const unknown = (group: Mdbx2LocalWrite['groups'][number]) => !group.receipt && !group.rejected && !group.expired;
    if (journal.stopRequested || journal.terminalMissing?.length && journal.groups.some(unknown)) {
      for (const group of journal.groups) {
        if (!unknown(group)) continue;
        if (!group.local || !this.runtime.inspectLocalObjects) continue;
        await active();
        const handle = String(group.account.config.vaultHandle);
        let terminal;
        try {
          const status = await this.runtime.vaultStatus(handle); await active();
          if (!status.open || !status.available || status.vaultHandle !== handle || status.vaultId !== group.vaultId) continue;
          terminal = await this.runtime.inspectLocalObjects(handle, group.scope, group.entries.map(entry => entry.mutation),
            group.local.epoch, group.local.revision, journal.stopRequested === true);
        } catch {
          // Preserve this unknown group while still fencing other available
          // sources. Never swallow a revoked session or a journal save failure.
          await active(); continue;
        }
        await active();
        if (terminal.outcome === 'committed' || terminal.outcome === 'unchanged') {
          assertLocalWriteReceipt(group, terminal.result); group.receipt = terminal.result;
        } else if (terminal.outcome === 'rejected') group.rejected = { operationId: terminal.operationId };
        else if (terminal.outcome === 'retired') group.expired = true;
        else continue; // unrecorded/prepared never means the old mutation failed.
        await persist(journal);
      }
      if (journal.groups.some(unknown)) throw stopped();
    }
    const retainMissing = async (providerId: string, itemId: string) => {
      if (journal.terminalMissing?.some(fact => fact.providerId === providerId && fact.itemId === itemId)) return;
      if (journal.version !== 3) journal.version = 2;
      journal.terminalMissing = [...journal.terminalMissing || [], { providerId, itemId }];
      await active(); await persist(journal);
    };
    // Confirm previously saved terminal facts before any group that might write
    // for the first time, including imported journals with another group order.
    const groups = [...journal.groups].sort((a, b) => Number(Boolean(b.receipt || b.rejected || b.expired)) - Number(Boolean(a.receipt || a.rejected || a.expired)));
    for (const group of groups) {
      await active();
      const handle = String(group.account.config.vaultHandle);
      const status = await this.runtime.vaultStatus(handle); await active();
      if (!status.open || !status.available || status.vaultId !== group.vaultId || status.vaultHandle !== handle)
        throw new Mdbx2LocalWritePendingError();
      // After observing a later purge, only confirm groups with a known
      // terminal fact. Exact replay of an unknown scope could execute its
      // original deletion for the first time; it is not a read-only query.
      if (journal.terminalMissing?.length && unknown(group)) throw stopped();
      if (!journal.stopRequested && !journal.terminalMissing?.length && !group.rejected && !group.expired && (group.local || !group.receipt)) {
        // Exact replay recovers both committed and uncommitted native intents;
        // the engine rejects reusing the scope with different request bytes.
        let terminal;
        try { terminal = group.local ? await this.runtime.commitLocalObjects(handle, group.scope,
          group.entries.map(entry => entry.mutation), group.local.epoch, group.local.revision) : undefined; }
        catch (error) {
          if (!group.local || !(error instanceof Mdbx2NativeHostError) || error.code !== 'local-write-epoch-retired') throw error;
          // Retirement fences this old request; it proves neither committed nor
          // unapplied. Preserve its full draft and ask for an explicit decision.
          group.expired = true; group.receipt = undefined;
          await active(); await persist(journal);
        }
        if (terminal?.outcome === 'rejected') {
          group.rejected = { operationId: terminal.operationId };
          await active(); await persist(journal);
        } else if (!group.expired) {
        const result = group.local ? terminal!.result! : await this.runtime.mutateObjects(handle, group.scope, group.entries.map(entry => entry.mutation));
        assertLocalWriteReceipt(group, result);
        group.receipt = result;
        await active(); await persist(journal);
        }
      }
      if (group.rejected || group.expired) {
        for (const entry of group.entries) {
          const draft = journal.items.find(row => row.after.id === entry.itemId)!.after;
          let remote: VaultItem | undefined;
          if (entry.remoteId || group.expired) {
            let record;
            try { record = await this.runtime.revealObject(handle, entry.remoteId || await nativeObjectId(group.vaultId, entry.mutation.logicalObjectId), 30_000, true); }
            catch (error) {
              if (!(error instanceof Mdbx2NativeHostError) || error.code !== 'object-not-found') throw error;
              await retainMissing(group.account.id, entry.itemId);
            }
            await active();
            if (record) {
            const decoded = decodeMdbx2Object(record, { headCommitId: record.headCommitId!, updatedAt: draft.updatedAt }, group.account.id);
            if (!decoded.item) throw new Mdbx2LocalWritePendingError();
            remote = { ...decoded.item, id: draft.id, createdAt: draft.createdAt } as VaultItem;
            const prior = items.get(draft.id)!;
            items.set(draft.id, { ...remote, providerRefs: [...prior.providerRefs.filter(ref => ref.providerId !== group.account.id), ...remote.providerRefs] });
            }
          }
          conflicts.push({ id: `${journal.id}:${group.account.id}:${entry.itemId}`, providerId: group.account.id, itemId: entry.itemId,
            detectedAt: journal.createdAt, reason: group.expired ? '原保存请求已过期，不能确定旧操作结果。请核对当前数据库和保留的草稿后选择。' : 'MDBX 原生保存冲突；已提交的其他来源保持不变。', requiresExplicitResolution: true,
            local: { ...draft, providerRefs: draft.providerRefs.filter(ref => ref.providerId === group.account.id) }, remote });
        }
        continue;
      }
      const result = group.receipt!;
      assertLocalWriteReceipt(group, result);
      for (let i = 0; i < group.entries.length; i++) {
        const entry = group.entries[i], item = items.get(entry.itemId)!, written = result.items[i];
        if (group.local) {
          // The commit fact is distinct from current content. Another writer
          // may have edited, trashed, purged or changed type since our commit.
          let record;
          try { record = await this.runtime.revealObject(handle, written.objectId, 30_000, true); }
          catch (error) {
            if (!(error instanceof Mdbx2NativeHostError) || error.code !== 'object-not-found') throw error;
            await active();
            await retainMissing(group.account.id, entry.itemId);
            const draft = journal.items.find(row => row.after.id === entry.itemId)!.after;
            conflicts.push({ id: `${journal.id}:${group.account.id}:${entry.itemId}`, providerId: group.account.id, itemId: entry.itemId,
              detectedAt: journal.createdAt, reason: 'MDBX 原生保存冲突；已提交的其他来源保持不变。', requiresExplicitResolution: true,
              local: { ...draft, providerRefs: draft.providerRefs.filter(ref => ref.providerId === group.account.id) } });
            continue;
          }
          await active();
          if (!record || record.objectId !== written.objectId || !record.headCommitId) throw new Mdbx2LocalWritePendingError();
          const decoded = decodeMdbx2Object(record, { headCommitId: record.headCommitId, updatedAt: item.updatedAt }, group.account.id);
          if (!decoded.item) throw new Mdbx2LocalWritePendingError();
          let updated = { ...decoded.item, id: item.id, createdAt: item.createdAt,
            providerRefs: [...item.providerRefs.filter(ref => ref.providerId !== group.account.id), ...decoded.item.providerRefs] } as VaultItem;
          if (updated.kind === 'login' && item.kind === 'login') updated = preserveLocalPasswordHistory(item, updated);
          if (updated.kind === 'passkey' && item.kind === 'passkey') updated = preserveLocalPasskeyUsage(item, updated);
          updated.providerRefs = updated.providerRefs.map(ref => ref.providerId === group.account.id ? { ...ref, etag: mdbx2ItemFingerprint(updated) } : ref);
          items.set(item.id, updated);
          continue;
        }
        if (entry.mutation.kind === 'delete') {
          items.set(item.id, { ...item, providerRefs: item.providerRefs.map(ref => ref.providerId === group.account.id ? { ...ref, revision: written.changed ? result.commitId : entry.mutation.expectedHeadCommitId || result.commitId } : ref) });
        } else {
          const revision = written.changed ? result.commitId : entry.mutation.expectedHeadCommitId || result.commitId;
          const decoded = decodeMdbx2Object({ objectId: written.objectId, collectionId: written.collectionId!,
            objectTypeId: entry.mutation.objectTypeId, title: entry.mutation.title, payloadJson: entry.mutation.payloadJson,
            payloadSchemaVersion: entry.mutation.payloadSchemaVersion || 1, deleted: false, headCommitId: revision,
            apiTokenMetadataJson: entry.mutation.apiTokenMetadataJson, apiTokenFavorite: entry.mutation.apiTokenFavorite },
          { headCommitId: revision!, updatedAt: item.updatedAt }, group.account.id);
          if (!decoded.item || decoded.item.kind === 'opaque') throw new Mdbx2LocalWritePendingError();
          let updated = { ...decoded.item, id: item.id, createdAt: item.createdAt, updatedAt: item.updatedAt,
            favorite: item.favorite, providerRefs: item.providerRefs } as VaultItem;
          if (item.kind === 'login' && updated.kind === 'login') updated = preserveLocalPasswordHistory(item, updated);
          if (item.kind === 'passkey' && updated.kind === 'passkey') updated = preserveLocalPasskeyUsage(item, updated);
          const reference = { providerId: group.account.id, remoteId: written.objectId, remoteFolderId: written.collectionId,
            revision, etag: mdbx2ItemFingerprint(updated) };
          items.set(item.id, { ...updated, providerRefs: [...updated.providerRefs.filter(ref => ref.providerId !== group.account.id), reference] });
        }
      }
    }
    await active();
    if (conflicts.length || journal.terminalMissing?.length || journal.stopRequested) throw new Mdbx2LocalWriteConflictError([...items.values()], conflicts);
    return [...items.values()];
  }

  async read(account: ProviderAccount, item: VaultItem): Promise<VaultItem> {
    const ref = item.providerRefs.find(ref => ref.providerId === account.id);
    if (!ref?.remoteId) throw new Mdbx2LocalWritePendingError();
    const handle = String(account.config.vaultHandle), status = await this.runtime.vaultStatus(handle);
    if (!status.open || !status.available || status.vaultHandle !== handle || !status.vaultId
      || account.config.nativeVaultId && account.config.nativeVaultId !== status.vaultId) throw new Mdbx2LocalWritePendingError();
    const record = await this.runtime.revealObject(handle, ref.remoteId);
    if (record.objectId !== ref.remoteId || record.deleted || !record.headCommitId) throw new Error('MDBX 原生项目已变化或删除。');
    const decoded = decodeMdbx2Object(record, { headCommitId: record.headCommitId, updatedAt: item.updatedAt }, account.id);
    if (!decoded.item) throw new Error('MDBX 原生项目无法完整读取。');
    let current = { ...decoded.item, id: item.id, createdAt: item.createdAt,
      updatedAt: record.headCommitId === ref.revision ? item.updatedAt : new Date(Math.max(Date.now(), Date.parse(item.updatedAt) + 1)).toISOString(),
      favorite: item.kind === 'api-token' ? decoded.item.favorite : item.favorite,
      providerRefs: [...item.providerRefs.filter(row => row.providerId !== account.id), ...decoded.item.providerRefs] } as VaultItem;
    if (item.kind === 'login' && current.kind === 'login') current = preserveLocalPasswordHistory(item, current);
    if (item.kind === 'passkey' && current.kind === 'passkey') current = preserveLocalPasskeyUsage(item, current);
    current.providerRefs = current.providerRefs.map(row => row.providerId === account.id ? { ...row, etag: mdbx2ItemFingerprint(current) } : row);
    return current;
  }
}

async function nativeObjectId(vaultId: string, logicalId: string): Promise<string> {
  if (/^(native:|api-token:)?[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(logicalId)) return logicalId.replace(/^(native:|api-token:)/, '');
  const hex = (await md5(`monica-entry:${vaultId}:${logicalId}`)).split(''); hex[12] = '3'; hex[16] = ((parseInt(hex[16], 16) & 3) | 8).toString(16);
  const value = hex.join(''); return `${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}-${value.slice(16, 20)}-${value.slice(20)}`;
}
