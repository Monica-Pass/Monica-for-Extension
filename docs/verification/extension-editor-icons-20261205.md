# Editor icon redesign

Date: 2026-12-05. Development version 1.0.106, no version bump or release tag.

The password editor header, storage selector, add-content picker and related creation/content editors now share local SVG icons. Passwords use a lock, the local vault uses a safe, and API keys, tokens, GPG keys, SSH keys and independent copies have distinct shapes. Icons use a consistent stroke and subtle fill with compact rounded-square backgrounds. Colors follow the current theme, including the monochrome palette; icons remain fixed in size when text is enlarged. Decorative icons are hidden from assistive technology, while existing control labels, keyboard handling and focus restoration remain intact. No new dependencies, network resources, user-facing strings, permissions or storage behavior were added.

A fresh Claude Code session designed and implemented the change from the two supplied screenshots, reviewed component previews and exited normally. The shared M3eIconBadge and unrelated page icons remain as before.

## Verification

- Final candidate source/build identity: `a330bc4e7fbe7c15fa5f`. Production build, TypeScript checks and bundled icon verification passed. Full lint passed; modified files were checked again after the final visual adjustments.
- 75 UI/localization/release/docs/helper unit tests passed before the verification document was added. Documentation coverage was checked again afterwards.
- The initial real Windows Edge batch passed 16/17 cases. The generator keyboard test still assumed advanced symbol controls were always expanded; it now opens the existing panel before editing and after reload. Its result-length, symbol and persistence assertions are unchanged, and it passed on the final build.
- Final build checks passed the supplemental-field editor, storage selection including nonempty SVG size/alignment checks, API/wallet draft retention, generator keyboard handling and both wallet-creation paths. A wallet ordering case initially read immediately after asynchronous editor opening and saw no rows. Waiting for the actual editor to be visible fixes the test timing; the original order, secret, persistence and cancellation assertions remain intact and the whole case passed independently. Both failed runs and their traces are retained locally.
- Across these batches, all 20 distinct browser cases obtained passing results. This is not a claim that the first batch was entirely green. The final visual refinements changed only SVG geometry and color contrast; the final-build targeted run covered seven cases, six together and the ordering case independently.
- Captured 31 actual final extension views across Monica, Sakura and Nothing light/dark themes, open type/storage menus, add-content lists, 320px width and 200% text. Capture assertions found no horizontal overflow in the tested forms/dialogs and no page errors. Representative normal, dark, narrow and enlarged screenshots were visually inspected. Before/initial/final screenshots remain local and are not committed.

Scope: installed Windows Edge, isolated profiles and synthetic local/MDBX vaults. No user vault or daily browser profile, live cloud-provider acceptance, Firefox runtime, store publication or new retained-vault upgrade run was performed. Existing user changes in the primary checkout are preserved, and only this task's validated candidate is committed.
