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
