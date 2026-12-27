# Security Policy

## Supported versions

Security fixes are applied to the latest commit on the `main` branch and the latest published extension release. Older development snapshots are not supported.

## Reporting a vulnerability

Please report vulnerabilities privately through [GitHub Security Advisories](https://github.com/Monica-Pass/Monica-for-Extension/security/advisories/new). Do not open a public issue containing passwords, tokens, private keys, proof-of-concept secrets or unpatched vulnerability details.

Include, when possible:

- affected commit or extension version;
- Chrome/Edge version and operating system;
- reproduction steps and expected security boundary;
- impact, affected data and whether user interaction is required;
- a minimal proof of concept with all real secrets removed.

Maintainers target acknowledgement within 72 hours, an initial severity assessment within seven days, and coordinated disclosure after a fix is available. Critical issues that expose vault plaintext, provider tokens or private keys receive release priority. These are best-effort open-source targets, not a paid service-level agreement.

Please allow up to 90 days for coordinated remediation before public disclosure unless active exploitation or an immediate user-safety need requires a shorter timeline. Maintainers will credit reporters who request attribution.

## Research safe harbor

Good-faith research that follows this policy, avoids privacy violations and service disruption, uses only accounts/data the researcher controls, and provides reasonable time to remediate is considered authorized by the project maintainers. The project will not recommend legal action solely for accidental, good-faith violations that are promptly reported and stopped.

This safe harbor cannot authorize testing against third-party WebDAV/Bitwarden services, browser stores, GitHub, or infrastructure the Monica project does not own.

## Security boundaries

Vault startup checks the primary record, activation flag, residual rows and a separate initialization marker. New vault creation repeats the check in its write transaction. Only the manager may inspect recovery metadata or confirm recovery. Recovered checkpoints require authenticated decryption and any bound Windows Hello verification. Recovery retains the damaged generation in the same transaction and pauses external providers. A missing-store acknowledgement is accepted only for an empty store.

The optional directory mirror requires the authenticated export flow, a password-derived backup key and explicit folder access. The extension stores the wrapped key and directory handle in extension-origin IndexedDB. Writes compare the previous ciphertext digest, stage changes with a writable stream, recheck the session before close and verify the published bytes. The browser working copy is authoritative. Changes made by other applications require review. Directory saves resume on unlock or an alarm, subject to permission and key availability.

Both content scripts exclude Cloudflare challenge documents at registration. On a mixed login page, widget identifiers and frame URLs keep verification controls out of credential capture, picker snapshots and fill targets. Verification focus suspends filling. Widget metadata can only restrict these operations and grants no access to vault data.

Setup, password unlock and Windows Hello unlock messages return only a success flag. The background can reuse authenticated records for the first snapshot while the session ID, key, expiry and encrypted vault head still validate. Session invalidation clears the in-memory snapshot and indexes.

Queue and conflict reads copy only the requested projection from an authenticated vault. Site matches are updated after the encrypted transaction commits. Structural changes, changed OTP bindings or a failed index update invalidate the derived index. Manual Bitwarden sync can reuse verified decryptions while automatic sync is off. The cache stays in worker memory and is invalidated with the unlocked snapshot. Concurrent detail reads share refreshes only within a single account and token generation.

Manager snapshots require an unlocked vault and a trusted manager page. Each read copies only the items and locked-autofill IDs. The popup uses separate summaries. Optional query failures can leave valid matches visible, but locking or losing the runtime invalidates pending results. A failed refresh after a confirmed write may retry the read only.

The manager reuses a saved row only when the full snapshot record matches it. An equal timestamp alone cannot suppress a background change. Batch actions validate every selected anchor and expand each explicit password group within its provider and database scope, including archived members but excluding deleted ones.

CSV import checks each row against the header width before mapping login, OTP or note fields. It skips mismatched rows to avoid shifting a secret into a visible field. A login without a name uses its first URL as the title.

A new KeePass group can store a default Auto-Type sequence. The extension validates it as XML text, includes a nonempty sequence in the operation identity, and saves it in the KDBX group. The extension never executes this sequence. Empty sequences use the existing receipt format so older requests can be retried safely.

Wallet transfers require each referenced attachment name to resolve uniquely on its owner. Embedded copies also check the plaintext size and SHA-256 digest against their asset manifest. A failed check preserves the source. After an automatic MDBX merge, pending local changes can trigger one extra upload attempt per poll while the vault is unlocked and visible. Conflicts or blocked streams prevent that follow-up.

Steam confirmation details are parsed offline as text. A batch requires review and explicit approval or rejection. The background rechecks each selected confirmation against the live list and verifies the account revision and unlock session before sending the decision. Processing stops at the first uncertain result. Remembering a login device is opt-in.

Steam Community requests temporarily replace the required cookies under a per-store lock and attempt restoration even on failure. Refreshed sessions are written back only to the original TOTP record after a revision check. Login projections, including Bitwarden entries, stay read-only during refresh. maFile imports ignore zero-account placeholders and reject conflicting identities, mismatched keys or loss of existing session tokens before changing the draft.

Site suggestion reads select matching active logins before copying them from the vault. Locked reads only consider the existing per-item grants. A partial popup scan may use the top document only. Late frame replies cannot redirect a selection. Delivery still checks the target document, origin, field policy and current authorization. Sync and session status responses from a previous unlock cannot repopulate the locked view.

- Full vault reads, Provider credentials, tokens and Passkey private keys are restricted to trusted extension pages/background code.
- Content Scripts can scan fields and receive only a user-selected fill payload; they cannot list the vault.
- WebDAV and Bitwarden are user-selected external services. Reports about those services themselves should be sent to their operators unless Monica mishandles the protocol or data.
- WebDAV conditional replacements require a single valid strong ETag. Legacy unquoted tokens are normalized for interoperability, while weak, wildcard, and malformed validators cannot authorize replacement. Backup and KeePass reads can compare weak and strong validators for the same entity.
- The Monica Cloud v1 client is internal and has no runtime connection or credential persistence. It uses HTTPS except on loopback, disallows redirects and browser credentials, bounds response sizes and Argon2id work, and discards stale authenticated results after login or logout changes the session. Ambiguous network failures do not trigger automatic write retries.
- The internal Monica Cloud v1 item codec preserves unknown types with their matching source records. Device-bound Passkeys cannot populate the local private key or emit key material when encoded. A valid Passkey counter is retained when a local edit supplies an older value.
- Plain JSON exports contain secrets by design and require an explicit user export action. Newly saved WebDAV providers require an Android backup encryption password.

## In scope

- vault encryption, lock/session lifecycle and backup/restore integrity;
- extension-page, content-script, main-world and background message boundaries;
- autofill, password-save and Passkey origin/RP validation;
- WebDAV and Bitwarden credential handling, parsing and synchronization;
- release packages, SBOM/license inventory, build workflows and secret leakage;
- denial of service caused by provider responses or backup archives within realistic browser limits.

Reports about social engineering without a Monica control bypass, unavailable third-party services, theoretical attacks requiring an already-compromised OS/browser profile, and automated scanner output without a reproducible impact may be closed as out of scope.

## Release verification

Official source builds use the exact Node/npm versions in `package.json`, a locked dependency install, immutable GitHub Action SHAs, security tests and deterministic packaging. Release ZIPs include:

- `RELEASE-METADATA.json` with per-file SHA-256 inventory;
- `SBOM.cdx.json`;
- `THIRD-PARTY-LICENSES.json`;
- `SECURITY-EVIDENCE.json`;
- an external `.sha256` checksum and, for public push builds, a GitHub build-provenance attestation.

Run `npm run release:check` from a clean tracked worktree to reproduce and verify the package.

CodeQL uses the `security-extended` query suite. While this repository is private without GitHub Advanced Security, the workflow retains SARIF as a downloadable build artifact instead of claiming Security-tab publication; public repositories and private repositories with Advanced Security upload results normally. GitHub-hosted provenance persistence and OpenSSF Scorecard evidence are available only after the repository is public or the organization plan supports the corresponding feature; the private build still publishes deterministic package metadata, hashes and embedded security evidence.

Repository Actions are restricted to GitHub-owned actions plus explicitly approved TruffleHog/OpenSSF actions, and the platform requires immutable SHA references. Dependabot vulnerability alerts and web commit sign-off are enabled. Current private-plan limits prevent enforcing Ruleset/main-branch protection and native Secret Scanning; current commits do not yet form a verifiable signature chain. These are known operational limitations for an eventual public release, not completed controls.

The full engineering threat model is in [`docs/SECURITY_ARCHITECTURE.md`](docs/SECURITY_ARCHITECTURE.md). Independent third-party audit completion will be reported there only after an actual report exists.

General support and non-sensitive bugs belong in [GitHub Issues](https://github.com/Monica-Pass/Monica-for-Extension/issues).
