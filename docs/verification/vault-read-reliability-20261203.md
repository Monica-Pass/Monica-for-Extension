# Local vault concurrent read reliability — 2026-12-03

The preceding startup fix prevented a failed initial read from appearing as an empty vault. This follow-up fixes a demonstrated underlying read failure: a cold local-attachment read could invalidate another concurrent item read, although the vault session remained unlocked and the encrypted envelope had not changed.

## Reproduction and cause

`readLocalAttachmentSnapshot` called the shared snapshot decoder outside the service's operation queue. A cold decode clears the preceding cached snapshot and increments its invalidation epoch. Two concurrent decodes therefore changed each other's epoch, causing `VaultLockedError` without any actual lock, storage failure or injected error.

The memory-storage reproduction checks that both the session and encrypted envelope are unchanged during the failure. A second reproduction uses real browser IndexedDB: seed the legacy database schema and encrypted envelope, unlock and migrate, then start cold item-list and local-attachment downloads concurrently. Temporarily restoring only the old attachment method makes this browser regression fail with `VaultLockedError`; restoring the queued method passes. The negative-control script restores the original source bytes in `finally`. Its first attempt rejected a newline mismatch before modifying source; the corrected control produced the expected failure. Failed logs and trace are retained locally.

## Change and safety checks

Attachment preparation now enters the same operation queue as the other snapshot readers and writers. The shared decoder documents this requirement. No storage format, cipher, KDF, authorization rule, expiry check or invalidation guard changed. Returned item and attachment data remain detached copies. Audited callers enter from attachment/transfer runtime code, not from an already-held vault queue.

The regression covers both reader orderings, multiple simultaneous attachment readers, exact downloaded bytes, caller mutation isolation, a queued lock, expiry and invalidation during decryption. Revoked reads must still fail, and later authorized reads must work without a poisoned queue. These are intentional authorization refusals, distinct from the spurious failure fixed here.

## Validation

- Focused unit run: 27 cases passed across concurrency, snapshot lifecycle and local attachments.
- Real IndexedDB regression passed in bundled Chromium and installed Edge. Each run performs 40 cold concurrent batches around a browser restart, retaining all 100 items and both downloads' exact attachment bytes; original migration ciphertext remains available as a recovery copy. No read retry or injected failure is used in positive batches.
- The previous development build completed 40 alternating lock/unlock and service-worker-restart rounds: 160 read requests and all manager reloads succeeded. This did not reproduce the suspected delayed session-notification issue, so no speculative event-handling change was made.

The final development `dist` is build `8f871b74a02f7e6d36d8`, including the preserved pre-existing local import/Wi-Fi edits. The compiled output is retained locally; this task's commit excludes those unrelated edits and restores the pre-existing generated source build-ID file after validation.

- `npm run test:security`: 781 security unit cases, 14 lint-guardrail cases, build, 29 runtime-command audit cases and distribution security audit passed.
- Lint and type checks passed. The additional attachment/runtime batch passed 105 non-documentation cases. The documentation index initially had an incorrect group count; after correcting 97 to 98, all three documentation checks passed.
- The fixed compiled extension completed 40 alternating lock/unlock and worker-restart rounds, with 200 successful read requests including local attachment listing. Every item snapshot retained all 100 records, and every manager reload opened the populated shell. No automatic read retry was added to this runner.
- Installed Edge startup, old-worker reload and motion/security regressions: 10 passed. A further three passed real record-storage compatibility and 1,000/5,000-item checks, open-port runtime recovery and migration interrupted before activation. Aborted writes, corruption refusal and retained pre-migration ciphertext remain covered.

The same verified published package directories as [the startup upgrade report](vault-startup-upgrade-20261203.md) were reused. Each matrix entry passed the rich master-password scenario and the separate device-key scenario:

| Browser | Previous package | Result |
| --- | --- | --- |
| Installed Chrome | 1.0.105 | 2 passed |
| Installed Chrome | published 1.0.106 | 2 passed |
| Installed Edge | 1.0.105 | 2 passed |
| Installed Edge | published 1.0.106 | 2 passed |

The rich scenario retains all fields of 18 synthetic items across 10 kinds, attachment bytes, protected/duplicate fields, history and provider configuration. It checks the original password, wrong-password non-mutation, stale-worker reload, relocation under the same extension ID, browser restart and a new write, and verifies a pre-upgrade Passkey signature with its original public key. No post-upgrade restore is used. The first matrix wrapper stopped on a legacy PowerShell native-stderr warning; a later chained wrapper lost its relative script path after changing directories. Completed test results were retained, and the missing combinations ran through an absolute PowerShell 7 runner. Neither wrapper failure is counted as a vault failure or a passing upgrade.

## Scope and retained evidence

All data is synthetic and all browser profiles are isolated. No live user vault was decrypted or modified. The original report's precise trigger is still unproven; this is a confirmed concurrency defect, not proof of user-record deletion or a claim that every possible read failure has been eliminated. Browser/OS failure, corrupt storage, deliberate browser data removal and Firefox were not covered by these Chromium-family tests.

Task metadata and compact logs are in `.codex-tasks/20261203-extension-read-reliability`; browser profiles, traces and synthetic storage are on the evidence drive. The first long-running diagnostic was interrupted before it yielded a result and is not counted as a product hang or a passing test. Its profile and all recent failure/recovery evidence are retained. The completed diagnostic's apparent slowness was a test-side wait for an absent error element; the subsequent runner checks element counts directly.
