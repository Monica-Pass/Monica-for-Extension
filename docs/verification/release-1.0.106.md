# Extension 1.0.106 · Hanekawa Tsubasa

[GitHub Release](https://github.com/Monica-Pass/Monica-for-Extension/releases/tag/v1.0.106) · [中英文发行说明](../releases/Monica-Extension-1.0.106.md) · [CI](https://github.com/Monica-Pass/Monica-for-Extension/actions/runs/46266194936)

The published Chromium ZIP, its embedded source record, and tag `v1.0.106` identify commit `997a14c15dcc3c6ce7f3218f28cc786eb0c88de5` (build `8842f22632fecb17dd44`). The later change to the upgrade test only waits for the old vault migration; it did not change the released extension. The Android compatibility notice was added to the live release and its documentation.

## Upgrade from the previous release

Both installed Chrome and Edge opened checksum-verified 1.0.105 files with a populated synthetic vault and upgraded to the final 1.0.106 files. Under the same extension ID, the original master password unlocked the vault after overwrite and relocation. The tests compared 18 items across 10 kinds, including protected and duplicate fields, history, attachment bytes, and provider settings. A new save preserved the older records, and a pre-upgrade passkey signed a challenge verified with its original public key. A separate device-key vault survived the upgrade and a cold restart in both browsers. Nothing was restored from backup after the upgrade.

The first final Edge batch passed 17 of 18. Its failure compared the encrypted primary before and after the old version completed a v1-to-v2 migration. Inspection of that failed profile found the **exact old ciphertext** in the v1 recovery copy. A fixture that waits for migration before recording the fingerprint passed three times, then passed again against the same package just before publication. Browser MDBX also reopened its old vault and pending queue; the initial Native Host fixture did not start without its executable path, then passed with the release Host explicitly selected.

## Passkeys and Android

Edge passed the WebAuthn JSON registration and relying-party-verified sign-in scenarios with a warm worker, a cold worker, an extension reload and browser MDBX. The Wi-Fi setup download obtained through the settings page had the same SHA-256 as the helper embedded in the ZIP.

The original Android 1.0.332 receiver rejected a valid wire counter of zero. Using the patched Android receiver on MuMu (API 35, x86_64, F-Droid test build), the final browser runtime completed three two-way exchanges and repeated the three-round test before publication. Password edits and protected fields survived; Android used the transferred passkey to sign and verified the signature. The production sync protocol ran through ADB-forwarded connections with synthetic data. This did not test physical Wi-Fi discovery, real accounts, hardware biometrics or commercial sites.

## Package and publication

Linux and Windows CI passed on the tagged commit. Linux reported 4,843 unit tests, 776 security tests and 170 passing Chromium tests (279 platform/fixture-dependent skips); these suites overlap and are not added together. The original CI ZIP had verified GitHub build provenance. The final Windows-capable extension reused 1,166 distribution files unchanged, updated the helper availability flag and added the Windows Wi-Fi helper from the same CI run. Two independent repackages were byte-identical. The original CI attestation is not a signature over this final assembled ZIP.

| Public ZIP | Bytes | SHA-256 |
| --- | ---: | --- |
| `monica-extension-1.0.106.zip` | 14,298,226 | `97fe02b994b37e84c1bd0dce430924cc1d68eeade5b5e1a752bb0a04f72ba465` |
| `monica-mdbx2-host-windows-x64-0.1.6.zip` (optional) | 3,923,366 | `9d94e1dbd7fe0cfc7cc65dead441db5b327308b845b39114d4b7f7a417e75436` |

The tagged browser engine locks Rust `zip` at 9.0.5. The optional Windows Host, also supplied through the Wi-Fi setup download, still locks it at 2.4.2. Dependabot reports three open alerts on that Host dependency (one critical, one high and one medium). See the [earlier scope review](zip-advisory-scope-20261104.md). The successful CI and upgrade checks do not clear these alerts or establish that a particular vulnerability is reachable in the Host.

All 1,173 final ZIP entries matched the unpacked files, and the 1,168 runtime files used by the browser tests matched the archive. The 1,165 files in the old unpacked baseline matched the original 1.0.105 ZIP. Before and after publication we checked the names, sizes and SHA-256 of the two ZIPs and their two checksum files against GitHub. The release is public, stable, and was returned by the latest-release endpoint. Firefox signing and browser store submissions were outside this GitHub release.
