import type { SecureVaultService } from '../security/secure-vault-service';
import type { Mdbx2NativeClient } from '../providers/mdbx2/native-client';
import { Mdbx2NativeHostError } from '../providers/mdbx2/native-contract';
import { requireMdbx2ContentWriteCapabilities, writeMdbx2Content, type Mdbx2ContentWriteInput } from '../providers/mdbx2/content-write';
import { mdbx2TransferOperationScope as hash } from '../providers/mdbx2/mdbx2-transfer-identity';
import { clearNearbyNativeAdoption, planNearbyNativeAdoption } from './native-adoption';
import { captureNearbyNativeSource, nativeActive, type NearbyNativeSource } from './native-source';
import { projectNearbyNativeRecords, requireCompleteNearbyNativeProjection } from './native-records';
import { nearbyNativeIntent, restoreNearbyNativeWrite, savedNativeAcknowledgements, type NearbyNativeIntent } from './native-journal';
import type { NearbySourceAdapter } from './source-adapter';
import { invalidNearby, wireObject } from './wire-shape';
import { base64ToBytes } from '../security/encoding';
import { readMdbx2ContentWriteAnchor, validateMdbx2ContentWriteAnchor } from '../providers/mdbx2/content-write-anchor';
import { reviewNearbyNativeRecovery, type NearbyRecoveryProof } from './native-recovery-review';

