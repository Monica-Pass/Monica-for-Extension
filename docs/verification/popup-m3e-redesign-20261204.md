# Toolbar popup redesign — 2026-12-04

The toolbar popup now uses a compact brand and vault-status header, deduplicated site context, a shorter unlock card, grouped M3E account lists and a footer with manager/side-panel actions. Unlock, locked-fill and Passkey details expand on demand. Icons retain circular backgrounds; motion honors reduced-motion preferences. Windows Hello continues to open the manager.

Claude Code's configured default model produced the design and frontend implementation. Review retained the original website/frame authorization, fill/copy separation, pagination, stale-response checks and vault lifecycle. No encryption, storage format, permissions or background commands changed. Seven non-Chinese catalogs include the new labels.

## Review corrections

- An unavailable page scan does not prove that a page is browser-internal. Its subtitle now says that autofill is unavailable.
- Restored the shared button/icon-button size tokens after the existing readiness test caught a mismatch; the assertion was preserved.
- The actual browser action surface measured 400 × 510 CSS pixels while its established intrinsic shell remained 600 pixels high. Removed automatic footer spacing and expanding state cards, so default locked actions remain visible without scrolling. Added actual first-viewport action visibility assertions to the production popup probe.
- The official icon button manages `aria-pressed` itself. The password reveal control now uses its controlled `toggle`/`selected` API, and a browser regression checks both states, clearing, successful unlock, relocking and that helper buttons never submit a password.
- An existing wallet regression asserted CREDIT without selecting it, although the baseline editor defaults to DEBIT. Added the real CREDIT selection and retained the complete stored-field assertion. No wallet production behavior changed.

## Validation

- Lint and TypeScript checks passed. The first selected unit run passed 154/155 checks; after the icon-token correction, all 16 readiness checks passed. The remaining 139 checks covered localization, popup/autofill helpers, UI utilities, vault service and sender policy.
- The first 41-case browser batch passed 39 cases. The two failures were the reveal button's missing accessible pressed state and the wallet fixture described above; original failures and traces were retained. The final 24-case layout, accessibility, wallet, reveal and Windows Hello batch passed completely (2.1 minutes).
- The actual Chromium action popup probe passed, including initial dimensions, visible locked-state actions, 200% text, six additional offline languages, account search, pointer/keyboard copying, filling and unsupported-page fallback. A first attempt at the new assertion queried a non-reflected `type` attribute; the selector was corrected to the rendered button, without removing the visibility check.
- Two isolated Edge upgrades from the published 1.0.106 package passed: password-protected vaults retained stored fields, attachments, provider metadata and existing Passkeys; device-key vaults retained their key and records after a cold upgrade.
- Thirty real Chromium component captures cover first run, empty/error/loading/reload states, matching/search/wallet/Passkey lists, locked grants, 320-pixel short windows, 150–200% text, and Monica/Nothing/Sakura light and dark themes. No page errors or horizontal document overflow were observed. Loading/error screenshots inject only startup responses; they do not prove real network-failure timing.
- Source build identity, bundled icon inventory and packaged security audit passed. All validation uses synthetic data and isolated browser profiles. No personal browser or user vault was changed.

- Delivery rehearsal: the main workspace dist was rebuilt, its actual action-popup probe passed, all 11 lock/reveal/search regressions passed, and both retained-vault upgrades passed again. Existing unrelated local changes were preserved; only the isolated, validated popup candidate is staged for Git. The local development build and committed candidate therefore have separate verified build identities.

Design sketches, screenshots, profiles, failure traces and raw results remain local. This is development UI validation, not a release, Firefox/OEM acceptance or a guarantee against every storage failure.
