# Secondary pages and dialogs: Material 3 Expressive review

The review inventories 78 component and embedded surfaces, including the manual account chooser, settings, provider management, detail/history, backup/recovery and editor subviews. Actual Claude Code sessions design the presentation; parent review checks the resulting source and isolated installed Edge behavior. All data is synthetic.

## Changes

- The account chooser sizes its content around small result sets and keeps consent/fill actions close to the result. Longer lists scroll inside the available window. Destination origin and cross-origin frame warning remain visible; account rows remain compact.
- Secondary settings and dialogs use clearer groups, consistent tonal surfaces and formal SVG/Material icons. Existing warnings, translations and disabled/error states are retained.
- Password-history confirmation scrolls into view. Existing reveal/copy/delete and lock handling remain subject to their original authorization checks.
- Content-block editing and wallet attachment selection gain structured headers, fields and status/action groups.
- MDBX diagnostic guidance headers grow and wrap with their content; 200% text no longer overlaps adjacent rows or clips the full title and explanation.

## Validation

- Official extension build, TypeScript checks and lint passed. Bundled engine/source integrity and icon-font guards remain enabled.
- Related unit tests: 37 files, 372 tests passed. Security: 781 tests, 14 lint-guard tests, 32 runtime-command audit tests and the packaged-output security audit passed.
- Edge: 105 distinct selected cases have passing results across the final suites and targeted corrections. This is not a claim that the first batches all passed: manual/inline/locked/popup/upgrade initially had 23/25, and details/editors initially had 26/28. The six-case manual suite then passed 6/6 and both detail failures passed after fixture corrections. Settings 13/13, providers 20/20, backup 1/1, recovery/real-helper 12/12, wallet 6/6 passed. One Apache-backed grouped KeePass restore case was skipped.
- Manual checks include all-record search/paging with no recommendation, compact rows, one-result action proximity, origin/frame warnings, optional association preserving record data, keyboard selection, 320px/200% readable identity, form replacement, relock and cancellation. Retained-vault upgrade preserves stored fields, attachments and existing Passkey data.
- Wallet copy upload uses a real encrypted synthetic KDBX: empty button gate, invalid card MIME, cancelled confirmation with no attachment written, successful upload/verification, cleared selection, and saved wallet reference/attachment count.
- Visual inspection includes 105 baseline and 105 redesigned installed-extension captures, plus screenshots from behavior tests. The redesigned capture sweeps had zero page errors or horizontal overflow and 30 successful actionability checks across light/dark, Sakura/Nothing, 320px and 200% text. Screenshots are inspected locally; contact sheets are not a substitute for individual readability checks.

Final source is build `73a197976edfd7fc45f4`. The broad Edge suites and 105 capture sweep ran on `62c6753871c236213349`; the only subsequent production change is the scoped MDBX guidance-header CSS correction. Its final official rebuild and targeted diagnostics test, including text-boundary geometry at 200%, passed. Other production behavior was not changed or needlessly re-run.

The first official build rejected two unsupported icon names; they were replaced with existing bundled Material symbols. Visual inspection subsequently found the MDBX header issue despite the earlier diagnostics test passing. The first correction fixed overlap but still inherited single-line clipping; the strengthened geometry check rejected it. Allowing wrapping fixed the remaining issue, and the final screenshot and check passed. All failed logs and screenshots are retained.

Final fixture corrections preserve the original behavioral assertions: Escape sends keydown to the picker and keyup after its confirmed closure; the frame test activates its target tab before checking focus-bound UI; copied-project selection uses either copied member ID because the representative can vary; wallet upload connects a supported synthetic KDBX and waits for the editor entry.

Baseline inspection used 105 actual Edge screenshots. Related baseline failures exposed stale test expectations (old folder radius, old connection control, automatic conflict loading), an ambiguous duplicate-title record locator and incorrect programmatic focus for a roving menu. Fixtures were corrected while preserving the behavior/data assertions; the cases passed against the unchanged committed build. One Escape-close case passed unchanged when repeated in isolation. Failed runs remain in local evidence.

## Limits

Browser-native confirmation dialogs (for example deleting items, discarding unsaved KeePass changes, some reconnect/logout/upload operations) retain their browser appearance. Converting synchronous confirmation into a themed asynchronous flow requires separate state-lifetime work; this presentation change does not remove their gates.

OneDrive live Microsoft authentication, hardware Windows Hello, real Steam services, user databases and Firefox are not covered by the isolated synthetic Edge runs. The Apache-backed KeePass project restore test requires a separate service configuration unavailable in this run. Native encrypted backup/conflict fixtures and the existing real Windows helper were exercised successfully. Existing user-selected emoji record content is preserved; interface controls use formal icons.

Screenshots, design drafts, browser profiles and full logs stay local. No user vault or daily browser profile is used. This is a development change without a version bump or store submission.

## Individual surface coverage

