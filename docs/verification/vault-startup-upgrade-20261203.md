# Vault startup and retained-data upgrade verification

The manager could show “还没有保存的项目” after a failed initial item read even though the background still held the saved item. Startup set `lifecycle` to unlocked before reading the items; the catch stored an authentication error that the unlocked view did not display. An installed Edge regression reproduced this with a populated synthetic vault and a rejected `VAULT_ITEM_SNAPSHOT`. The background independently returned the retained item. The initial regression failed on the visible empty-vault message.

The manager now publishes the unlocked view after the initial item, provider and policy reads succeed. Failure clears the partial UI snapshot, shows the error and offers Retry without a creation or password-recovery form. A transport failure during authentication uses the same retry state. Retry checks status again; it does not replay authentication or restore a backup.

Two additional failing unit cases reproduced unbounded `RUNTIME_INFO` and `VAULT_STATUS` promises. Both startup reads now have a 15-second per-attempt deadline. A timed-out shared probe is released, and its late response cannot authorize a later password command. Explicit missing-receiver retries retain their existing limits. No storage, encryption, KDF, migration, permission or build-compatibility checks were weakened. A UI deadline cannot cancel an operation already running in the background.

## Published-package upgrades

Every file in both reused baseline directories was compared with its verified published ZIP: 1,165 files for 1.0.105 and 1,173 for 1.0.106. ZIP SHA-256 values:

- 1.0.105: `3c5b2e51d1d380a48f87909f74e64250df7b903e794bc8e4f91934c04b828292`
- 1.0.106: `97fe02b994b37e84c1bd0dce430924cc1d68eeade5b5e1a752bb0a04f72ba465`

The target was the current local development `dist`, build `646db46ae67897b15de5`, including pre-existing local import/Wi-Fi changes. Each entry passed both the rich master-password vault and device-key vault scenarios:

| Browser | Previous package | Result |
| --- | --- | --- |
| Installed Chrome | 1.0.105 | 2 passed |
| Installed Edge | 1.0.105 | 2 passed |
| Installed Chrome | published 1.0.106 | 2 passed |
| Installed Edge | published 1.0.106 | 2 passed |

The rich scenario creates and exports a synthetic vault in the old runtime, then replaces extension files while its old worker is running. It checks the reload guard, unchanged ciphertext before unlock and after a wrong password, and all fields of the old exported state except its modification timestamp. The 18 items span 10 kinds and include protected/duplicate fields, history, archived/deleted items, unknown payloads and attachment bytes. Provider configuration and folder metadata are retained. The current UI displays the retained note. Relocating the unpacked directory under the same extension ID, cold reopening and saving a new item preserve the existing content. A pre-upgrade Passkey signs a challenge verified with its original public key and increments its counter from 41 to 42. The device-key scenario preserves both items and the original key across upgrade and cold restart. No post-upgrade restore occurs.

## Failure and regression coverage

- Runtime client: 37 unit cases passed, including the two new cases that failed before the fix, late compatibility responses, version/build mismatch and no password/write replay.
- Security command: 776 security unit cases, 14 lint-guardrail cases, 29 runtime-command audit cases, build and distribution security audit passed. These suites are reported separately.
- Installed Edge: 10 startup/upgrade/UI cases passed, covering a rejected item read, pending version/status requests, successful explicit retry, missing receivers, older background routes, optional Windows Hello delay and immediate lock-time removal of sensitive UI.
- A subsequent Edge batch passed real record-storage compatibility, an actual message listener keeping its response port open, and interrupted migration. Record-storage coverage includes failed activation/KDF migration, aborted commits, corruption rejection, original-byte retention, unknown fields, attachments and cold reopening, plus measurements at 1,000 and 5,000 records.
- Bundled Chromium passed the four manager startup cases and interrupted migration: 5 passed. Lint, type checks, localization and documentation-index checks passed.

The interruption regression closes the isolated browser after encrypted records are durably staged but before activation. On cold start the legacy envelope is byte-identical; unlocking completes migration with all 70 original items and retains the exact original ciphertext as a recovery copy. This is controlled browser closure at an injected barrier, not physical power loss.

The manager and interruption tests use bundled Chromium by default so ordinary Linux browser CI can run them; the existing environment switch selects installed Edge. `retained-vault-upgrade.spec.ts` requires `MONICA_UPDATE_STABLE_DIR`, `MONICA_UPGRADE_BASE_VERSION` and a verified package. `MONICA_UPGRADE_TARGET` selects the current build; `MONICA_UPGRADE_EVIDENCE_ROOT` keeps fixtures on the evidence drive. Installed Chrome acceptance additionally uses `MONICA_RICH_CHROME` and `MONICA_RICH_CHROME_PROFILE` with a dedicated test profile. Missing baseline packages cause an explicit skip and are not upgrade evidence.

## Limits

This reproduces a false empty-vault UI, not a confirmed deletion of the reporting user's records. The user's vault was not decrypted or modified. Private recovery material, raw failures, browser profiles and machine details remain local and are excluded from Git. The published-package matrix covers synthetic Chrome/Edge vaults, not every historical version, Firefox upgrade, hardware failure, browser-managed data removal or real remote provider. No test matrix establishes an absolute guarantee against data loss. The regression gates prevent the demonstrated read failure from being reported as an empty vault and verify the tested upgrade paths preserve their data.
