# Manual account selection and original-form autofill

Date: 2026-12-05. Development changes on 1.0.106; no version bump or release tag.

## User behavior

The unlocked inline field menu now offers **选择其他账号 / Choose another account**. A dedicated extension window lists every available login in pages of 20 and searches titles, usernames, websites and Android credential labels. Selecting a compact row and pressing Fill writes to the original field's form, including when no account matches that website. Passwords and private notes are absent from the chooser summaries.

The window shows the destination origin and, for an embedded cross-origin form, its outer page. **同时关联此网站 / Also link this website** is unchecked initially. After successful filling it appends only the destination origin, preserving prior URLs and account data through the existing revision-checked encrypted write. A failed association reports partial success and never repeats the fill.

## Authorization and lifecycle

The two-minute one-shot request is bound to the actual browser-created picker window/tab, source tab/window, frame and top-level document, exact URL, field signature and unlock session. A trusted inline interaction is required to retain the original DOM target. Navigation, tab changes, cancellation, replaced controls, changed field values/semantics, changed form destinations, session changes and disabled inline autofill reject the request. Both frame and outer page must pass the existing secure-origin and exclusion policy. Ordinary site-matched and locked-grant autofill retain their existing restrictions.

The UI validates every 15 seconds without reloading the list or renewing the deadline. This allows normal decision time across Chromium's idle worker interval; an actual worker restart still invalidates the request. Session changes immediately clear summaries, including during filling, and revision checks discard late responses. OTP-only fields receive only OTP, and HOTP consumption follows acknowledged delivery.

## Verification

Final redesigned Edge runs: all 6 manual-picker cases and the device-key upgrade passed. The full retained-vault upgrade first timed out while closing the isolated browser after data checks; the original trace is retained. On the final build it passed independently in 32.8s without changing the test, together with the no-match/idle/wide-footer case (2/2 in 1.3m). A one-line wide-layout min-height correction keeps the whole action footer inside the viewport. Final primary source checks and 61 unit tests also passed; its source identity including existing unrelated edits is `6311cb3de060007686ce` (source check only, no final C-drive rebuild).

Final redesigned source build identity: `709f4a8cadf492701af7`. The earlier functional candidate (`de20aa1003f4e61b656c`) and primary workspace including unrelated edits (`c3345e1ada9001a26a2e`) also passed builds, type checks and output audits. The final redesign is built and tested in the reused D checkout; C free space later fell below 15 GiB, so no further primary build or large copy is started there.

- Before the visual redesign, chooser layout build: **6/6 passed**. Merged primary workspace: **8/8 passed**, including the same 6 chooser cases and 2 retained-vault upgrades; 60 UI/i18n/release/docs tests and full lint also passed. Original dirty files were preserved, with candidate blobs staged independently.
- Complete Edge regression: **25/25 passed** (4.1 minutes): 12 inline, 4 locked-autofill, 6 manual-picker, 1 popup-design and 2 retained-vault-upgrade cases. Upgrade checks retain original passwords/device keys, fields, attachments, Passkeys and configured sources.
- Security unit suite: 781 tests across 56 files passed. Related final runtime/content tests: 62 across 4 files passed. UI/i18n/release tests: 57 across 3 files passed.
- Runtime command audit: 32 tests passed; 241 commands across 19 modules. Lifecycle listener removal has negative coverage. Dist security audit passed.
- Guardrail audit: 14 tests passed serially. The first concurrent lint/audit attempt collided with the shared fixture sweep; its original failure is retained. Serial lint passed without changing guardrail rules.
- Real installed Windows Edge with isolated profiles and synthetic vaults exercises no-match search/pagination, original-form filling without URL changes, explicit association and subsequent recommendations, Android multi-password selection, keyboard use, 320px dark/200% text, cancellation, form replacement, manager impersonation, lock/reunlock revocation, delayed fill responses and cross-origin frames. The decision-time case waits beyond the ordinary 30-second MV3 idle interval.
- The final UI was redesigned by a fresh Claude Code session after user feedback: a compact destination strip, native search input, continuous 52px account rows, a proportionate action footer and a centered 540px layout in wide windows. Narrow windows use natural page scrolling; email/domain wrapping follows punctuation. Loading uses skeleton rows with one status label. No new translations or permissions were needed. Formal bundled icons are used throughout.
- Claude checked light/dark, narrow/200% text, wide iframe, loading, error and monochrome previews. Final parent verification uses real installed Edge, separately captures normal/wide/narrow/large-text views, and waits for search completion before frame screenshots. UI/i18n/release/docs unit checks: 61 passed after redesign; full lint and type/icon checks passed.

Early browser failures were fixture issues and remain documented: the initial “unmatched” domains shared a registrable parent and produced ordinary recommendations; pagination initially ignored four project members; a form mutation happened before the asynchronous search completed; and one inherited project URI matched the iframe host. Fixtures now use independent origins, count all rows and wait for selection before mutation. Assertions still require actual field values and preserved stored data.

Scope: synthetic local vaults in Windows Edge. No user vault/profile was accessed; no real remote provider write, Firefox runtime, physical device or store release was performed. Provider association reuses existing write/recovery behavior but this task does not claim live Bitwarden/KeePass/MDBX server acceptance.
