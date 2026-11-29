# Monica for Extension 1.0.106 · Hanekawa Tsubasa（羽川翼）

## 中文

### Passkey 与首次使用

**与 Android 同步通行密钥：** 如果你要通过 Wi-Fi 把在扩展中创建的通行密钥传到手机，请使用 [Android 1.0.332 修复包](https://github.com/Monica-Pass/Monica/releases/tag/V1.0.332)（文件名以 `-passkey-patch.APK` 结尾），或 [F-Droid 1.0.332 版本码 40](https://github.com/Monica-Pass/Monica-Fdroid/releases/tag/v1.0.332)。原版 1.0.332 可能拒绝有效的通行密钥，单独更新扩展不能修复手机端。同步成功并确认手机上的通行密钥可用前，请保留扩展中的原件。

- 修复浏览器解析 WebAuthn JSON 后附带 `credProps:false` 时，Passkey 登录被误判为不支持的问题。未知或启用的不支持扩展继续交给浏览器认证器。
- 扩展更新或重载后，旧网页会提示保存内容并手动刷新；补充锁定、来源不可用、凭据已注册和结果待确认的处理建议，不自动重放请求。
- 首次使用可选择通过 Wi-Fi 导入：设置本机保护后进入仅接收配对，预览内容后明确确认。取消、锁定或内容变化会撤销旧确认。仍需手动安装 Windows 通信组件并保持页面打开。

### 备份与 MDBX 可靠性

- 新增统一加密备份与独立恢复，逐来源说明扩展状态、可读恢复副本及完整 MDBX/KDBX 文件的覆盖情况与缺失项，总大小上限 256 MiB。原生库仍需原解锁凭据；硬件密钥和 Wi-Fi 传输暂存不在备份范围内。
- 恢复前校验全部文件，扩展状态仅能恢复到空配置，旧外部连接停用；含未完成操作的状态需回原环境核对。重试 MDBX 副本恢复不会重复创建。
- MDBX 冲突可授权比较双方内容，默认隐藏字段值；支持的普通条目可按字段合并或保留两份。保存时重新核对修订，防止旧选择覆盖后续修改；附件、关联、Passkey、删除和未知结构仍有限制。
- MDBX 编辑与 Passkey 创建等待本机持久提交。中断保留原操作与完整加密草稿，可逐来源只读核对或明确确认停止；重试沿用原操作身份。未知的多来源结果继续保留供核对，不能自动解除。旧扩展在未完成恢复状态下拒绝写入。

### 日常体验与性能

- 编辑未保存内容时，关闭前可选择继续编辑或放弃修改；Passkey 分类提供网站创建指引。
- 登录、Wi-Fi 和项目内密码支持就近生成、调整长度并明确使用，取消保留原值。
- 备份设置突出完整备份与恢复，选择恢复文件后可取消返回；改进错误解锁指引、删除恢复说明、名称必填聚焦以及窄屏大字布局。
- Wi-Fi 设置按安装检测、配对和同步接收说明步骤；配对成功不再误报数据已同步。
- 浏览器 MDBX 按需加载库文件，元数据操作避免读取大附件；损坏的闭库或附件块不再阻止健康库操作。Code 128 按需加载 SVG 编码器。无变化的本地缓存和重复同步失败减少重复写盘。

### 安装与范围

下载 `monica-extension-1.0.106.zip`，解压后在 Chrome/Edge 扩展页开启开发者模式并加载解压目录；已安装用户保持原扩展 ID 和目录，先留存可独立使用的加密备份，再覆盖更新并重新加载扩展及网页。不要先卸载旧扩展。

扩展 ZIP 内含 Wi-Fi 设置页可下载的 Windows x64 通信安装组件。另附的 MDBX Host ZIP 是可选助手，无需重复安装。更新保留现有加密/KDF和原生库格式；未完成恢复或接收状态不支持直接退回旧版。Firefox 签名与商店提交不包含在本次 GitHub 发布中。测试使用隔离浏览器及合成数据，不代表所有网站、真实云账号或硬件环境均已验证。

## English

### Passkeys and getting started

**Syncing passkeys to Android:** To send a passkey created in the extension to your phone over Wi-Fi, use the [patched Android 1.0.332 APK](https://github.com/Monica-Pass/Monica/releases/tag/V1.0.332) (filename ending in `-passkey-patch.APK`) or [F-Droid 1.0.332, versionCode 40](https://github.com/Monica-Pass/Monica-Fdroid/releases/tag/v1.0.332). The original Android build can reject valid passkeys; updating only the extension does not fix the phone. Keep the original in the extension until the transfer succeeds and you have verified the passkey works on the phone.

- Fix Passkey login interception when browser WebAuthn JSON parsing supplies inert `credProps:false`. Unknown or enabled unsupported extensions still use the browser authenticator.
- Stale pages after extension updates or reloads explain how to save page content and refresh manually. Guidance covers locked vaults, unavailable sources, excluded credentials and unconfirmed results; requests are never replayed automatically.
- First-run Wi-Fi import configures local protection, pairs in receive-only mode and requires an explicit review of incoming content. Cancellation, locking or changed content invalidates consent. Manual installation of the Windows helper and keeping the page open remain required.

### Backups and MDBX reliability

- Unified encrypted backups and independent restoration describe coverage and missing data per source, including extension state, readable checkpoints and complete MDBX/KDBX files, up to 256 MiB. Native vaults still require their original credentials; hardware keys and Wi-Fi staging are excluded.
- Restoration verifies every file, restores extension state only into an empty profile and disables old external connections. Retained operations require review in the original environment. Retrying an MDBX copy restore does not create duplicates.
- Explicit MDBX conflict comparison hides values by default. Supported ordinary entries can merge selected fields or keep both. Saving rechecks revisions so stale decisions cannot overwrite later edits; attachments, relations, Passkeys, deletion and unknown structures retain restrictions.
- MDBX edits and Passkey creation wait for local durable commit. Interrupted work retains its original operation and complete encrypted draft, with per-source read-only checks and an explicit stop action. Retries retain operation identities. Mixed unknown outcomes remain available for investigation rather than automatic resolution. Older extension writers are blocked while recovery state is pending.

### Everyday use and performance

- Unsaved editors offer Keep editing or Discard changes. The Passkey category explains website-based creation.
- Generate login, Wi-Fi and grouped passwords beside their fields, adjust length and apply explicitly; cancellation keeps the previous value.
- Settings prioritize full backup and restoration, with cancellation after choosing a restore file. Unlock guidance, trash recovery explanations, required-name focus and narrow layouts with large text are improved.
- Wi-Fi setup separates installation checks, pairing and synchronization. Successful pairing no longer claims that data has synchronized.
- Browser MDBX loads files on demand and avoids large attachment reads for metadata operations. Corrupt closed vaults or blob blocks no longer block healthy vault operations. Code 128 uses only its SVG encoder. Unchanged local caches and repeated sync failures avoid redundant writes.

### Installation and scope

Download and extract `monica-extension-1.0.106.zip`, enable Developer mode in Chrome/Edge and load the unpacked directory. For updates, retain the existing extension ID and directory, keep an independently usable encrypted backup, replace the files and reload the extension and open pages. Do not uninstall the old extension first.

The extension ZIP includes the Windows x64 communication setup downloadable from Wi-Fi settings. The separate MDBX Host ZIP is optional and does not need a second installation. Existing encryption/KDF and native vault formats remain; pending recovery or incoming-transfer state cannot be used directly by older versions. Firefox signing and store submissions are outside this GitHub release. Validation uses isolated browsers and synthetic data, not every website, real cloud account or hardware environment.