“Changed” refers to this surface’s component file; shared styles/parents may also affect retained subviews. Tests use synthetic state; source review is explicitly distinguished from runtime coverage. Related-suite coverage does not imply every conditional state was opened. Native browser confirmations are listed in the limitations above.

| Surface | Source decision | Runtime evidence / limit |
| --- | --- | --- |
| AutofillPickerApp | Changed; reviewed | Manual account selection: search, paging, frame origin, consent, keyboard, lock and cancellation. |
| PickerAccountRow | Changed; reviewed | Manual account selection: search, paging, frame origin, consent, keyboard, lock and cancellation. |
| SettingsNavigation | Changed; reviewed | Settings navigation/capture and related settings tests; synthetic preferences. |
| GroupedSettingsList | Changed; reviewed | Settings navigation/capture and related settings tests; synthetic preferences. |
| AppearancePanel | Changed; reviewed | Settings navigation/capture and related settings tests; synthetic preferences. |
| DisplayModePicker | Retained after review | Settings navigation/capture and related settings tests; synthetic preferences. |
| LanguagePicker | Changed; reviewed | Settings navigation/capture and related settings tests; synthetic preferences. |
| AutoLockSettings | Changed; reviewed | Settings navigation/capture and related settings tests; synthetic preferences. |
| ClipboardSettings | Changed; reviewed | Settings navigation/capture and related settings tests; synthetic preferences. |
| InlineAutofillSettings | Changed; reviewed | Settings navigation/capture and related settings tests; synthetic preferences. |
| AutomaticSyncSettings | Changed; reviewed | Settings navigation/capture and related settings tests; synthetic preferences. |
| AutofillSitePolicyPage | Changed; reviewed | Settings navigation/capture and related settings tests; synthetic preferences. |
| ProtectionModeCard | Changed; reviewed | Settings navigation/capture and related settings tests; synthetic preferences. |
| WindowsHelloCard | Changed; reviewed | Configuration and unavailable/refused state; no hardware biometric verification. |
| SettingsPasswordField | Changed; reviewed | Settings navigation/capture and related settings tests; synthetic preferences. |
| ImportExportSettings | Changed; reviewed | Settings navigation/capture and related settings tests; synthetic preferences. |
| NearbySyncSettings | Changed; reviewed | Settings navigation/capture and related settings tests; synthetic preferences. |
| RuntimeDiagnostics | Changed; reviewed | Settings navigation/capture and related settings tests; synthetic preferences. |
| ExtensionUpdates | Changed; reviewed | Settings navigation/capture and related settings tests; synthetic preferences. |
| Mdbx2SourceDialog | Changed; reviewed | Connection capture and diagnostics/Tiga/history/snapshot tests; corrected overlapping multiline expansion headers at 200% with geometry assertions. |
| Mdbx2BatchTransferDialog | Changed; reviewed | Provider UI tests or initial connection capture; synthetic services, no real cloud account. |
| Mdbx2PendingMoves | Changed; reviewed | Provider UI tests or initial connection capture; synthetic services, no real cloud account. |
| MdbxConflictReview | Changed; reviewed | Real bundled browser engine with encrypted synthetic native conflict fixture; merge/copy/stale choice/lock. |
| NativeRecoveryActions | Changed; reviewed | Production recovery UI with controlled unavailable source/stop/stale reader; actual encrypted recovery storage restart. |
| KeePassSourceStatus | Retained after review | Provider UI tests or initial connection capture; synthetic services, no real cloud account. |
| KeePassGroupsDialog | Changed; reviewed | Provider UI tests or initial connection capture; synthetic services, no real cloud account. |
| KeePassHistoryDialog | Changed; reviewed | Provider UI tests or initial connection capture; synthetic services, no real cloud account. |
| KeePassRecoveryCopies | Changed; reviewed | Source/style review; authenticated recovery storage tests. All recovery-list UI states not directly exercised. |
| KeePassProjectConflicts | Changed; reviewed | Source/style review; all grouped project-conflict states not exercised (Apache service unavailable). |
| OneDriveKeePassDialog | Changed; reviewed | Synthetic OAuth/Graph: cancel, file search/selection, encrypted KDBX save and restart; no live Microsoft sign-in. |
| BitwardenProviderCard | Retained after review | Provider UI tests or initial connection capture; synthetic services, no real cloud account. |
| BitwardenFoldersDialog | Changed; reviewed | Provider UI tests or initial connection capture; synthetic services, no real cloud account. |
| BitwardenCollectionsDialog | Changed; reviewed | Provider UI tests or initial connection capture; synthetic services, no real cloud account. |
| BitwardenSendsPanel | Changed; reviewed | Provider UI tests or initial connection capture; synthetic services, no real cloud account. |
| ProviderAttachmentsDialog | Changed; reviewed | Provider UI tests or initial connection capture; synthetic services, no real cloud account. |
| ProviderConfirmationDialog | Changed; reviewed | Provider UI tests or initial connection capture; synthetic services, no real cloud account. |
| VaultItemDetail | Changed; reviewed | Detail/editor tests and supplemental captures; synthetic records. |
| PasswordContentDetail | Changed; reviewed | Detail/editor tests and supplemental captures; synthetic records. |
| PasswordHistoryDetail | Changed; reviewed | Detail/editor tests and supplemental captures; synthetic records. |
| AttachmentPreview | Changed; reviewed | Detail/editor tests and supplemental captures; synthetic records. |
| SteamAccountDialog | Changed; reviewed | Stored authenticator and Android-marked encrypted KDBX maFile tests, plus multi-theme/narrow captures. |
| SteamNetworkActions | Changed; reviewed | Synthetic Steam service tests and account empty-state captures; no live Steam account. |
| PasskeyGuide | Changed; reviewed | Detail/editor tests and supplemental captures; synthetic records. |
| PasskeyStatus | Changed; reviewed | Detail/editor tests and supplemental captures; synthetic records. |
| PasskeyBindings | Changed; reviewed | Source/style review and existing detail captures; live registration/device binding not exercised. |
| AuthenticatedExportDialog | Changed; reviewed | Reauthentication/export tests and light/dark/narrow captures with trial action clicks. |
| UnifiedBackupDialog | Changed; reviewed | Real encrypted native history/attachment backup and restore in fresh isolated profile; 8 locales; narrow action checks. |
| NearbyDeletionReviewDialog | Changed; reviewed | Six explicit include/omit/cancel choices across send/receive with synthetic state. |
| NearbySyncResultDialog | Changed; reviewed | Real existing helper with synthetic paired browser profiles: receive, empty result, cancellation/restart and saved-before-ack. |
| PasswordProjectRestoreDialog | Changed; reviewed | Source/style review only for grouped KDBX restore dialog; Apache integration unavailable. |
| PasswordProjectPendingRemovals | Changed; reviewed | Source/style review; pending-operation banner states not directly captured in this run. |
| PasswordProjectPendingRestores | Changed; reviewed | Source/style review; pending-operation banner states not directly captured in this run. |
| DiscardChangesDialog | Changed; reviewed | Backup/settings/editor tests; synthetic data and confirmations. |
| FirstRunMdbxImport | Changed; reviewed | First-run file entry capture; synthetic KDBX opening in Steam test and MDBX import paths in backup/conflict tests. |
| CreateItemDialog | Retained after review | Editor/content and wallet tests plus create-form captures. |
| ApiTokenEditor | Retained after review | Editor/content and wallet tests plus create-form captures. |
| EditorHeaderTypeMenu | Retained after review | Editor/content and wallet tests plus create-form captures. |
| EditorStorageBar | Retained after review | Editor/content and wallet tests plus create-form captures. |
| EditorContentSection | Retained after review | Editor/content and wallet tests plus create-form captures. |
| ContentOrderList | Retained after review | Editor/content and wallet tests plus create-form captures. |
| CredentialTypeSelect | Retained after review | Editor/content and wallet tests plus create-form captures. |
| CustomIconPicker | Retained after review | Existing editor/icon interactions; user-selected emoji record content is preserved. Controls use formal icons. |
| CardFaceImagePicker | Retained after review | Editor/content and wallet tests plus create-form captures. |
| LoginEditorFields | Retained after review | Editor/content and wallet tests plus create-form captures. |
| PasswordContentEditor | Changed; reviewed | Editor/content and wallet tests plus create-form captures. |
| WalletContentEditor | Retained after review | Editor/content and wallet tests plus create-form captures. |
| WalletAssetEditor | Changed; reviewed | Real synthetic KDBX: selected file, invalid card MIME, cancelled confirmation (no upload), successful upload/verification, saved wallet reference and attachment count; 320px/200% capture. |
| VaultItemEditor | Retained after review | Editor/content and wallet tests plus create-form captures. |
| SsoAccountPicker | Retained after review | Source/style review; live SSO selection not directly exercised. |
| VaultStoragePanel | Retained after review | Editor/content and wallet tests plus create-form captures. |
| WebDAV connection | Changed; reviewed | Initial connection capture; live remote WebDAV authentication not exercised. |
| KeePass local/WebDAV connection | Changed; reviewed | Initial connection capture and real synthetic KDBX open; live WebDAV not exercised. |
| Bitwarden authentication | Changed; reviewed | Initial sign-in capture; synthetic service tests, no live Bitwarden sign-in. |
| Filter/sort | Changed; reviewed | Manager capture and related editor/provider tests. |
| Bulk trash confirmation | Changed; reviewed | Source/template review; browser-owned permanent-delete confirmations retain native appearance. |
| Login editor removal review | Changed; reviewed | Editor retention/content tests; all grouped-provider removal variants not exercised. |
| First-run create/open/restore | Changed; reviewed | Manager capture and related editor/provider tests. |
| Legacy backup restore | Changed; reviewed | Source/style review and backup settings capture; unified native backup tested separately. |
