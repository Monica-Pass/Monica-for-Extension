# Bitwarden partial-read recovery and identity cache

Date: 2026-12-08. Base: 343bf69d1371ac6c179c4666b6357e2938752304. Unreleased follow-up; no version bump or stable release.

## Defects and correction

An unreadable Cipher retained the local item, but without a conflict or acknowledgement the generic snapshot merge could remove its queued edit. That comparison detects edits made during sync; it does not prove a pre-sync edit was uploaded. A prepared orphan could silently lose its retry, and an attempted orphan blocked the next sync. The Bitwarden coordinator now defers every pending mutation not explicitly acknowledged by the provider, preserving its receipt and local content. Previously committed receipts are revalidated by the provider instead of being forced into adoption when their remote record is unreadable.

When /sync omitted a valid Profile.Id, writes could resolve /accounts/profile and use encryptedFor correctly but omit that ID from the saved account patch. All patch paths now preserve the validated resolved/cached identity. Valid sync profile IDs retain precedence; invalid strings are not cached. No eager profile request is introduced for read-only sync. Account/lock/cancellation guards and authenticated-profile email checks remain active.

Warnings and unreadable/unsupported counts remain visible; unrelated readable writes can complete. No unreadable item is reclassified as a remote deletion. Encryption, receipt format, revision checks and existing conflict choices are unchanged.

## Regression coverage

- Prepared updates: corrupt ciphertext, missing organization key and unsupported type, each alongside a successful unrelated update, repeated read failure, encrypted vault reopen and eventual upload.
- Attempted updates: response loss before/after simulated server commit, subsequent unreadable reads and restart; confirmed writes are reconciled without another PUT.
- Queued delete: no delete request while unreadable, then one confirmed delete after recovery. Removing one FIDO2 child explicitly acknowledges its absence in the successfully decoded update response; lost-response recovery requires a readable parent without that child. A restored child remains a conflict, with sibling counters and parent login fields retained.
- Committed receipt: interrupted local adoption, unreadable retry retains queue/receipt with a conflict, readable retry clears them without another PUT.
- Read-only sync preserves pending edits. Empty-vault guards retain the queue and cached identity.
- Missing, blank, whitespace/control, overlength and malformed IDs use a valid profile fallback; repeated sync and later writes reuse its encrypted cache. Valid new sync IDs replace cached metadata. Invalid fallback identity/email is rejected; lock, cancellation and account changes prevent late adoption.
- Real installed Edge, synthetic local HTTP server and production IndexedDB vault/coordinator/provider: prepared and attempted writes survive two full browser restarts; a later edit succeeds after disabling the profile fallback endpoint. These are production-module/storage tests, not extension UI or real cloud-account acceptance.

## Validation

Final source build identity: `0cee133b1c0d3d66b873`.

| Check | Result |
| --- | --- |
| Full Vitest suite | 4,967 tests / 385 files passed, 262.73 seconds |
| Focused recovery/counter suites | 67 passed; 25 added cases in this task |
| Bitwarden provider tests | 708 passed in the focused run; included in the final full suite |
| Official/Vaultwarden contract profiles | Both passed using synthetic responses |
| Security pipeline | 790 tests / 57 files; 14 guardrail and 32 runtime audit checks passed; extension build and security audit passed |
| Type checking / lint / build identity / whitespace | Passed |
| Installed Edge storage tests | 3 passed, 20.4 seconds: two partial-sync restart cases and the existing rejected-create deletion guard |

Initial probe baseline had three expected failures and one unaffected-item pass; the four original probes pass after correction. The first new unit batch had six fixture failures (network TypeError retries and an incorrect expected encryptedFor value for invalid IDs); fixtures were corrected to model an unreadable successful HTTP response and assert the validated identity. Failure logs remain in local task evidence. Production code was not weakened to satisfy them. The first full suite then exposed an implicit acknowledgement in single-Passkey deletion (1 failure, 4,963 passes): the server update succeeded but strict acknowledgement retained the queue. The provider now explicitly acknowledges that removed child, with additional lost-response/unreadable/restored-child regressions; the original queue-empty assertion remains unchanged.

## Recovery limits

This prevents new queue loss. It does not automatically reconstruct an already missing queue entry or replay an orphan attempted receipt from older versions: the original mutation may no longer be provable, so the existing safe stop remains. Preserve encrypted recovery materials and compare the affected local/remote item before any explicit reconciliation. No user database, real token or real service was accessed, reset or repaired during validation. No new Firefox runtime, native-host or Android acceptance is claimed.
