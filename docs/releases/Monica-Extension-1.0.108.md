# Monica for Extension 1.0.108

## 中文

### 界面与交互

- 管理页的筛选、表单、密码源和管理弹窗改用填充式控件与色面分组，减少层层描边和重复说明；桌面端的项目详情与新建表单从右侧展开，窄窗保留全屏。工具栏弹窗统一使用 Material 3 色面、形状和留白。
- 整理管理页的导航、搜索和项目列表，列表用色面与形状区分分组、悬停和选中；筛选和设置选项改用圆角键盘焦点环，小图标在圆底中正确居中。构建标识和扩展 ID 收纳到「版本详情」。
- 窄窗大字号下，新建与编辑面板的保存按钮保持可见，语言选项可在窗口内滚动，长标题折叠说明、免解锁填写标记、窄窗 Steam 详情和 SSH 生成结果不再被裁切；修复 Bitwarden 连接弹窗的滚动和 Bitwarden／KeePass 的 Tab 顺序，工具栏锁定页更紧凑。
- Wi-Fi 同步改用 Material 3 Expressive 分段设备列表和连接按钮组，配对入口放在页首，二维码与链接输入按需展开；新建与详情统一侧栏样式，来源和时间可按需展开。
- 文件导出先选择格式再显示兼容性和加密选项，不兼容时可直接切换到 Monica JSON；安全发送可在当前页连接 Bitwarden 或 Vaultwarden。解锁与保护默认显示当前方式，加密备份分为创建和恢复两个入口。
- 管理页、侧栏和工具栏弹窗的主密码框下方显示大写锁定状态，输入前可轻按 Shift 确认；补全登录项名称后必填提示立即消失。
- Material 3 Expressive 组件升级到 2.14.1，Google Material Symbols 更新至 0.50.0，保留原有配色、图标与键盘焦点行为。

### 自动填充与验证器

- 自动填充支持分格密码、验证码和四格卡号，能填写分开的生日、国家切换后替换的地址字段以及有明确选项的自定义选择器；原生登录弹窗内可用键盘选择账号，字段长度不足时会说明原因。
- 网页用普通文本框代替密码框时，填充菜单提示手动输入密码；网页重新聚焦并清空已填账号时提醒重新选择。
- 工具栏弹窗优先显示当前站点的登录项，搜索或展开时再读取其他账号；登录列表将账号放在标题下方，精简窄屏信息并隐藏空的密码历史。弹窗可识别唯一可填的支付框及其域名，点选后才填写。
- 新建或编辑密码时可直接添加内嵌验证器，支持 TOTP、HOTP、Steam Guard、Yandex 和 mOTP，可手动填写参数、粘贴链接或导入二维码图片，验证器随密码一起保存。
- 新建或编辑 Wi-Fi 和条码时可从本地图片识别并填入表单；保存密码前即可预览验证码，预览 HOTP 不会推进计数器。

### Passkey 与安全

- Passkey 新增 ML-DSA-44/65/87 和 P-384（ES384、ESP384）算法，按网站请求顺序和目标库能力选择，无法匹配时不会自动切库；Bitwarden 原生凭证及专用 JSON 导入导出支持 ES256、ES384。
- 新 Passkey 支持可选的 WebAuthn PRF，默认关闭，仅在网站请求且目标库支持时生效；已有凭据继续使用原 PRF，含 PRF 的文件导出要求加密。修复 Android 备份省略默认 ES256 算法时无法使用原密钥登录的问题。
- 导出 Android ZIP 或 KDBX 时拦截签名计数回退的 Passkey；导入 Bitwarden JSON 时可在预览中确认跳过不兼容的 Passkey，继续导入其余项目。新 Passkey 在确认备份前不再显示为已备份。

### Bitwarden 与密码源

