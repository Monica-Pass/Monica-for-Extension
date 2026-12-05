# Remaining extension page simplification

## Scope

Claude Code's configured default model designed and implemented the remaining UI changes. Codex reviewed event/data bindings and tested the built extension. Work continues from the creation editor and database picker changes at `c0b95a3`.

- Settings use smaller headings, fewer nested surfaces, and folded explanatory guides. Primary actions and error messages remain visible.
- The generator keeps ordinary choices visible and groups detailed password and word rules in optional panels. Custom rule indicators remain visible when panels are closed.
- Password sources show connected accounts before connection options. Existing unlocked MDBX management uses four tabs; diagnostic guidance switches to its destination tab before moving focus.
- Wallet artwork uses a compact row. The preview, image picker, and display controls mount when opened. Opening and closing the panel does not itself change card data.
- Send policy options, secondary connection help, and provider management dialogs use the same component hierarchy and circular icons.

Business logic, encryption, provider protocols, and the vault format are outside this change. Existing primary-workspace transfer work is preserved separately from this commit.

## Verification

Final verification results are recorded below before submission. Browser tests use isolated profiles and synthetic data. Real accounts and daily browser profiles are not used.

The initial UI batch passed 18 of 21 tests. The three failures were a coordinate click after expansion, a guide inside the existing closed legacy-backup section, and an outdated field-radius expectation. Navigation and the exact expected radius were updated; all four targeted tests then passed, including the extended artwork/attachment test. Data assertions were retained.

The initial layout batch passed 13 of 15 tests. Two tests still expected the previous MDBX panel radius; the new value is 20px. The failing traces are retained locally.

The first build rejected the internal tab value `overview` because the existing icon inventory scanner recognizes that string as an icon name. Renaming the state to `connection-settings` resolved the check without changing the scanner or icon inventory. The next complete build passed.

Screenshots and design drafts remain local. This is a development validation, not a release or verification of every browser, hardware integration, or remote service.

## Final validation on 2026-12-05

- The complete candidate build passed in 95.91 seconds. After merging this task into the primary workspace without replacing its existing transfer changes, the primary build passed in 168.35 seconds.
- Final primary-workspace lint and TypeScript checks passed. The focused unit batch passed all 330 tests across 35 files, including localization, release readiness, document indexing, generator preferences, and manager helpers.
- The final primary build passed nine focused UI tests: settings navigation and secondary settings, generator persistence and slider input, card artwork preservation, nested editor cancellation/focus, and wallet creation.
- Ten further primary-build browser tests passed: encrypted Bitwarden Send text/file actions, filter stability in both motion preferences, MDBX folders, diagnostics and guidance navigation, both health-repair paths, history, snapshot cleanup, and Tiga controls.
- Both retained-vault upgrade tests passed against the existing 1.0.106 baseline: primary-password storage retained all compared fields, attachments, connected sources, and the existing Passkey; device-key storage retained its original key and entries after a cold upgrade. These use isolated synthetic profiles.
- Captured 57 actual Edge states from the primary dist, with zero page errors or capture failures. Reviewed all 15 contact sheets and the original narrow-list screenshot. This includes dark themes, narrow layout, and enlarged creation text; it is not complete coverage of every theme/page combination.

The candidate source identity is 2364dd5b2da403ad2fc4. The primary local source identity is 474bbe060c12a29bbb02 because the primary workspace additionally contains unrelated transfer work. Both identities passed their own read-only verification. Only the candidate task blobs and its corresponding identity are staged for this commit.

Earlier failures remain part of the record: the first unit batch passed 328/329 with a document-index count mismatch, subsequently corrected; the first provider batch passed 5/17, failed 11, and skipped one. Long Windows profile paths, missing synthetic fixtures, changed navigation, and obsolete geometry expectations were corrected, with targeted follow-up results retained. The final primary batches above passed; they do not imply that every original provider test was rerun on primary. The unavailable standalone MDBX conflict fixture remains outside this verification.

Recent source recovery files, synthetic browser profiles, failure traces, and final evidence remain local under the seven-day retention policy. No duplicate APK or R8 mapping was eligible for cleanup. No daily user profile, real account, production vault, lock policy, or encryption setting was changed.

## Remaining visual priorities

The current changes reduce nested surfaces and expose advanced options on demand. A further pass should address information architecture:

1. Make top-level actions match the current page; generator, password sources, and Send currently retain the generic new-item action.
2. Compact the narrow manager list. At 390px, repeated source/date lines and dispersed row actions make individual records excessively tall. Keep important availability warnings and keyboard-accessible actions.
3. Give Wi-Fi synchronization a clear preparation, connection, and ongoing-status structure. Avoid presenting inactive configuration and every transfer option at once.
4. Reduce the long creation-type menu and clarify API Key versus API Token without changing their stored semantics.
5. Clarify the relationship between file import/export, full encrypted backup/restore, and connected-source management. Keep format limitations and loss warnings visible.
6. Align connection-dialog sizing and action placement, and review the popup's internal-browser-page state separately from ordinary website matching.

These are review findings, not additional implemented changes in this commit.
