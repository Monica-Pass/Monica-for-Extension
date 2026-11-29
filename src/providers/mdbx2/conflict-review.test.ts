import { describe, expect, it } from 'vitest';
import { readConflictReview, readReviewedConflictResult, snapshotConflictDecision } from './conflict-review';
const id='11111111-1111-4111-8111-111111111111';
const review=()=>({version:1,conflictId:id,objectId:id,token:'a'.repeat(64),fields:[{id:'payload:future',localJson:'9007199254740993',incomingJson:'9007199254740994',mergeable:false}],canMerge:false,canKeepBoth:false});
describe('bounded conflict review messages',()=>{
  it('retains exact display text for large numeric values',()=>expect(readConflictReview(review(),id).fields[0].localJson).toBe('9007199254740993'));
  it('rejects mismatched identities, duplicate fields, malformed JSON and oversized replies',()=>{
    for(const value of [{...review(),conflictId:'other'},{...review(),token:'short'},{...review(),fields:[...review().fields,...review().fields]},
      {...review(),fields:[{...review().fields[0],localJson:'undefined'}]},{...review(),fields:Array(134).fill(review().fields[0])}])
      expect(()=>readConflictReview(value,id)).toThrow();
  });
  it('owns the submitted choice and validates the resulting duplicate identity',()=>{
    const source={operationId:id,conflictId:id,token:'a'.repeat(64),choice:'merge' as const,incomingFields:['title']};
    const copy=snapshotConflictDecision(source);source.incomingFields[0]='payload:password';expect(copy.incomingFields).toEqual(['title']);
    expect(()=>readReviewedConflictResult({resolved:true,alreadyResolved:false,conflictId:id,duplicateObjectId:id},copy)).toThrow();
    expect(readReviewedConflictResult({resolved:true,alreadyResolved:true,conflictId:id,duplicateObjectId:null},copy).alreadyResolved).toBe(true);
  });
});
