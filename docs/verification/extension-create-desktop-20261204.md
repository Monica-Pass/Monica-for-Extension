# Desktop-inspired creation editor

The creation form previously placed basic fields inside several large nested cards and listed every optional section. It now follows the compact desktop editor: header type/favorite controls, a single destination row, title and website, connected credential fields, and an Add content entry. Populated supplemental fields remain visible when editing. API tokens and shared wallet editors use the same hierarchy.

Claude Code's configured default model designed and implemented the frontend. Following the user's selector feedback, the source list became an official M3E floating menu instead of an expanded card inside the form. Opening it does not shift the fields. Round icon backgrounds, concise labels, native selection fallback, dark/light palettes and reduced motion remain supported. No dependency upgrade was needed; the implementation uses @m3e/web 2.6.1.

Behavior review fixed Escape propagation for both menu-item focus and focus retained on a mouse trigger. Editor dialog names now follow the heading without incorporating header controls. Embedded password generation restores focus after Cancel/Use, and menu glyphs fit their boxes with enlarged text. An unavailable source is no longer represented as another source; a user can explicitly select the sole remaining destination. Existing source eligibility and edit restrictions remain in place.

Validation on Windows with isolated synthetic profiles:

- Lint, TypeScript checks, production builds and the candidate source-identity check passed. The relevant unit suite passed 264 tests across 31 files.
- The broad browser run passed 80 of 82 cases. The two failures exposed mouse-trigger Escape handling; after fixing it, all 8 focused final-code cases passed, including both motion preferences, source removal with menu/native fallback, field/metadata preservation and generator focus. The original broad run was not rerun in full and is not represented as an uninterrupted pass.
- The rebuilt main-workspace dist passed all 17 selected editor regressions. These cover save/reopen/cancel/lock, optional fields, grouped passwords, unknown metadata, wallet type drafts, special credentials, API tokens, narrow/enlarged layouts, source selection and focus.
- Both candidate and delivered main dist passed both retained-vault upgrades from the released 1.0.106 package: the original password vault with stored fields, attachments and existing Passkey, and the device-key vault after cold restart.
- Actual extension screenshots cover Monica/Sakura/Nothing in light/dark modes, open destination and Add content menus, 560px/320px layouts and 200% text. The final 13-image main-dist capture reported no page errors. The enlarged destination menu and populated credential-group screenshots were also inspected.

The initial baseline retention check omitted the existing discard confirmation, and early candidate checks ran while Claude's changes were incomplete; their failures were retained and corrected. A smoke batch overlapped candidate rebuilding and was superseded by the broad/final validation above. Prior traces, synthetic profiles and recovery copies remain local. Design drafts, screenshots and private machine paths are excluded from the commit.

Candidate build identity: `11e52b293321d95a6afd`. Main-workspace development dist identity: `4de6819929d6daadaf65`; it additionally preserves the 30 unrelated pre-existing workspace changes. Only the reviewed task's candidate blobs are staged for main. The same extension version remains 1.0.106 and the development changelog is updated.

Encryption, database formats, runtime messages, synchronization and permissions are unchanged. These checks cover synthetic local browser scenarios, not every device or failure mode. No everyday browser profile or user vault was accessed, and no new store release is claimed. The optional actual-Apache recovery test was adapted to the new controls but was not executed in this task.