- 支持登录和同步新版 Bitwarden 账号，验证账号安全状态和公钥；新版个人库新建及跨库复制的条目使用独立密钥，复制回执丢失后可识别已保存的条目，避免重复创建。其他客户端修改主密码或切换 PBKDF2、Argon2id 后可用新设置重新连接。
- 连接 Bitwarden 时可在所选区域的网页保险库注册；展开密码源的「账号安全」可前往对应服务器修改主密码或 KDF，再回到原密码源重新登录。修复服务器返回嵌套 KDF 设置及重复字段时登录或文件夹移动失败的问题。
- Bitwarden 同步跳过无法解密的远端项目时保留未确认修改和持久回执，恢复可读后继续同步；备用账号资料接口的有效 ID 写入加密缓存。创建、更新、移动文件夹、迁移及 Passkey 保留副本补齐 `encryptedFor` 和加密 `uriChecksum`；接受远端删除需要同一绑定条目的同步删除证据。
- 密码源卡片统一显示同步队列和冲突操作；WebDAV 失败时提示处理，KeePass 等待状态返回后再提示重新连接，OneDrive 数据库不再显示 WebDAV 说明。编辑和文件夹移动保留服务器修订精度，回收站还原先核对原条目再继续保存；读取个人附件和重命名文件夹按条读取。

### MDBX3、备份与同步

- 浏览器内置引擎和配套本机助手改用 MDBX3：新库和工作副本只写 MDBX-3，MDBX1、草稿版和 MDBX2 可在备份后用原凭据直接升级，旧版客户端无法打开升级后的文件，请保留原库。
- Windows 本机助手和 Wi-Fi 组件更新至 0.1.7，支持 MDBX3；完整备份使用的 ZIP 组件与浏览器内置引擎保持一致，备份格式不变。已使用本机助手的用户可关闭浏览器后用原扩展 ID 和原安装目录更新，普通浏览器库无需安装助手。
- 修复首次向全新 MDBX 库的根目录移动项目时因根目录尚未创建而失败的问题；修复 MDBX 多重保护模式下 WebDAV 空闲同步反复解密未变化条目、持续上传新审计记录的问题。WebDAV 空闲检查改为每分钟一次，并在服务器限流时暂停同一账号的请求。
- 文件导入预览可按类别和数量选择；Wi-Fi 同步可选择从扩展发送及在扩展保存的项目类别，手机仍可能传来其他类别。按类别同步跳过删除和回收站，需更新 Windows 通信组件。

### 搜索、性能与稳定性

- 批量选择密码组只扫描一次成员；编辑登录时管理页和自动填充只更新受影响的记录与密码组，弹窗连续输入时缩小搜索范围，回收站更快找出可整组恢复的密码。
- 管理页连续搜索复用已有结果，保存后只读取有变化的项目；弹窗翻页复用搜索结果和排序，自动填充按域名筛选候选，减少大库的重复计算。弹窗打开时复用预先算好的形状和加载动画路径。
- 管理页和弹窗搜索支持忽略重音与词序；保存成功后立即显示项目并合并刷新，刷新失败不再导致重复新建。切换密码和 API 令牌时保留草稿，弹窗附加查询失败时保留可用登录项。
- 自动填充按当前网站筛选后再复制匹配项，减少动态页面的重复扫描；弹窗遇到无响应子页面时仍可使用主页面，同步后刷新失败只重试读取，锁库后忽略迟到的结果，MDBX 状态读取失败不再误报副本丢失。
- 离开搜索页时清理输入框，避免浏览器在锁库后保留整页列表；减少网页脚本加载的界面文案并按需解析电话号码数据。切换分类时密码库详情按钮从第一帧起保持至少 44 像素高，用方向键打开磁贴菜单后可立即按 Esc 返回原按钮。

### 下载与升级

- **Chrome / Edge：** 下载 `monica-extension-1.0.108.zip`，解压后在浏览器扩展页通过开发者模式加载。升级保留原扩展 ID 和目录，先留存可独立使用的加密备份，再替换文件并重新加载扩展及网页；不要先卸载旧扩展。
- **Firefox 153+：** 下载 `monica-extension-1.0.108-firefox-unsigned.xpi`，通过 `about:debugging#/runtime/this-firefox` 临时载入。此包**未签名**，退出 Firefox 后需要重新载入；普通永久安装仍需 Mozilla 签名。本次 GitHub 发布不包含 AMO 上架或签名。
- 两种扩展包均提供 SHA-256 校验文件。Windows x64 通信安装组件可从 Wi-Fi 设置页下载；另附的 MDBX Host ZIP 为可选助手（0.1.7），无需重复安装。

