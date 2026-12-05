# Monica for Extension 1.0.107

## 中文

### 更紧凑的界面与账号填充

- 重新整理工具栏弹窗、项目列表、新建与编辑、设置子页和各类弹窗，采用统一的 SVG 图标、Material 3 Expressive 分组和更清晰的操作层级。列表收紧，高级选项按需展开，适配窄窗、大字号和深浅主题。
- 项目操作支持右键和更多菜单，并保留键盘、触屏入口及多选；改进编辑后的焦点恢复、锁定状态与窄屏保存按钮。
- 表单旁新增「选择其他账号」：在独立窗口中搜索、分页查看全部登录项，即使当前页面没有推荐项，也可以选择账号填写原表单。可选的网站关联默认不勾选；页面变化、锁定、取消或请求过期后停止填写。
- 简化密码源、备份恢复、历史和结构化字段的展示。秘密字段仍需主动展开，收起后重新隐藏；保留保存、恢复及删除确认。

### Passkey 与数据可靠性

- 兼容 Android 1.0.333 从 Google 导入 Passkey 时保留的 PRF、credBlob 和 largeBlob 材料，支持经用户验证的 PRF、签名 credBlob 及 largeBlob 读取。涉及这些材料时，不支持的 Bitwarden／邻近传输明确拒绝，避免静默丢失字段。
- Passkey 响应回执加密绑定当前解锁会话，继续核验网站、页面身份、取消和锁定状态。此次兼容不表示支持所有 WebAuthn 扩展或 largeBlob 写入。
- 修复读取失败误显示为空密码库、冷启动并发读取本地附件，以及部分 Passkey 导入导出页面的问题。
- 移除 CLI 联动界面和相应调用入口；Windows 通信组件及 MDBX 本机助手继续按其原有用途使用。

### 下载与升级

- **Chrome / Edge：** 下载 `monica-extension-1.0.107.zip`，解压后在浏览器扩展页通过开发者模式加载。升级保留原扩展 ID 和目录，先留存可独立使用的加密备份，再替换文件并重新加载扩展及网页；不要先卸载旧扩展。
- **Firefox 153+：** 下载 `monica-extension-1.0.107-firefox-unsigned.xpi`，通过 `about:debugging#/runtime/this-firefox` 临时载入。此包**未签名**，退出 Firefox 后需要重新载入；普通永久安装仍需 Mozilla 签名。本次 GitHub 发布不包含 AMO 上架或签名。
- 两种扩展包均提供 SHA-256 校验文件。Windows x64 通信安装组件可从 Wi-Fi 设置页下载；另附的 MDBX Host ZIP 为可选助手，无需重复安装。

测试使用隔离浏览器和合成数据。实际网站、真实云账号与硬件环境存在差异；保留原始 Passkey，确认目标端可用后再处理副本。完整兼容范围见 [Passkey 说明](../PASSKEY_COMPATIBILITY.md)和 [Firefox 说明](../FIREFOX.md)。

## English

### Compact interface and account selection

- Reorganize the toolbar popup, lists, creation and editing forms, settings pages and dialogs with consistent SVG icons, Material 3 Expressive groups and clearer actions. Compact rows and expandable advanced options accommodate narrow windows, larger text and light/dark themes.
- Add right-click and more-actions menus while retaining keyboard, touch and multi-selection access. Improve focus after editing, locked states and save-button visibility.
- Add **Choose another account** beside forms. Search and page through all login entries in a separate window, then fill the original form even when there are no recommended matches. Optional website association starts unchecked. Navigation, locking, cancellation or expiry stops the pending fill.
- Simplify source management, backups, recovery, history and structured details. Secrets require explicit disclosure and hide again when collapsed; save, recovery and deletion confirmations remain.

### Passkeys and data reliability

- Preserve PRF, credBlob and largeBlob material in Passkeys imported from Google by Android 1.0.333. Support PRF after user verification, signed credBlob responses and largeBlob reads. Unsupported Bitwarden/nearby transfers reject these records instead of silently discarding material.
- Encrypt Passkey completion receipts under the active unlock session, retaining website, document, cancellation and lock checks. This does not imply support for every WebAuthn extension or largeBlob writes.
- Fix failed reads being displayed as an empty vault, concurrent local attachment reads during cold startup and some Passkey import/export screens.
- Remove CLI integration UI and associated entry points. The Windows communication component and MDBX Native Host retain their existing roles.

### Downloads and updates

- **Chrome / Edge:** Extract `monica-extension-1.0.107.zip` and load it in Developer mode. For updates, retain the extension ID and directory, keep an independently usable encrypted backup, replace files and reload the extension and pages. Do not uninstall the old extension first.
- **Firefox 153+:** Temporarily load `monica-extension-1.0.107-firefox-unsigned.xpi` through `about:debugging#/runtime/this-firefox`. It is **unsigned** and must be loaded again after Firefox exits. Normal permanent installation still requires Mozilla signing; this GitHub release does not include AMO publication or signing.
- Both extension packages have SHA-256 sidecars. The Windows x64 communication setup is downloadable from Wi-Fi settings. The separate MDBX Host ZIP is optional and does not require a second installation.

Validation uses isolated browsers and synthetic data. Websites, real cloud accounts and hardware vary. Keep original Passkeys until the destination is verified. See [Passkey compatibility](../PASSKEY_COMPATIBILITY.md) and [Firefox support](../FIREFOX.md) for scope.
