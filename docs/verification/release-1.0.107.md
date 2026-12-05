# Extension 1.0.107 release verification

[Release](https://github.com/Monica-Pass/Monica-for-Extension/releases/tag/v1.0.107) · [Bilingual release notes](../releases/Monica-Extension-1.0.107.md) · [CI](https://github.com/Monica-Pass/Monica-for-Extension/actions/runs/47536282815)

The release source is `43c7f4c8d46f0f8c5bc5206e06c660d3780bb3fb`, with build identity `3a6ad64a7472222256d8`. All four version declarations are `1.0.107`. Release verification uses a clean checkout; unrelated work in the development checkout is excluded.

## Browser acceptance

Before final package assembly, Chrome and Edge each passed both retained-vault upgrade scenarios from 1.0.106. The baseline ZIP checksum and all 1,173 unpacked files were verified against the previous release. The tests retain the extension identity and original master password or device key, compare stored fields and attachment bytes, and verify a pre-upgrade Passkey signature against its original public key.

Firefox 155.0.1 passed 11 core groups and 8 UI groups using isolated profiles and synthetic data. Coverage includes encrypted vault and browser MDBX persistence across restart, real inline filling, stale-document rejection, Passkey creation/sign-in and password verification, the current right-click menu, sidebar opening, update states, isolated Native Messaging and native-authenticator handoff/cancellation. Clipboard checks use synthetic memory; the OneDrive check validates the callback allowlist and is not a real account login.

Initial local failures are retained: the documentation index count needed updating; the Firefox UI harness needed its evidence directory created and its selection action changed from direct right-click selection to the current menu's Select action. Data assertions and production authorization checks were retained. These initial failures are not counted as successful runs.

## CI and package provenance

Windows CI passed 139 native tests, 20 Edge core tests and 2 Windows-authenticator integration tests, then packaged and verified the optional Host and installer isolation. The authenticator tests do not establish physical Windows Hello or hardware acceptance.

Linux CI passed 4,920 unit tests, 781 security tests and 202 Chromium browser tests, with 284 platform/fixture-dependent browser skips. These suites overlap and their totals are not added together. Both required CI jobs and the rolling Preview publication succeeded.

The original CI ZIP has verified GitHub build provenance. Final assembly retains 1,167 of the 1,168 CI runtime files byte-for-byte, changes only the Windows helper availability record and adds the same-run Windows setup ZIP. The resulting 1,169 runtime files match the final archive and the files used for acceptance. Two independent Chromium repackages and deterministic Firefox packaging passed. The original CI attestation does not sign the locally assembled final ZIP.

An initial assembly check rejected the Windows checkout's CRLF lockfile hash against the Linux CI LF hash. Comparison with the exact release commit confirmed that only line endings differed; assembly now checks the CI hash against that committed Git blob and separately verifies the local text is equivalent. The failed check is retained.

Final Edge acceptance initially passed 15 of 16 methods. The nearby synchronization test expected obsolete text “等待手机连接”; production has displayed “等待手机就绪” for the waiting stage since 1.0.101. With only that text expectation corrected, the same package passed real pairing, discovery, data synchronization and cancellation in 32.9 seconds. All 16 distinct methods therefore have passing results, but the initial batch was not all green. The correction is committed separately from the release source. Original trace and registry restoration evidence are retained.

Final Chrome passed both retained-vault upgrades (46.4 seconds). The final Firefox package passed all 11 core and 8 UI groups without skips. Edge's settings-page helper download matched the embedded ZIP, and all temporary Native Messaging registrations were restored. Final package hashes were checked again after browser acceptance.

| Public archive | Bytes | SHA-256 |
| --- | ---: | --- |
| `monica-extension-1.0.107.zip` | 14,387,164 | `a1a4de52d82a34f50bae78043b95c12e1f4f00c8d71900ef58861d41107299fb` |
| `monica-extension-1.0.107-firefox-unsigned.xpi` | 14,310,721 | `f4b62d1d028d3dd6e18057039fc862fd352efdb874bb8e57ae1b53da34394256` |
| `monica-mdbx2-host-windows-x64-0.1.6.zip` | 3,923,363 | `8282ce6f6220bd15e2a98589bc20e6a133a57b4312f942a9c2fba550ef1f182c` |

The stable release was published on 2026-12-06 (Asia/Shanghai). The public latest-release endpoint, release tag commit, bilingual notes and all six uploaded asset sizes/digests were verified. Each public download was streamed independently and matched its expected SHA-256. No archive was downloaded a second time to disk.

## Scope

Firefox XPI files are explicitly unsigned and intended for temporary loading; Mozilla signing and browser store publication are outside this release. Validation uses synthetic data and isolated browsers, and does not establish compatibility with every commercial site, real cloud account, hardware authenticator or physical Android device.

Original logs, browser profiles, failed runs and screenshots remain local. Public documentation contains no personal browser data or machine paths.
