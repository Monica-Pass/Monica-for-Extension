# Monica for Extension — 下一版 / Next release

当前版本 / Current version **1.0.107**

当前开发代号 / Development codename **Ononoki Yotsugi（斧乃木余接）**

## 待发布 / Unreleased

- 修复首次向全新 MDBX 库的根目录移动项目时，因根目录尚未创建而失败的问题。
- Fixed the first move into a new MDBX vault failing before the vault had created its root folder.

- 修复 MDBX 多重保护模式下 WebDAV 空闲同步反复解密未变化的条目、持续上传新审计记录的问题。已有审计仍会正常同步。
- Fixed idle WebDAV sync repeatedly decrypting unchanged entries and uploading new audit events in MDBX Multi mode. Existing audit events still sync normally.

- 管理页、侧栏和工具栏弹窗的主密码框下方会显示大写锁定状态。输入密码前可轻按 Shift 确认。
- The manager, sidebar and toolbar popup now show Caps Lock status below the master password field. Tap Shift to check before typing your password.

- Windows 本机助手和 Wi-Fi 组件已更新至 0.1.7，支持 MDBX3。已使用本机助手的用户可关闭浏览器后用原扩展 ID 和原安装目录更新。普通浏览器库无需安装助手。
- The Windows helper and Wi-Fi component now use version 0.1.7 with MDBX3. Existing helper users can close the browser and update using the same extension IDs and installation path. Browser-managed vaults do not require a helper.

- 浏览器内置引擎和配套本机助手改用 MDBX3。新库和工作副本只写 MDBX-3；MDBX1、草稿版和 MDBX2 可在备份后用原凭据直接升级。旧版客户端无法打开升级后的文件，请保留原库。WebDAV 空闲检查改为每分钟一次，减少重复扫描，并在服务器限流时暂停同一账号的请求。
- The browser engine and companion helper now write MDBX-3. MDBX1, draft and MDBX2 working copies upgrade directly with the original credentials after backup. Keep the original file for older clients. Idle WebDAV checks now run once per minute, skip redundant scans and respect account-wide rate limits.

- 导出 Android ZIP 或 KDBX 时会拦截签名计数回退的 Passkey。导入 Bitwarden JSON 时，可在预览中确认跳过不兼容的 Passkey，继续导入其余项目。
- Android ZIP and KDBX exports now block passkeys with a regressed signature counter. When importing Bitwarden JSON, you can review and skip incompatible passkeys while keeping the other items.

- Passkey 新增 ML-DSA-44/65/87 和 P-384（ES384、ESP384）。按网站请求顺序与目标库能力选择算法，无法匹配时不会自动切库。Bitwarden 原生凭证和专用 JSON 导入导出支持 ES256、ES384。新凭证在确认备份前不再显示为已备份。
- Passkeys now support ML-DSA-44/65/87 and P-384 (ES384 and ESP384). Registration respects the site's order and the selected vault, with no automatic switch when incompatible. Native Bitwarden credentials and dedicated JSON import/export support ES256 and ES384. New credentials no longer report a backup before it is confirmed.

- 批量选择密码组时只需扫描一次成员。管理页减少了编辑和保存确认时的重复刷新，管理页和弹窗也减少了重复的搜索处理。
- Selecting multiple password groups now finds their members in one pass. The manager avoids redundant updates when confirming edits, and both the manager and popup do less work on repeated searches.

- 编辑单个登录项时，管理页和自动填充会更新受影响的记录与密码组。弹窗连续输入时会缩小搜索范围，回收站也能更快地找出可整组恢复的密码。
- Editing a login updates the affected records and password groups in the manager and autofill. Popup searches narrow as you type, and the trash finds groups eligible for restore in one pass.

- 管理页连续搜索时会复用已有结果，保存后只读取有变化的项目。弹窗翻页复用搜索和排序结果，自动填充按域名筛选候选，减少大库的重复计算。
- The manager reuses results as you type and fetches changed items after saves. Popup pages reuse search results and sorting, and autofill narrows candidates by domain for larger vaults.

- 网页用普通文本框代替密码框时，填充菜单会提示手动输入密码。网页在重新聚焦时清空刚填好的账号，菜单会提醒重新选择。
- Inline suggestions flag text-only password fields and prompt you to choose again if a site clears a filled username on refocus.

- 弹窗优先展示当前站点的登录项，搜索或展开时再读取其他账号。登录列表将账号放到标题下方，精简窄屏信息和空历史入口。
- The popup now prioritizes site matches and loads other accounts on demand. Login rows pair titles with usernames, with fewer repeated labels on smaller screens. Empty password history is hidden.

