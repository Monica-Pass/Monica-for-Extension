# Bitwarden SDK compatibility fixtures

These public synthetic vectors are copyright Bitwarden Inc. and used under [GPL-3.0](https://github.com/bitwarden/sdk-internal/blob/29f91beeaebfce2ca8f9ff5da106c3ed0e3ff6cc/LICENSE_GPL.txt). They are shared with Monica for Android. They contain no real account data.

- `account-v2.json` contains the five values from [test_bitwarden_com_account_v2](https://github.com/bitwarden/sdk-internal/blob/3bc960095e35f0adfcfe4d24079a9cebe1b10481/crates/bitwarden-core/src/client/test_accounts.rs).
- `official-vectors.json` covers symmetric encryption and sealed ciphers from [bitwarden-crypto and bitwarden-vault](https://github.com/bitwarden/sdk-internal/tree/29f91beeaebfce2ca8f9ff5da106c3ed0e3ff6cc/crates), including a second [sealed example](https://github.com/bitwarden/sdk-internal/tree/f946b437c9c99f1f598d5a22d0596a704538ffc4/crates/bitwarden-vault).
