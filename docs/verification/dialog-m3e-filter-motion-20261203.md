# M3E dialogs and quick-filter stability — 2026-12-03

## Scope and cause

The filter dialog moved vertically while a quick filter was pressed. On the previous compiled extension, the standard M3E button group's pressed-width animation expanded its internal width to 780.39 px inside 657 px of available space. The wrapped group collapsed from 94 to 44 px, moving the dialog from y=156.5 to y=181.5 and back. Notes, Passkey and Favorites reproduced the same 25 px jump. Reduced motion also reproduced it.

The fix uses official `@m3e/web` 2.6.1 Filter Chips with controlled selection in a native group. Press and selection change local color, icon and corner shape without resizing a shared button group. Filter content is separate from the underlying page's conditional rendering, with the background inert while open. A fixed-height summary prevents selection from changing the header height. Editors use tonal sections, compact filled fields and circular icon backplates. Existing saving, provider selection, draft confirmation and vault storage logic are retained.

Claude Code's configured default model (`claude-opus-5`) produced the local design preview and component changes. After repeated API 429/500 failures, Codex completed the CSS integration from that preview and corrected review findings. No model override or dependency upgrade was needed. Design images, recordings and synthetic browser profiles remain local and are excluded from Git.

## Validation

- `npm run lint`, `npm run check`, the production build and a follow-up lint of adjusted files passed. Icon inventory verified 252 bundled glyphs. No dependency, KDF, storage format or permission change.
- Focused i18n, release-readiness, library and draft-close unit tests: 74 passed; documentation-index coverage: 3 passed.
- Final browser suite: 42/42 passed in 4.3 minutes, using installed Edge and bundled Chromium according to the existing fixtures. Includes screen sizes from 320 to 2560 px, 200% text, native editors and nested sections, actual saves and saved field values, combined database/folder/type/favorite filters, keyboard traversal, focus return, accessibility and immediate lock teardown.
- Both filter-motion cases passed at 1280×900, 1226×442, 720×900 and 360×900 (200% text on the last). Separate Chromium measurements for Notes, Passkey and Favorites showed group height 84→84→84 px and dialog y=129.25→129.25→129.25: zero movement before, during and after press.
- Retained-vault upgrades from the verified published 1.0.106 package into the final development build: installed Edge 2/2 (32.3 s), installed Chrome 2/2 (59.3 s). Cover encrypted existing items, unknown fields, attachments, existing Passkey use, connected-source metadata and cold device-key upgrade. These tests retain the same browser identity and synthetic database through the upgrade.
- Eight final screenshots cover Nothing dark, Monica light/dark and 390 px with 150% text. Desktop and narrow editor/filter views were inspected after their entrance animations completed; no page errors.
- Final compiled build ID: `86ac2fb992a4ae4948c7`, version 1.0.106. This is a development build including pre-existing uncommitted import/Wi-Fi work, not a clean-source release. Those 30 original files are excluded from this task's commit; their bytes are checked against the initial baseline. The generated source build-ID file is restored to its original bytes after verification; the final `dist` is retained.

The first negative test attempt timed out because of an incorrect native-component text locator. It is retained as a harness failure. After switching to accessible roles, both motion modes failed the position assertion with the actual 25 px jump. These are the product regression's negative controls.

The first implementation browser run passed 37 of 42 cases. The official multi-select chip set changed chip roles after their first selected-state update, leaving `aria-checked` on button roles and `aria-orientation` on a group. The final composition gives each official chip its button role before connection and uses a native group, retaining keyboard clicks and selected-state semantics without patching library prototypes. The two motion cases reached and passed all geometry assertions, then failed on the missing initial ARIA state. Two older editor tests also needed to include the existing icon entry and explicitly confirm discarding a dirty draft. Their original failures and traces remain retained.

An initial standalone visual capture timed out on navigation; a fresh isolated run captured all eight views without page errors. Captures wait for the native dialog entrance to finish so intermediate opacity is not treated as the final design.

Final acceptance covers pressed/released geometry, selection, keyboard navigation, focus return, reduced motion, small windows, large text, accessibility, editor values and retained-vault upgrades. All fixtures are synthetic and use isolated profiles. No everyday browser profile or user vault was accessed. Chrome/Edge results do not constitute Firefox or full release certification.