- 减少网页脚本加载的界面文案，按需解析电话号码数据。离开搜索页时清理输入框，避免浏览器在锁库后保留整页列表。
- Reduced the labels loaded on websites and deferred phone metadata parsing. The vault search field now detaches on unmount so the browser can release the list after locking.

- 修复部分新版 Bitwarden 账号登录时使用错误密钥派生参数的问题。服务器同时返回新旧设置时，扩展会先核对两者是否一致。
- Fixed sign-in for Bitwarden accounts that return nested key derivation settings. When both formats are present, the extension checks that they agree before continuing.

- 连接 Bitwarden 时可在所选区域的网页保险库注册。展开密码源的「账号安全」可前往对应服务器修改主密码或 KDF，修改后回到原密码源重新登录。
- Create a Bitwarden account in the selected region’s web vault. Open Account security on an existing source to change the master password or KDF in its web vault, then sign back in to the same source.

- 支持登录和同步新版 Bitwarden 账号，验证账号安全状态和公钥。新版个人库新建和跨库复制的条目使用独立密钥。复制回执丢失后可识别已保存的条目，避免重复创建。其他客户端修改主密码或切换 PBKDF2、Argon2id 后，可用新设置重新连接。修复部分服务器返回重复字段时文件夹移动失败的问题。
- Sign in and sync with Bitwarden v2 accounts, verify the account security state and public key, and use a separate key for each new or copied personal vault item. Recover copies after a lost response without creating duplicates. Reconnect after a password or KDF change in another client. Folder moves now accept identical fields echoed with different casing.

- 弹窗打开时可直接使用预先算好的形状和加载动画路径，减少反复打开时的等待。
- The popup now uses precomputed shapes and loading indicator paths to open faster on repeat visits.

- 密码源卡片统一显示同步队列和冲突操作。WebDAV 有失败任务时会提示处理，KeePass 等待状态返回后再提示重新连接，OneDrive 数据库不再显示 WebDAV 说明。
- Source cards share sync queue and conflict controls. WebDAV flags failed jobs, KeePass waits for status before suggesting reconnection, and OneDrive databases no longer show WebDAV instructions.

- 自动填充按当前网站筛选后再复制匹配项，减少动态页面的重复扫描。弹窗遇到无响应的子页面时仍可使用主页面。同步后的刷新失败只重试读取，锁库后忽略迟到的结果。MDBX 状态读取失败时不再误报副本丢失。
- Autofill filters logins by site before copying matches and avoids repeated scans on dynamic pages. The popup can use the main page when a frame stalls. After sync, a failed refresh retries only the read. Locking discards late results. Failed MDBX status checks no longer imply a missing copy.

- 切换分类时，密码库列表的详情按钮从第一帧起就保持至少 44 像素高。用方向键打开磁贴菜单后，可以立即按 Esc 返回原按钮。
- Vault detail buttons stay at least 44 pixels tall from the first frame when switching categories. Pressing Escape immediately after opening a tile menu with the down arrow returns focus to its button.

- Windows 可选助手更新了完整备份使用的 ZIP 组件，与浏览器内置引擎保持一致。备份格式不变。
- The optional Windows helper now uses the same ZIP library version as the built-in browser engine for full backups. The backup format is unchanged.

- 保存成功后立即显示项目，合并重复刷新，避免刷新失败导致重复新建。切换密码和 API 令牌后仍会提醒保留草稿。管理页和弹窗支持忽略重音和词序搜索，弹窗的附加查询失败时保留可用的登录项。
- Show saved items immediately and combine refreshes so a failed read no longer prompts a duplicate save. Protect drafts when switching between passwords and API tokens. Search in any word order and without accents in the manager and popup. Keep available logins visible when an optional popup query fails.

- 窄窗大字号下，新建和编辑面板的保存按钮保持可见。补全登录项名称后，必填提示随即消失。键盘选中按钮时只显示一圈圆角焦点环。语言选项可在窗口内滚动选择，较长的免解锁填写标记可以换行。
- Keep Save visible in narrow editors with large text. The required-name message clears as soon as a valid name is entered. Keyboard focus uses a single rounded ring on buttons. Language options scroll within the window and long locked-autofill badges wrap without clipping.

- 在另一个标签页保存条目时，当前登录框会重新获取候选。Bitwarden 编辑和文件夹移动保留服务端修订的完整精度；从回收站还原后先核对原条目再继续保存。读取个人附件或重命名文件夹时按条读取，其他条目待上传的编辑保留在队列里。
- Saving an item in another tab refreshes suggestions for the active login field. Bitwarden edits and folder moves retain full server revision precision; restoring a trashed item verifies its contents before applying edits. Reading personal attachments and renaming folders fetch only the records they need. Edits to other items stay queued for upload.

