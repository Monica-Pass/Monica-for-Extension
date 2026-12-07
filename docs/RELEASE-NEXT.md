# Monica for Extension — 下一版 / Next release

当前版本 / Current version **1.0.107**

当前开发代号 / Development codename **Hanekawa Tsubasa（羽川翼）**

## 待发布 / Unreleased

- 修复 Bitwarden 创建与更新项目缺少 `encryptedFor` 及登录 URI 缺少 `uriChecksum` 导致新版 Vaultwarden／Bitwarden 服务端拒绝同步的问题；区分“尚未上传失败”与“远端已删除”冲突状态，避免误点删除尚未上传的本地项目。
- Include `encryptedFor` and encrypted login `uriChecksum` on Bitwarden cipher creates, updates, folder moves, transfers, and passkey preservation copies for compatibility with current Vaultwarden/Bitwarden servers; distinguish failed local uploads from remote deletions in conflict resolution so unsynced items cannot be accidentally deleted.

## 中文

- [1.0.107 发行说明](releases/Monica-Extension-1.0.107.md)
- [1.0.107 开发记录](releases/Monica-Extension-next-changelog.md)

## English

- [1.0.107 release notes](releases/Monica-Extension-1.0.107.md)
- [1.0.107 development changelog](releases/Monica-Extension-next-changelog.md)