测试使用隔离浏览器和合成数据。实际网站、真实云账号与硬件环境存在差异；保留原始 Passkey，确认目标端可用后再处理副本。完整兼容范围见 [Passkey 说明](../PASSKEY_COMPATIBILITY.md)和 [Firefox 说明](../FIREFOX.md)。

## English

### Interface and interaction

- Filters, forms, password sources and management dialogs now use filled controls and tonal groups with fewer outlines and repeated explanations. Item details and creation forms slide in from the right on desktop and remain full-screen in narrow windows. The toolbar popup uses consistent Material 3 surfaces, shapes and spacing.
- Reorganize navigation, search and item lists in the manager. Tonal surfaces and shapes distinguish groups, hover and selection. Filter and setting chips use rounded keyboard focus rings, and small icons are centered on their backgrounds. Build and extension IDs now live under Version details.
- With narrow windows and large text, Save stays visible in creation and editing forms, language options scroll within the window, and long titles, locked-autofill badges, narrow Steam details and SSH results are no longer clipped. Fix scrolling in the Bitwarden connection dialog and Tab order in Bitwarden and KeePass, and keep the locked toolbar page compact.
- Wi-Fi Sync uses a Material 3 Expressive segmented device list and connected action group. Pairing sits at the top, with QR codes and link entry revealed on demand. Creation and detail sheets share a header, while source and timestamps expand on demand.
- File export shows compatibility and encryption options after you choose a format, and offers Monica JSON when the format is incompatible. Secure Send can connect Bitwarden or Vaultwarden on the same page. Unlock and protection shows the current method first, and encrypted backup has separate create and restore actions.
- The manager, sidebar and toolbar popup show Caps Lock status below the master password field, so you can tap Shift to check before typing. The required-name message clears as soon as a valid name is entered.
- Update Material 3 Expressive components to 2.14.1 and Google Material Symbols to 0.50.0 while keeping existing palettes, icons and keyboard focus behavior.

### Autofill and authenticators

- Autofill supports segmented credentials, verification codes and four-part card numbers, plus split birthdays, address fields replaced after a country change and labeled custom selectors. Keyboard selection works inside native dialogs, and short credential fields explain why nothing was filled.
- When a site uses a plain text box instead of a password field, the fill menu prompts you to enter the password manually. If a site clears a filled username on refocus, the menu reminds you to choose again.
- The toolbar popup prioritizes logins for the current site and loads other accounts only when you search or expand. Login rows put usernames beneath titles, trim narrow-screen labels and hide empty password history. The popup identifies a sole fillable payment frame and its domain before filling a selected card.
- Add an inline authenticator when creating or editing a password, with TOTP, HOTP, Steam Guard, Yandex or mOTP. Enter parameters manually, paste a link or import a QR image; the authenticator is saved with the credential.
- Fill Wi-Fi and barcode forms by reading a local image. Preview verification codes before saving a password, and previewing HOTP never advances the counter.

### Passkeys and security

- Passkeys now support ML-DSA-44/65/87 and P-384 (ES384 and ESP384). Registration follows the site's requested order and the selected vault's capabilities without switching vaults automatically. Native Bitwarden credentials and dedicated JSON import/export support ES256 and ES384.
- New passkeys support optional WebAuthn PRF, off by default and applied only when a site requests it for a supported vault. Existing credentials keep their original PRF, and file exports containing PRF require encryption. Fix signing in with original keys from Android backups that omit the default ES256 algorithm.
- Android ZIP and KDBX exports block passkeys with a regressed signature counter. When importing Bitwarden JSON, you can review and skip incompatible passkeys while importing the remaining items. New passkeys no longer report as backed up before backup is confirmed.

### Bitwarden and password sources

