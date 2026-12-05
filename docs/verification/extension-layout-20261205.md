# Extension layout and context menus — 2026-12-05

## Scope

Claude Code designed an interactive HTML prototype and the corresponding Vue layout. Android informed the information hierarchy without requiring a Canvas template. All built-in UI icons use SVG or the existing icon library; prototype images and browser profiles remain local.

The manager now groups navigation, makes active filters independently removable, and limits top-bar actions to the current page. Compact rows expose a More menu and a pointer context menu. Menu actions retain the existing editor, attachment, KeePass history, selection, deletion, unarchive and restore handlers. The popup distinguishes unsupported internal pages from insecure HTTP warnings. Backup-entry icon sizing is fixed without changing export authorization.

## Behavior review

- Menus support pointer, More, Shift+F10, ContextMenu, arrow keys, Home/End and Escape. Actions remain reachable in 320px windows with 200% root text size. Positioning measures untransformed dimensions before the entrance animation.
- Closing an editor returns focus to the stable row trigger. Menu actions use canonical vault items rather than projected Steam tiles.
- Locking, navigation, opening another dialog, selection, item removal or revision changes dismiss the menu. Unchanged refreshes immediately after unlocking do not dismiss it.
- Password copying reads through the authorized background path and rejects late results after a lock/unlock cycle. The test uses real secret reads for successful copies and a synthetic clipboard sink; a delayed response must produce no write after relocking.
- Selection gestures retain the long-press threshold and nested-control exclusions. Context-menu availability is independent of bulk-selection eligibility.
- Passkey capability badges remain visible on narrow rows, including selection and grouped recovery layouts. OTP and locked-autofill indicators are retained.

## Rendered inspection

Actual unpacked Edge extension pages were captured in 63 states: manager destinations, settings, creation forms, source dialogs, popup, locking, dark/Nothing palettes, and 1440/390/320px layouts. No page errors or capture failures occurred in that batch. A follow-up capture verifies the corrected narrow Passkey badge.

Ordinary rows measured 58px on desktop and 56px in narrow windows. Passkey warnings and OTP controls may increase their own row height. All seven synthetic records remain fully visible in the 390×900 example. Representative settings, import/export, lifecycle, popup and palette screenshots were inspected; this is not a claim that every OS/font/locale combination was visually reviewed.

## Validation

- Related unit tests: 35 files, 330 cases passed, including translations, selection gestures and documentation coverage.
- Security suite: 56 files, 781 cases passed; lint guardrails, runtime-command audit and built-output security audit passed. The audit covered 236 runtime commands, including 24 manager-only project commands.
- Browser regression: 80 distinct cases obtained passing results across the initial 27-pass batch and the follow-up 61-pass batch (8 overlaps). The first batch had five failures and stopped early; it is not reported as an all-green batch. Two additional externally provisioned cases were skipped.
- Successful paths include actual secret reads, context-menu keyboard/edge geometry, stale unarchive rejection and restart, attachment round-trips and retry, KeePass history restoration, retained drafts, local transfers, popup filling and lock grants, settings persistence, eight-language large-text controls, and both password/device-key retained-vault upgrades from the published 1.0.106 fixture.
- Lint and type checks passed. The final candidate is rebuilt after the last source change so the committed build identity cannot describe an earlier revision. Final candidate build identity `1452abf24909eede7945` passed its read-only identity check and all 11 menu/navigation/selection/Passkey/upgrade smoke cases. The merged primary workspace passed build/type checks, lint, 331 related unit cases and the same 11 smoke cases; its identity is `fdeb007993bb6a6f72b5` because it also contains the 30 preserved pre-existing edits. Only the isolated candidate blobs are staged for this task.

The isolated fixtures use synthetic local, KeePass, MDBX2 and Bitwarden data. Bitwarden HTTP endpoints are simulated; this does not establish compatibility with every live server or account.

## Failures and limits retained

- Initial typing rejected the wrong section type. It was corrected to the manager Section type.
- The first menu run exposed dismissal during the ordinary unlock refresh; a follow-up check exposed missing return focus after editing. Both were fixed and the previously failing assertions passed.
- Visual inspection caught a narrow-screen selector hiding the wrapper around Passkey capability badges. It was corrected and checked with a visibility/overflow regression at 390px, 320px and 200% text.
- Early attachment tests expected an obsolete 8px radius although the existing attachment surface uses 20px. Only that visual expectation changed; upload/download/replacement/deletion and recovery assertions remain.
- Three old tests launched Chromium directly with long Windows profile paths and failed opening IndexedDB. They now use the shared Edge-aware short-profile launcher; a fourth affected legacy test was updated consistently. No production storage code or data assertions were weakened.
- Native MDBX conflict review and real Apache KeePass recovery require external fixtures/services absent from this run. They are reported as skipped, not passed.
- An intermediate identity check detected that the final gesture/CSS fixes landed after identity generation but before bundling. The final rebuild and read-only identity check passed; the intermediate identity is not committed.
- Reopening the capture profile after rebuilding correctly displayed the extension-reload guard. The capture script was updated to follow that UI before unlocking; it does not bypass the guard.
- Original failure logs, traces and synthetic profiles remain local under the seven-day retention rule. No real user vault, browser profile or account was modified. Firefox, real Android interoperability, physical touch devices and live cloud services are outside this validation.
