# Monica for Extension — 下一版 / Next release

当前版本 / Current version **1.0.107**

当前开发代号 / Development codename **Hanekawa Tsubasa（羽川翼）**

## 待发布 / Unreleased

- Bitwarden 创建、更新、移动文件夹、迁移及 Passkey 保留副本的请求补齐 `encryptedFor`；普通登录／Passkey 编码和新迁移计划为登录 URI 生成加密 `uriChecksum`。沿用原密钥的原始移动／保留副本不承诺补写缺失校验值。
- Bitwarden 冲突只有在同步确认已绑定的远端条目缺失、当前条目身份一致且没有待确认创建操作时才允许接受远端删除。旧冲突、上传失败和再次同步后的结果未知冲突保留浏览器版本；重新同步可确认真实删除，保留并重试仍需明确操作。
- Bitwarden creates, updates, folder moves, transfers and passkey preservation copies include `encryptedFor`. Ordinary login/passkey encoding and newly prepared transfers generate encrypted URI checksums. Raw folder moves and preservation copies that retain their original key do not promise to add missing checksums.
- Accepting a Bitwarden remote deletion now requires sync evidence for the same bound remote item and no pending create intent. Legacy conflicts, failed uploads and unknown create results after another sync retain the browser version. A fresh sync can confirm a real deletion; keeping and retrying remains an explicit choice.

## 中文

- [1.0.107 发行说明](releases/Monica-Extension-1.0.107.md)
- [1.0.107 开发记录](releases/Monica-Extension-next-changelog.md)

## English

- [1.0.107 release notes](releases/Monica-Extension-1.0.107.md)
- [1.0.107 development changelog](releases/Monica-Extension-next-changelog.md)
