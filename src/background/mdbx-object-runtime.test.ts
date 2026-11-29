import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createMdbxObjectRuntime } from './mdbx-object-runtime';
const manager={id:'review-test',url:'chrome-extension://review-test/index.html'};
beforeEach(()=>vi.stubGlobal('chrome',{runtime:{id:'review-test',getURL:(p:string)=>`chrome-extension://review-test/${p}`}}));
afterEach(()=>vi.unstubAllGlobals());
function fixture(){
 let session:string|undefined='session-a',handle='vault-a',open=true;
 const client={reviewConflict:vi.fn(async()=>({fields:['synthetic-secret']})),resolveReviewedConflict:vi.fn(async()=>({resolved:true}))};
 const deps={service:{passkeySessionId:async()=>session},mdbx2NativeClient:client,requireMdbx2VaultHandle:async()=>handle,conflictVaultStatus:async()=>({open})};
 const runtime=createMdbxObjectRuntime(deps as unknown as Parameters<typeof createMdbxObjectRuntime>[0]);
 return {client,run:()=>runtime.handlers.MDBX2_CONFLICT_REVIEW({type:'MDBX2_CONFLICT_REVIEW',providerId:'p',conflictId:'c'},manager,false),
  runtime,lock:()=>{session=undefined;},replace:()=>{handle='vault-b';},reunlock:()=>{session='session-b';},lockSource:()=>{open=false;}};
}
it('rejects webpage, popup and locked callers before disclosure',async()=>{
 const f=fixture(); const input={type:'MDBX2_CONFLICT_REVIEW' as const,providerId:'p',conflictId:'c'};
 for(const sender of [{...manager,url:'https://example.test/'},{...manager,url:'chrome-extension://review-test/popup.html'}])
  await expect(f.runtime.handlers.MDBX2_CONFLICT_REVIEW(input,sender,false)).rejects.toThrow();
 f.lock();await expect(f.run()).rejects.toThrow();expect(f.client.reviewConflict).not.toHaveBeenCalled();
});
it.each(['lock','replace','reunlock','lockSource'] as const)('drops plaintext delivered after %s',async action=>{
 const f=fixture();f.client.reviewConflict.mockImplementation(async()=>{f[action]();return {fields:['synthetic-secret']};});
 await expect(f.run()).rejects.toThrow();expect(f.client.reviewConflict).toHaveBeenCalledTimes(1);
});