- Sign in and sync with Bitwarden v2 accounts, verifying account security status and public keys. New and copied personal vault items use separate keys, and lost copy responses recover existing items without duplicates. Reconnect with new settings after another client changes the master password or switches between PBKDF2 and Argon2id.
- Create a Bitwarden account in the selected region's web vault. Open Account security on a password source to change the master password or KDF in the corresponding web vault, then sign back in. Fix sign-in and folder moves when servers return nested KDF settings or duplicated fields.
- When Bitwarden sync skips remote items it cannot decrypt, unacknowledged edits and durable receipts are retained and resume once readable; valid fallback profile IDs are cached in the encrypted vault. Create, update, folder move, transfer and passkey preservation requests include `encryptedFor` and encrypted `uriChecksum`. Accepting a remote deletion requires sync evidence for the same bound item.
- Source cards share sync queue and conflict controls. WebDAV flags failed jobs, KeePass waits for status before suggesting reconnection, and OneDrive vaults no longer show WebDAV instructions. Edits and folder moves keep full server revision precision, restoring from Trash verifies the original item first, and personal attachment reads and folder renames fetch one item at a time.

### MDBX3, backup and sync

- The built-in browser engine and companion helper now write MDBX3. New vaults and working copies use MDBX-3; MDBX1, draft and MDBX2 working copies upgrade directly with the original credentials after backup. Older clients cannot open upgraded files, so keep the original file.
- The Windows helper and Wi-Fi component update to 0.1.7 with MDBX3, and full backups use the same ZIP library as the built-in browser engine without changing the backup format. Existing helper users can close the browser and update using the same extension ID and installation directory; browser-managed vaults do not require a helper.
- Fix the first move into a new MDBX vault failing before its root folder exists. Fix idle WebDAV sync in MDBX Multi mode repeatedly decrypting unchanged entries and uploading new audit events. Idle WebDAV checks now run once per minute and pause account-wide requests when the server rate-limits.
- Choose item types and counts in the file import preview, and choose outgoing and saved item types for Wi-Fi sync; phones may still send other types. Partial sync skips deletions and Trash and requires the updated Windows helper.

### Search, performance and reliability

- Selecting multiple password groups finds their members in one pass. Editing a login updates only affected records and password groups in the manager and autofill, popup searches narrow as you type, and Trash finds restorable groups faster.
- The manager reuses results as you type and fetches only changed items after saves. Popup pages reuse search results and sorting, and autofill narrows candidates by domain to reduce work in larger vaults. The popup reuses precomputed shapes and loading indicator paths when opened.
- Search in the manager and popup ignores accents and word order. Saved items appear immediately with combined refreshes, so a failed refresh no longer prompts a duplicate save. Drafts survive switching between passwords and API tokens, and available logins stay visible when an optional popup query fails.
- Autofill filters logins by the current site before copying matches and avoids repeated scans on dynamic pages. The popup can use the main page when a frame stalls, a failed refresh after sync retries only the read, locking discards late results, and failed MDBX status checks no longer imply a missing copy.
- The vault search field detaches when you leave search so the browser can release the list after locking. Reduce labels loaded by web scripts and defer phone metadata parsing. Vault detail buttons stay at least 44 pixels tall from the first frame when switching categories, and Escape immediately after opening a tile menu with the down arrow returns focus to its button.

### Downloads and updates

- **Chrome / Edge:** Extract `monica-extension-1.0.108.zip` and load it in Developer mode. For updates, retain the extension ID and directory, keep an independently usable encrypted backup, replace files and reload the extension and pages. Do not uninstall the old extension first.
- **Firefox 153+:** Temporarily load `monica-extension-1.0.108-firefox-unsigned.xpi` through `about:debugging#/runtime/this-firefox`. It is **unsigned** and must be loaded again after Firefox exits. Normal permanent installation still requires Mozilla signing; this GitHub release does not include AMO publication or signing.
- Both extension packages have SHA-256 sidecars. The Windows x64 communication setup is downloadable from Wi-Fi settings. The separate MDBX Host ZIP is an optional helper (0.1.7) and does not require a second installation.

Validation uses isolated browsers and synthetic data. Websites, real cloud accounts and hardware vary. Keep original Passkeys until the destination is verified. See [Passkey compatibility](../PASSKEY_COMPATIBILITY.md) and [Firefox support](../FIREFOX.md) for scope.
