# Extension compact secondary fields — 2026-12-05

Continued the secondary-page audit after ad050f8. A production manager capture with two synthetic Passkey bindings exposed oversized repeated text actions: the first binding occupied almost the entire detail dialog. The shared ProtectedValue component also renders structured SSH/API content and advanced read-only fields.

## Changes

- Passkey binding metadata uses compact site/account summaries. Native keyboard-operable disclosure rows open full fields on demand. Closing a row unmounts revealed field values; reopening starts masked. Draft edits remain in the parent component. New binding rows open automatically.
- ProtectedValue uses labelled and titled Material visibility/copy icon buttons beside compact label/value rows. Existing per-field reveal, clipboard implementation, copy feedback and value-change remasking remain.
- KeePass recovery copies use joined compact rows with status icons, an export action and a labelled delete action. Protected copies remain disabled for deletion. Export password fields use the shared Material form controls; cancellation, password checks, async guards and confirmation commands are unchanged.
- Reviewed SSO account association in the actual editor; selecting, saving, reopening and removing the relationship passed. Its existing control was retained.

## Verification

- Official extension build passed with the real bundled browser engine and font integrity checks. Lint and TypeScript checks passed.
- Seven selected unit files / 83 tests passed: localization, release readiness, document indexing, binding preservation, SSO scoping/cycles, recovery downloads and encrypted recovery storage.
- Final production build identity: `3316b510f0347ced7bed`. After the final recovery-field spacing/error-color adjustments, all three targeted Edge cases passed again (22.73 seconds).
- Thirteen selected Edge tests passed in one batch: the three new flows plus item details, editor content/retention, and Wi-Fi/SSH/barcode editing. Existing editor tests include saving, cancellation, locking, unknown metadata and wallet attachments.
- The binding flow uses real vault import/edit/save/read messages and verifies large unknown JSON numbers remain intact. Keyboard expansion, individual reveal, remasking, draft retention, new bindings, cancellation of removal, and lock cleanup are exercised. Clipboard transport is intercepted to capture synthetic values without touching the desktop clipboard.
- Visual inspection covers desktop light mode, 320px with 200% text in Monica/Nothing dark mode, Sakura light at 390px/150%, and recovery export fields at 320px/200%. Field overflow and actionability assertions pass. Screenshots remain local and are not committed.
- Initial new-test run: recovery passed; binding and SSO timed out because the test used the nonexistent save label “保存修改”. Corrected it to the actual “加密保存”; the complete 13-test batch then passed. Original failure traces are retained. Adding this report initially failed the document-index count assertion (107 versus 108 entries); the index totals were corrected.

## Scope and limits

Recovery-copy rows are controlled summaries injected at the UI message boundary in an isolated synthetic vault. The test checks protected/delete states, password mismatch/no command, cancellation/cleared input/focus, and the exact confirmed delete command. It does not claim live WebDAV export, real recovery deletion, Apache integration or cloud account acceptance. Existing download/encryption unit checks provide separate lower-level coverage. No provider, encryption, runtime command, Passkey signing or clipboard security implementation changed. Browser-owned binding-removal confirmation keeps its native appearance.

The prior UI commit's two GitHub workflow runs completed successfully during this continuation. This report does not imply that the new commit's CI has completed. No Firefox or hardware biometric acceptance was run.

## Subsequent CI findings and corrections

Linux CI run 47521317002 on e607051 subsequently failed 18 UI cases (184 passed, 283 skipped). All seven selected representative tests also failed locally before corrections; the KeePass test stopped earlier at a Windows profile-path failure. These failures are retained as evidence.

- At 320px and 200% text, a long translated editor type wrapped repeatedly, expanding the fixed header until the save action extended below the viewport. The type label now stays on one line with ellipsis, a complete accessible name and tooltip. The complete choices remain available in its menu. The form and actions retain normal large-text behavior.
- Connected rows exposed a 40px primary action despite the 44px target requirement. The primary action now uses 44px without increasing the surrounding compact row's minimum height.
- API-token, note and pagination tests still sought removed inline edit/delete buttons. They now click the real more-actions trigger and context-menu command; persistence, deletion counts, pagination, lock and sensitive-search assertions remain.
- KeePass protection/cipher details intentionally moved into the database-information disclosure. The test now opens that disclosure before checking the content.
- On Windows, the KeePass fixture's long profile path failed during setup with `Internal error opening backing store for indexedDB.open.` It now uses the existing Edge-aware short-profile fixture; CI retains its Chromium path. The subsequent actual connection, dirty-state export and lock flow passed.
- The lock screen intentionally gained a tonal gradient; the old global ban contradicted the accepted design. The test retains horizontal-overflow and solid-control checks.
- After restoring footer visibility, multilingual tests reached another stale step: login notes moved into the main connected form. They now edit that field directly. The initial timeouts and an incorrect intermediate picker assumption remain recorded.

Final source build `7d368fa28dce8d7fc0e8`: build/type checks, full lint plus a targeted lint rerun, 19 release-readiness/document-index tests and build-identity verification passed. The 21-case affected UI suite first passed 14 and failed seven (six stale note-dialog steps and the Windows profile-path failure); an intermediate picker assumption then failed one Japanese case. After correcting those fixtures, all seven affected cases passed alongside three final-build Android333/retained-vault/device-key upgrade cases. All 21 distinct UI cases have pass evidence, including ten viewport/text-size combinations; the first full batch was not wholly green. Japanese, German and Russian 320px/200% screenshots were inspected. This does not claim the new commit's Linux CI has finished.

These layout changes do not alter provider, authentication or storage behavior. Screenshots and synthetic profiles remain local.
