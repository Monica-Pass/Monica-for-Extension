# Bitwarden conflict and transfer follow-up

This unreleased extension fix follows the encryptedFor/uriChecksum protocol update. Android and the stable release version are unchanged.

## Data boundary

A missing remote snapshot in a conflict does not prove remote deletion. Bitwarden sync now records the observed missing remote identity; confirmed empty-vault handling and authenticated project-restoration readback provide the same evidence. Both the manager projection and the vault resolution boundary check it against the original conflict and current item's provider reference, and reject deletion while a create mutation or receipt remains. A rejected decision leaves the item, conflict, encrypted receipt and mutation queue intact. Other providers keep their existing behavior.

Old conflicts without evidence are retained. Ordinary old conflicts can acquire evidence through a new sync; explicit recovery conflicts continue to require an explicit local decision. A user may still choose to keep and retry an uncertain create; this authorizes a fresh attempt and can create a duplicate if the previous request actually committed. Automatic synchronization does not repeat such creates.

The conflict card offers remote deletion only when this evidence is current. Unknown outcomes are described as unconfirmed, with the browser version preserved. Content conflicts still offer the available remote version. Summaries expose only the existing title fields and a boolean, not the remote identity, secrets or receipts. The new messages cover all eight supported languages.

## Transfer boundary

New full-Cipher transfer plans decrypt each non-null URI and compute SHA-256 over its exact UTF-8 bytes, Base64-encode that digest and encrypt it under the newly generated target Cipher key. This occurs before plan hashing and persistence, because a per-Cipher key enables URI-checksum validation in official clients. Duplicate URI rows, match rules, casing normalization and unknown fields retain their existing preservation rules; malformed, ambiguous or unreadable URI data stops preparation.

Remote writes still send the persisted payload. Attempted plans and their verification hashes are not migrated or relaxed; new checksums are included in strict readback verification. Existing plans may therefore retain their earlier lack of checksums. Raw folder moves and preservation copies that retain the original key are outside the checksum repair scope. The release notes now state this distinction.

## Validation

Validated on 2026-12-08 with source build identity `3661eaf53cef54ed2144`:

- Complete Vitest suite: 384 files, 4,942 tests passed. Focused Bitwarden run: 44 files, 686 tests passed. The local official-style and Vaultwarden-style contract servers both passed.
- Security command: 790 tests, 14 source guardrail checks, 32 runtime-command checks, extension build and output security audit passed. Type checks, lint, localization, documentation index and build identity checks passed.
- Real Edge with synthetic HTTP and IndexedDB: rejected create survived another sync and two complete browser restarts with one POST, unchanged item/conflict/receipt/queue and rejected deletion. Full-Cipher migration survived response loss, IndexedDB abort and two restarts while generating verifiable checksums for previously checksum-free URIs; attachment and Passkey assertions also passed.
- Real Chromium extension page at 375px and 200% font size: unconfirmed conflicts had no deletion action, confirmed deletion remained available, and existing version-selection, empty-vault retry, keyboard focus and secret-redaction checks passed. The resulting conflict screenshot was inspected locally.
- The three original review probes now pass. A separate compatibility probe generated a plan with the pre-fix implementation and verified it unchanged with the new implementation, including its original hash and absent checksum.

The first security run exposed the legitimate project-restoration deletion path; its authenticated readback now records the missing child identity, and the full security run passed afterward. Early new-test runs also exposed fixture issues (empty-vault confirmation branch, immutable item routing, receipt timestamp, browser bundler alias and missing test URI); these were corrected without weakening production checks. Original failure logs and browser traces are retained locally.

All fixtures are synthetic; no user vault or real Bitwarden/Vaultwarden account was accessed. Protocol interoperability uses local contract servers and does not establish behavior of every deployed server or official-client UI. Firefox and a new official release were not part of this validation.