type Store = Pick<SecureVaultService, 'getProvider' | 'readNearbyNativeJournal' | 'stageNearbyNativeIntent' | 'advanceNearbyNativeIntent' | 'finishNearbyNativeIntent' | 'approveNearbyNativeContinuation'>;
export function nativeNearbySource(options: {
  store: Store; client: Mdbx2NativeClient; providerId: string; replicaStorageId: string; sessionId: string;
  epoch: () => string; assertActive: () => void; signal: AbortSignal;
  exclusive: <T>(work: () => Promise<T>) => Promise<T>;
}): NearbySourceAdapter {
  const { store, client, providerId, replicaStorageId, sessionId, signal } = options;
  let planningSource: NearbyNativeSource | undefined;
  let review: { id: string; operationId: string; previousRevision: string; handle: string; epoch: string; expires: number; proof: NearbyRecoveryProof } | undefined;
  const active = () => { nativeActive(signal); options.assertActive(); };
  const binding = async () => {
    active(); const p = await store.getProvider(providerId); active();
    if (!p || !p.enabled || p.kind !== 'mdbx2' || typeof p.config.vaultHandle !== 'string') invalidNearby('native-source-unavailable');
    return { providerId, vaultHandle: p.config.vaultHandle };
  };
  const capture = async () => captureNearbyNativeSource(client, await binding(), signal);
  const journal = async () => {
    active(); const j = await store.readNearbyNativeJournal(sessionId); active();
    if (j && (j.providerId !== providerId || j.replicaStorageId !== replicaStorageId)) invalidNearby('native-journal-source');
    return j;
  };
  const apply = async (intent: NearbyNativeIntent, prepared?: Mdbx2ContentWriteInput) => {
    planningSource = undefined;
    for (;;) {
      const b = await binding(), revision = await client.readWriteRevision(b.vaultHandle); active();
      if (revision.vaultId !== intent.vaultId) invalidNearby('native-journal-vault');
      if (intent.sequence) { await validateMdbx2ContentWriteAnchor(intent.sequence.anchor); active(); }
      // The just-staged first write already owns verified bytes. Recovery and
      // subsequent steps are reconstructed from their durable intent.
      const write = prepared ?? restoreNearbyNativeWrite(intent);
      prepared = undefined;
      try {
        // Never substitute a new operation/revision after an uncertain outcome.
        const receipt = await writeMdbx2Content(client, b.vaultHandle, write, signal); active();
        if (receipt.operationId !== intent.operationId) invalidNearby('native-journal-receipt');
        if (intent.sequence?.remaining.length) {
          intent = await store.advanceNearbyNativeIntent(intent.operationId, receipt.commitId, sessionId, active); active();
          continue;
        }
        await store.finishNearbyNativeIntent(intent.operationId, sessionId, active); active();
        return intent.acknowledgements;
      } catch (e) {
        // Only this engine result proves the current step was not applied.
        // A stale sequence retains earlier progress and its remaining intent.
        if (e instanceof Mdbx2NativeHostError && e.code === 'content-write-stale') {
          await store.finishNearbyNativeIntent(intent.operationId, sessionId, active, true);
        }
        throw e;
      } finally { write.assets.forEach(a => a.bytes.fill(0)); }
    }
  };
  return {
    scope: `mdbx:${providerId}`, native: true,
    async snapshotHash() { const b = await binding(), writeRevision = await client.readWriteRevision(b.vaultHandle); active(); return hash({ providerId, handle: b.vaultHandle, writeRevision }); },
    capture: () => options.exclusive(async () => {
      const source = await capture(), projection = requireCompleteNearbyNativeProjection(await projectNearbyNativeRecords(source, signal)); active();
      planningSource = source;
      const attachments = new Map(projection.assets.map(asset => [asset.contentHash, asset]));
      const profiles = new Map<string, (typeof projection.profileAssets)[number]>();
      for (const profile of projection.profileAssets) {
        if (!profiles.has(profile.sha256)) profiles.set(profile.sha256, profile);
      }
      const needsNativeRoot = !source.collections.some(row => row.collectionId === source.rootId);
      return { sourceHash: source.sourceHash, records: projection.records, needsNativeRoot, async readAsset(id) {
        // Reauthorize each outgoing profile read at the captured revision. A
        // retained plaintext scan is not authority for later disclosure.
        const profile = profiles.get(id);
        if(profile){
          active();const found=await client.readContentProfiles(source.vaultHandle,{writeRevision:source.writeRevision,collections:[{
            collectionId:profile.collectionId,collectionTypeId:profile.collectionTypeId,profileSchemaVersion:profile.payloadSchemaVersion,headCommitId:profile.headCommitId,deleted:profile.deleted}]},signal);
          active();if(found.profiles.length!==1||found.profiles[0].sha256!==id)invalidNearby('source-profile-changed');
          return base64ToBytes(found.profiles[0].payloadBase64);
        }
        const attachment = attachments.get(id); if (!attachment) invalidNearby('source-asset-missing');
        active(); return client.readContentAttachmentBytes(source.vaultHandle, { writeRevision: source.writeRevision, attachment }, signal);
      } };
    }),
    recover: expectedOperationId => options.exclusive(async () => {
      review = undefined;
      const j = await journal();
      if (expectedOperationId !== undefined && j?.intent?.operationId !== expectedOperationId) invalidNearby('native-recovery-changed');
      return j?.intent ? apply(j.intent) : [];
    }),
    reviewRecovery: operationId => options.exclusive(async () => {
      review = undefined;
      const j = await journal();
      if (!j?.intent || j.intent.operationId !== operationId) invalidNearby('native-recovery-changed');
      const b = await binding(), revision = await client.readWriteRevision(b.vaultHandle); active();
      const anchor = await readMdbx2ContentWriteAnchor(client, b.vaultHandle, revision, signal); active();
      const proof = await reviewNearbyNativeRecovery(client, b.vaultHandle, j.intent, anchor, active);
      const after = await client.readWriteRevision(b.vaultHandle); active();
      if (after.vaultId !== revision.vaultId || after.revisionSha256 !== revision.revisionSha256) invalidNearby('native-recovery-changed');
      const id = crypto.randomUUID();
      review = { id, operationId, previousRevision: j.intent.write.writeRevision.revisionSha256, handle: b.vaultHandle,
        epoch: options.epoch(), expires: Date.now() + 120_000, proof };
      return { reviewId: id, editedEntries: proof.editedEntries, interveningCommits: proof.commitIds.length,
        remainingSteps: 1 + j.intent.sequence!.remaining.length };
    }),
    confirmRecovery: reviewId => options.exclusive(async () => {
      const approved = review; review = undefined;
      if (!approved || approved.id !== reviewId || approved.expires <= Date.now() || approved.epoch !== options.epoch()) invalidNearby('native-recovery-changed');
      const b = await binding(), j = await journal();
      if (b.vaultHandle !== approved.handle || j?.intent?.operationId !== approved.operationId
        || j.intent.write.writeRevision.revisionSha256 !== approved.previousRevision) invalidNearby('native-recovery-changed');
      const revision = await client.readWriteRevision(b.vaultHandle); active();
      if (revision.vaultId !== approved.proof.anchor.writeRevision.vaultId
        || revision.revisionSha256 !== approved.proof.anchor.writeRevision.revisionSha256) invalidNearby('native-recovery-changed');
      // Consume the token before persisting. A lost reply is handled by the
      // exact new intent already saved in the encrypted journal, not rebasing.
      const intent = await store.approveNearbyNativeContinuation(approved.operationId, approved.previousRevision, approved.proof, approved.epoch, sessionId, active); active();
      return apply(intent);
    }),
    saved: async records => savedNativeAcknowledgements(await journal(), records),
    groups: records => options.exclusive(async () => {
      const projection = requireCompleteNearbyNativeProjection(await projectNearbyNativeRecords(await capture(), signal));
      const byLocal = new Map(projection.records.map(row=>[row.local_id,row.data]));
      return records.flatMap(record=>{
        const data=record.localId ? byLocal.get(record.localId) : undefined;
        const group=data?.extensions === undefined ? undefined : wireObject(data.extensions).password_group_id;
        return typeof group==='string' && group ? [[record.id,group] as [string,string]] : [];
      });
    }),
    adopt: (batch, nativeAssets) => options.exclusive(async () => {
      if ((await journal())?.intent) invalidNearby('native-recovery-required');
      const b = await binding();
      let source = planningSource;
      if (source && source.providerId === b.providerId && source.vaultHandle === b.vaultHandle && source.sourceHash === batch.sourceHash) {
        const revision = await client.readWriteRevision(b.vaultHandle); active();
        if (revision.vaultId !== source.writeRevision.vaultId || revision.revisionSha256 !== source.writeRevision.revisionSha256) source = undefined;
      } else source = undefined;
      // Reuse only the just-scanned, unchanged revision for incoming planning.
      // Outgoing captures always reread native policy/data, and every actual
      // write still executes the native authorization/revision checks.
      source ??= await capture(); active();
      planningSource = source;
      const plan = await planNearbyNativeAdoption(source, { ...batch, operationId: crypto.randomUUID() }, signal, nativeAssets);
      try {
        // A known unsupported engine must not leave a durable intent that can
        // never execute. The writer checks again before native staging.
        const caps = await client.hello(15_000, source.vaultHandle); active();
        const commands = [plan.write, ...plan.remainingWrites ?? []].flatMap(write => write.plan.commands);
        requireMdbx2ContentWriteCapabilities(caps, commands.some(row => row.kind === 'collection-trash'),
          commands.some(row => row.kind === 'collection-profile-set' || row.kind === 'collection-presentation'));
        const anchor = plan.remainingWrites?.length ? await readMdbx2ContentWriteAnchor(client, source.vaultHandle, source.writeRevision, signal) : undefined; active();
        const intent = await nearbyNativeIntent(plan, replicaStorageId, anchor); active();
        await store.stageNearbyNativeIntent(intent, options.epoch(), sessionId, active); active();
        const acknowledgements = await apply(intent, plan.write), after = await client.readWriteRevision(source.vaultHandle); active();
        return { acknowledgements, sourceHash: await hash({ providerId, handle: source.vaultHandle, writeRevision: after }) };
      } finally { clearNearbyNativeAdoption(plan); }
    })
  };
}