- 自动填充支持分格密码、验证码和四格卡号，能处理分开的生日、国家切换后的地址和有明确选项的自定义选择器。原生登录弹窗内可用键盘选账号；超过字段长度时会说明原因。工具栏会显示唯一可填支付框的域名，点选后才填写。
- Autofill supports segmented credentials and card numbers, split birthdays, address fields replaced by a country change, and labelled custom selectors. Keyboard selection works inside native dialogs. Short credential fields explain why nothing was filled. The popup identifies a sole fillable payment frame before filling a selected card.

- 新建或编辑 Wi-Fi 和条码时可从图片识别并填入表单。保存密码前即可预览验证码；预览 HOTP 不会推进计数器。
- Fill Wi-Fi and barcode forms by reading a local image. Preview verification codes before saving passwords without advancing the HOTP counter.

- 新建或编辑密码时，可直接为凭据添加内嵌验证器，配置 TOTP、HOTP、Steam Guard、Yandex 或 mOTP，也可粘贴链接或导入二维码图片。验证器随密码一起保存。
- Add an inline TOTP, HOTP, Steam Guard, Yandex or mOTP authenticator when creating or editing a password. Enter the parameters, paste a link, or import a QR image. The authenticator is saved with the credential.

- 筛选和设置的选项移除重复的直角焦点框，键盘焦点沿着当前圆角，选中仍以底色和勾号标示。
- Filter and settings chips use a rounded keyboard focus ring instead of a duplicate square outline. Selected chips retain their fill and check mark.

- 管理器的筛选、表单、密码源和管理弹窗用填充式控件与色面分组，减少层层描边和重复说明。新建与详情仍从右侧展开；保留键盘焦点和关键操作确认。
- Use filled controls and tonal groups for filters, forms, password sources and management dialogs. Remove repeated outlines and explanatory copy, while keeping the right-side sheets, visible keyboard focus and confirmations for consequential actions.

- 工具栏弹窗用 Material 3 色面、形状和留白组织网页状态、解锁与底部动作，减少装饰描边并保留键盘焦点提示。
- Use Material 3 surfaces, shape, and spacing to group site context, unlock, and footer actions in the toolbar popup. Remove decorative outlines while retaining visible keyboard focus.

- 文件导出在选择格式后才显示兼容性和加密选项；不兼容时可直接切换到 Monica JSON。安全发送可在当前页连接 Bitwarden 或 Vaultwarden。
- File export shows compatibility and encryption options after a format is selected, and offers Monica JSON when the chosen format is incompatible. Secure Send can connect Bitwarden or Vaultwarden from the same page.
- 解锁与保护默认显示当前方式，按需展开修改表单。加密备份分为创建和恢复两个入口。改善窄窗大字号下的底栏、编辑器和工具栏解锁页，精简 KeePass、Bitwarden 和 MDBX 弹窗的说明。
- Unlock and protection opens on the current method and reveals the change form on demand. Encrypted backup has separate create and restore actions. Improve the bottom bar, editor and toolbar unlock for narrow windows with large text, and simplify KeePass, Bitwarden and MDBX dialog copy.

- 文件导入预览可按类别和数量选择；Wi-Fi 可选择从扩展发送及在扩展保存的项目类别。手机仍可能传来其他类别。按类别同步跳过删除和回收站，需更新 Windows 通信组件。
- Choose item types in the file import preview and in Wi-Fi sync. The extension filters outgoing items before transfer and incoming items before saving; the phone may still send other types. Partial sync skips deletions and trash and requires the updated Windows helper.

- Bitwarden 同步跳过无法解密、缺组织密钥或未知类型的远端项目时，保留未确认修改及持久回执；恢复可读后继续同步，受回读阻塞的已提交回执也继续保留。备用账号资料接口取得的有效 ID 写入加密缓存，缺失或无效的同步 ID 不再清掉有效缓存。
- Bitwarden sync retains unacknowledged mutations and durable receipts when remote records cannot be decrypted, lack organization keys or use unsupported types. Retries resume when readable; committed receipts blocked by readback also remain pending. Valid fallback profile IDs are cached in the encrypted vault and survive missing or invalid sync IDs.
- Bitwarden 创建、更新、移动文件夹、迁移及 Passkey 保留副本的请求补齐 `encryptedFor`；普通登录／Passkey 编码和新迁移计划为登录 URI 生成加密 `uriChecksum`。沿用原密钥的原始移动／保留副本不承诺补写缺失校验值。
- Bitwarden 冲突只有在同步确认已绑定的远端条目缺失、当前条目身份一致且没有待确认创建操作时才允许接受远端删除。旧冲突、上传失败和再次同步后的结果未知冲突保留浏览器版本；重新同步可确认真实删除，保留并重试仍需明确操作。
- Bitwarden creates, updates, folder moves, transfers and passkey preservation copies include `encryptedFor`. Ordinary login/passkey encoding and newly prepared transfers generate encrypted URI checksums. Raw folder moves and preservation copies that retain their original key do not promise to add missing checksums.
- Accepting a Bitwarden remote deletion now requires sync evidence for the same bound remote item and no pending create intent. Legacy conflicts, failed uploads and unknown create results after another sync retain the browser version. A fresh sync can confirm a real deletion; keeping and retrying remains an explicit choice.

