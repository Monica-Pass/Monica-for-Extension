# Android 333 Passkey compatibility and retained-vault upgrades

Scope: extension development build on 1.0.106, based on e607051. Synthetic data only; no real Google account, daily browser profile or user vault was accessed.

## Result and boundaries

Android 333 wraps imported PRF, credBlob and largeBlob material in `monica-passkey-blobs-v1:<key>:<json>`; MDBX stores the same fields in `fido2_extensions`. Previously the extension treated the wrapped key as unavailable. The new aware codecs preserve the complete bundle through Android backup, local encrypted storage, protected KeePass fields and MDBX. The ordinary key-only parser still rejects bundles, including PEM-inside-bundle input, to prevent silent extension loss. KeePass retains both the complete protected Monica payload and the KPEX signing-key projection, matching Android; third-party KPEX-only consumers do not gain PRF support.

Assertion requests now support PRF eval/evalByCredential, getCredBlob and largeBlob read. PRF uses the imported with-UV seed and the WebAuthn domain separation after current RP/origin/credential checks and user verification. The no-UV seed is preserved but never evaluated. credBlob is signed in authenticatorData with ED set. Page results use fresh ArrayBuffers; JSON uses Base64URL. Imported largeBlob is read-only: writes return written:false. New registration extensions, conditional mediation, cross-frame interception and unknown extensions remain native.

PRF/blob response receipts are encrypted with the current unlock-session key. AAD binds request, origin/document/tab/frame, item, operation, status and expiry. Same-session worker recovery can restore the response; tampering, lock and a new session reject it. Neither seed nor derived output is stored in plaintext receipt/session cache. Existing sender, cancellation, source-revision, counter and final-delivery checks remain active.

Unknown extension fields, malformed/cross-alphabet encodings, noncanonical pad bits, incorrect seed lengths and oversized maps/inputs fail closed. largeBlob output is limited to 64 KiB. Exact RFC1951 input/output framing is checked before streaming decompression; truncation, trailing data and size mismatch are rejected. Standard and URL base64, raw DEFLATE and valid zlib frames are accepted.

Bitwarden and Android 333's nearby transfer protocol cannot losslessly carry this material and reject the transfer. Nearby rejection applies to both native fido2_extensions and bundled input. No permission, vault schema, KDF or native engine change.

## Verification

- Full Vitest run: 381 files / 4,919 cases passed. Later targeted tests include a new encrypted KDBX create/save/reopen/edit/sign case and receipt metadata-tamper checks.
- Security gate: 781 cases, 14 guardrail checks and 32 runtime-command checks; verified build/type checks and dist security audit passed. Final delivery security and lint reruns passed after adding receipt status/expiry AAD; 83 targeted cases also passed. Final build `7a146920dc1484bc25f6` passed all three Android333/master-vault/device-key browser confirmation cases.
- 40 existing/new Edge Passkey cases: first batch 38 passed, 2 failed. Missing native-host executable was corrected by configuring the existing verified 106 helper; stale pre-redesign palette expectations were updated to current theme colors. The complete seven-case affected suite passed on repeat. All 40 distinct cases have passing evidence; the first batch was not wholly green.
- Android333 real navigator.credentials.get: independent Android PRF vector decrypts the known AES-GCM plaintext; independent Node verifier accepts the signature and signed credBlob; binary client outputs and JSON verified. Read-only writes, fresh UV even for discouraged requests, abort, relock, unlock and repeated use verified. Initial test found plaintext completion results; failure retained and encryption fixed before successful repeats.
- 106 Edge upgrade/startup matrix: 12 passed, including master-password and device-key vaults, both UI surfaces with old workers, interrupted migration, delayed/failed startup reads and concurrent list/attachment reads. Includes final Android333 test repeat.
- Published 105 and 106 → candidate, Chrome and Edge: both master-password and device-key cases passed in all four combinations. Rich vault has 18 items / 10 kinds, complete fields, protected duplicates, attachments, deleted/archived and unknown data, connected-provider settings and folders. Wrong password preserves original ciphertext; cold restart, relocated extension directory, post-upgrade save and old-key signature/counter advancement verified. Theme, palette, generator, clipboard, inline-autofill and auto-lock preferences retained.
- Published archives verified against unpacked bytes: 105 SHA256 `3c5b2e51d1d380a48f87909f74e64250df7b903e794bc8e4f91934c04b828292`; 106 SHA256 `97fe02b994b37e84c1bd0dce430924cc1d68eeade5b5e1a752bb0a04f72ba465`.
- Current Android Kotpass interoperability passed using verbatim core sources in one reused isolated JVM workspace: AES and ChaCha20 roundtrips, Android/extension signatures, protected fields, attachments/history/unknown data and explicit Twofish rejection. The old harness was missing the Android path and new 333 dependencies; failed setup/compilations retained, source inventory repaired without stubs. This is not Android UI/device acceptance. The new PRF/blob vector and KDBX tests are separate from the legacy Android fixture.

## Limits and retained evidence

No real Google export/account or production website acceptance, physical Windows Hello, new Firefox acceptance, Android UI/device test, store upload or formal version release. Google credential exchange is still initiated by Android; this change consumes its exported/synchronized material. largeBlob writes and PRF/blob registration are not implemented. Migration interruption was a controlled browser shutdown at a staging barrier, not physical power loss.

The previous UI commit's Linux CI run 47521317002 failed 18 UI cases (184 passed, 283 skipped), including editor footer visibility, list hit areas, stale gradient expectations and timeouts. This Passkey/upgrade verification does not declare that broader suite green; UI findings are tracked separately.

Initial failures remain in local evidence. Recent browser profiles, encrypted recovery fixtures and the single Kotlin workspace are retained under the seven-day policy; no duplicate APK/R8 candidates were found. Main's unrelated import/nearby/UI work is preserved. The development build ID and final command results are recorded in the local task result.