- 修复窄窗大字号下 Bitwarden 连接弹窗滚不到提交按钮、Bitwarden 与 KeePass 键盘 Tab 跳过底部操作的问题。工具栏锁定页收紧布局，区分主密码解锁和管理页的 Windows Hello 入口；改善长标题折叠说明、窄窗 Steam 详情和 SSH 生成结果。
- Make the Bitwarden connection form scroll to its actions in narrow windows with large text and restore normal Tab order in Bitwarden and KeePass. Keep locked toolbar actions near the top and explain that Windows Hello opens the manager. Improve long settings disclosures, narrow Steam details and the SSH generator result.

- 整理管理页的导航、搜索与项目列表。标题和结果操作衔接更紧凑，列表用色面和形状区分分组、悬停与选中，窄窗保留可用的搜索和操作入口。
- Refine navigation, search and vault lists in the manager. Bring headings and result actions closer together, use tonal surfaces and shape for grouped rows and selection, and keep search and actions usable in narrow windows.
- 移除列表和设置里重复的简介及更新页的空闲提示；构建标识和扩展 ID 可在「版本详情」展开查看，检查结果和确认提示继续显示。
- Remove repeated introductions from list and settings pages and the idle update message. Build and extension IDs are available under Version details; update results and confirmations remain visible.
- 桌面管理页的新建表单和条目详情从右侧平滑展开；窄窗保留全屏表单。
- Vault creation forms and item details slide in from the right in the desktop manager. Forms remain full-screen in narrow windows.
- Wi-Fi 同步用 Material 3 Expressive 分段列表展示设备，把显示二维码和输入配对链接放进连接按钮组。配对内容和同步选项按需展开；安装指引、接收与删除确认保留。
- Wi-Fi Sync uses a Material 3 Expressive segmented device list and connected buttons for showing a QR code or entering a pairing link. Pairing content and settings open on demand. Setup guidance and receive and deletion confirmations remain available.
- Material 3 Expressive 组件升级到 2.14.1，保留现有主题配色、列表读屏名称和项目详情的键盘焦点。
- Update the Material 3 Expressive components to 2.14.1 while preserving existing palettes, accessible list labels and keyboard focus in item details.
- 更新 Google Material Symbols 至 0.50.0，保留原有图标及导航选中时的填充样式。
- Update Google Material Symbols to 0.50.0 while keeping the existing icon set and filled icons for selected navigation items.
- Wi-Fi 同步把配对放到页首，二维码和链接输入在入口下方展开。新建和详情使用一致的侧栏标题与操作区；详情的来源和时间可按需展开。
- Wi-Fi Sync puts pairing first and opens the QR code or link field beneath it. Creation and detail sheets share a header and action treatment; source and timestamps are available in a disclosure.
- 修复管理页、工具栏弹窗和自动填充选择器中的小图标偏离圆底中心的问题。
- Center smaller Material Symbols on their backgrounds in the manager, toolbar popup, and autofill picker.

- 新建 Passkey 支持 WebAuthn PRF，默认关闭。只在网站请求且目标库支持时生效；现有凭据继续使用原 PRF，含 PRF 的文件导出要求加密。修复 Android 备份省略默认 ES256 算法时无法使用原密钥登录的问题。
- Support WebAuthn PRF for new passkeys as an opt-in. The website and destination must support PRF. Existing credentials keep working; file exports containing PRF require encryption. Passkeys from Android backups can sign in when the default ES256 algorithm is omitted.

## 中文

- [1.0.107 发行说明](releases/Monica-Extension-1.0.107.md)
- [1.0.107 开发记录](releases/Monica-Extension-next-changelog.md)

## English

- [1.0.107 release notes](releases/Monica-Extension-1.0.107.md)
- [1.0.107 development changelog](releases/Monica-Extension-next-changelog.md)
