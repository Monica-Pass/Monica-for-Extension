# Monica Extension 开发记录 / Development changelog

> 各节开头列出未发布改动，后附截至 1.0.108 的开发记录。 / Unreleased changes appear first in each section, followed by development notes through 1.0.108. [1.0.108 发行说明 / Release notes](Monica-Extension-1.0.108.md)

## 中文

**未发布**

- 密码库锁定时，点击网页输入框旁的“解锁 Monica”可直接打开工具栏小窗，解锁后在原网页选择账号填充。浏览器无法打开小窗时，先复核来源页面和窗口，再打开管理页。见 [#44](https://github.com/Monica-Pass/Monica-for-Extension/pull/44)。
- 已绑定 Windows Hello 的设备密钥库可在工具栏小窗内验证解锁。重新打开小窗可查看等待状态，取消后可重试。注册和撤销仍在管理页完成。浏览器限制小窗高度时，管理页和侧栏按钮紧跟解锁区显示。见 [#45](https://github.com/Monica-Pass/Monica-for-Extension/pull/45)。

- 优化大库首次设备同步。MDBX 分组读取正文，本地库复用同一解锁快照的摘要。按附件数量和大小安排批次，减少大文件的内存复制，关联记录一起写入。WebRTC 持续连接在空闲时减少轮询，确认本地库和副本都没有变化后可复用发送快照。[验证记录](../verification/webrtc-device-sync.md)

- 加快设备同步中的批量删除和多附件传输。同一批删除共用一次原始快照，接收附件时每轮只扫描一次目录。首次写入空 MDBX 库时为创建根目录预留空间，减少缩批重试。[验证记录](../verification/webrtc-device-sync.md)

- 新增跨网络 WebRTC 设备同步。通过本机通信组件 0.1.8，使用手动扫码、HTTPS WebDAV 或自建 WSS 与 Android 配对并双向同步。支持前台连续同步、TURN 仅中继，补全本地登录项密码历史的设备同步。WebDAV 配对时并行清理临时文件和核验身份。合并加密帧与长度头，减少发送次数，断点续传时一次顺序读取即可核验文件前缀和完整摘要。[验证记录](../verification/webrtc-device-sync.md)

- 重新设计首次使用、解锁、管理页和工具栏弹窗。导航、列表和设置图标使用 Material 3 Expressive 形状，随焦点、选择和操作步骤变化。启用系统减少动态效果时直接切换形状。

- 手动导入 Android 备份并连接同一份 WebDAV 备份后，管理页的“全部项目”和“登录项”会把可一一核对的相同登录项显示为一条。可按数据库分别查看和编辑，内容出现差异后会分开显示。见 [#42](https://github.com/Monica-Pass/Monica-for-Extension/issues/42)。
- 修复 Bitwarden 和 Vaultwarden 网址匹配方式与 Android 同步不一致的问题。同步和 JSON 导入均区分默认、主域名和完整主机名，未知匹配代码停用自动填充推荐。见 [#43](https://github.com/Monica-Pass/Monica-for-Extension/pull/43)。
- 将 SignalR 的间接依赖 `ws` 更新至 7.5.16，修复 WebSocket 消息处理中的拒绝服务风险。
- 将开发工具 Vite 升级至 8.1.7，修复开发服务器暴露在网络上时的远程代码执行风险。同步更新 `postcss-selector-parser`、`parse5` 和 `semver`，修复解析特定输入时可能导致的拒绝服务问题。
- 加入 Monica Cloud v1 的内部条目编解码器。未知类型保留原始格式，设备绑定 Passkey 不会通过条目编码导出密钥。见 [#41](https://github.com/Monica-Pass/Monica-for-Extension/pull/41)。
- 加入 Monica Cloud v1 的内部 API 客户端和加密组件。此阶段没有启用登录入口或同步功能。见 [#40](https://github.com/Monica-Pass/Monica-for-Extension/pull/40)。
- 兼容 Seafile 等 WebDAV 服务返回的不带引号的 ETag，修复读取时的误报。KeePass 和 MDBX 条件替换仍要求有效的强 ETag。见 [#38](https://github.com/Monica-Pass/Monica-for-Extension/issues/38)、[#39](https://github.com/Monica-Pass/Monica-for-Extension/pull/39)。
- 修复窄屏放大字体后，俄语等语言的免解锁填写说明可能撑宽登录项编辑器、导致操作按钮超出窗口的问题。
- 在大型密码库编辑或同步少量项目时，可复用已校验且未变化的记录，减少保存耗时。单条 Bitwarden 推送可更早开始同步，通知密集时仍会先合并成批处理。
- 自动同步关闭期间，手动同步结束后释放重复的 Bitwarden 服务器快照，后续手动同步仍可复用已验证的解密结果。动态网页逐个插入节点时减少临时集合和重复扫描。
- 编辑密码后，后台只读取同步队列和冲突所需的数据。少量普通登录项同步成功后，自动填充可直接更新网站匹配索引。动态网页替换文字时减少重复检查。
- Bitwarden 批量更新时并行核对少量条目，网络较慢时可转为完整读取。关闭自动同步后，同一次解锁期间的手动同步可复用已验证的解密结果。锁定密码库会清除这些缓存。
- 解锁后，管理页只接收一次条目快照。同一会话内可复用解锁时已校验的记录，减少大型密码库的重复读取和解密。
- 大型 Bitwarden 密码库同步时，后台分批处理条目，缩短网页填充候选的等待时间。保存提示只读取匹配网站的登录项，表单排除规则一次核对多个字段。
- Bitwarden 已创建登录项或验证器但响应中断时，扩展可在下次同步时识别唯一匹配项，避免默认密码类型、空的可选字段或未设置的验证器 PIN 导致本地重复显示。旧回执可在原始内容仍能核对时恢复。
- 新建或编辑普通密码时，可直接勾选“允许免解锁填写”。加密保存后，即使密码库已锁定，也能在匹配网站点击填写该账号的用户名和密码。取消勾选并保存即可撤销授权。
- [#37](https://github.com/Monica-Pass/Monica-for-Extension/pull/37) 自动填充可识别 GitHub 等网站的验证码框，跳过恢复码和验证器密钥输入框。候选列表支持 Android 反向绑定的验证器，已删除或归档的验证器不再计入。
- 修复部分旧版 Vaultwarden 密码库同步时大量项目被误判为无法解密的问题。重复字段有冲突的项目仍由兼容模式保留。
- 钱包可切换网格、经典卡叠和层叠视图。按类型筛选后，可拖动或用方向键排序，隐藏项目保留原位。卡面提供品牌、银行卡、票据、海报、徽章和侧栏六种布局，无需图片也能保存样式。转移时校验附件名称和归属，内嵌副本另核对明文大小及 SHA-256 摘要。
- 密码项目可用多个标签筛选，仅显示包含全部所选标签的项目。支持读写 KDBX 原生标签，从混合登录条目直达 OTP 或 Passkey 详情。密码历史可按需展开，旧密码逐条显示或隐藏。
- 新建 KDBX Passkey 条目默认使用 `(Passkey)` 标题后缀并添加原生 `Passkey` 标签。后缀可修改或清空。更新已有凭证计数时保留原标题和标签。新建 KeePass 分组时，可在高级选项中设置默认自动输入序列。
- MDBX 自动同步合并后仍有本地改动时，在扩展界面可见、密码库已解锁且没有冲突或受阻数据流的条件下，每轮检查最多补传一次。WebDAV 同步分批并行读取历史目录。
- Steam 支持切换账号、检查登录状态和按类型筛选确认。单项交易详情获取后在本地转为纯文本。批量批准或拒绝前可复核所选请求，遇到结果不明的操作即停止。批准登录时“记住设备”默认关闭。库存可筛选可交易、可出售的物品，并在有数据时显示和搜索磨损值。
- 导入浏览器 CSV 时按表头匹配字段。登录项缺少名称时用第一个网址作标题，列数与表头不同的行会跳过并计数。
- 导入 maFile 时检查账号、密钥与现有会话信息，拒绝冲突并忽略零账号占位值。兼容历史 Steam 记录和 Bitwarden 登录条目，刷新的会话仅写回原始 TOTP 记录。

**历史开发记录**

- 密码库主记录缺失或损坏时检查残留数据和独立初始化标记，阻止新库覆盖。可验证并恢复内部副本或加密 JSON 文件，保留原始密文并暂停外部同步。增加浏览器持久存储保护。
- 在支持目录选择的浏览器中，可在“设置与备份”中指定外部目录。扩展保留浏览器工作副本，自动保存独立密码加密的扩展库和最多三份历史版本。可重新授权或停用，外部文件发生冲突时停止覆盖。

- 修复自托管 Vaultwarden 1.38.0 上 V2 加密账号登录时提示客户端版本过低的问题。扩展现在发送服务器要求的浏览器协议版本 `2026.10.1`。[#36](https://github.com/Monica-Pass/Monica-for-Extension/issues/36)

- 改善 Cloudflare Turnstile 登录页兼容性。扩展跳过验证框，在验证控件获得焦点时暂停填充，返回账号或密码框后可继续选择登录项。

- [PR #35](https://github.com/Monica-Pass/Monica-for-Extension/pull/35)：Windows Chrome/Edge 可配对支持桥接协议 v2 的 Monica 桌面端。双方解锁后，弹窗和表单旁菜单只读取候选摘要，点击后才读取所选账号的密码并填入，表单由用户提交。配对令牌仅在浏览器会话内保留。桌面端锁定或重启后需重新配对。Firefox 暂不支持。
- 修复短窗口中侧栏顶部的 Monica 标识遮挡菜单的问题。导入 KDBX 时可以取消读取，密码或密钥文件有误时会在预览按钮下方提示，可直接更正或移除所选密钥文件后重试。
- 密码源卡片统一显示同步队列和冲突操作。WebDAV 有失败任务时会提示处理，KeePass 等待状态返回后再提示重新连接，OneDrive 数据库不再显示 WebDAV 说明。

- 自动填充按当前网站筛选后再复制匹配项，减少动态页面的重复扫描。弹窗遇到无响应的子页面时仍可使用主页面。同步后的刷新失败只重试读取，锁库后忽略迟到的结果。MDBX 状态读取失败时不再误报副本丢失。

- 切换分类时，密码库列表的详情按钮从第一帧起就保持至少 44 像素高。用方向键打开磁贴菜单后，可以立即按 Esc 返回原按钮。

- Windows 可选助手更新了完整备份使用的 ZIP 组件，与浏览器内置引擎保持一致。备份格式不变。

- 管理页收到保存回执后立即更新列表，合并后台刷新，避免重复读取显示偏好。写入失败时保留草稿，写入成功后列表刷新失败只重试读取。密码和 API 令牌互切后仍会确认是否放弃修改。
- 管理页和弹窗的搜索都支持忽略重音和词序。弹窗的 Passkey、钱包或其他登录项查询失败时，已匹配的登录项仍可使用。锁定后清除候选并忽略迟到的查询结果。

- 未发布：改善窄窗大字号下编辑器保存按钮、语言菜单、免解锁标记和 MDBX 诊断图标的显示。修复按钮键盘焦点框重叠，以及补全登录项名称后仍显示必填提示的问题。

- 未发布：Bitwarden 编辑和文件夹操作保留服务器时间精度，回收站还原后核对内容；个人附件改为按条目读取。附件和文件夹回执不会确认尚未读取的正文或清掉其他待同步编辑。另一标签页保存时，当前登录字段可以继续获取候选。

- 未发布：Wi-Fi、条码编辑器支持从图片填写；保存密码前可预览验证码，HOTP 计数不会因预览改变。

- 未发布：新建或编辑密码时，可在具体凭据组配置内嵌验证器，支持手动配置、粘贴链接及识别二维码图片，随所属密码一起保存。

- 未发布：筛选和设置的选项移除重复的直角焦点框，键盘焦点沿着当前圆角，选中仍以底色和勾号标示。
- 未发布：管理器的筛选、表单、密码源和管理弹窗用填充式控件与色面分组，减少层层描边和重复说明。新建与详情仍从右侧展开；保留键盘焦点和关键操作确认。
- 未发布：整理工具栏弹窗的色面和操作层级，移除站点信息、解锁区与底部入口的装饰描边，保留键盘焦点提示。
- 未发布：文件导出先选格式，不兼容时可直接切换到 Monica JSON；安全发送可原地连接 Bitwarden 或 Vaultwarden。保护设置按需展开修改，加密备份分为创建和恢复。改善窄窗大字号的底栏、编辑器及工具栏解锁页，精简 KeePass、Bitwarden 与 MDBX 弹窗说明。
- 未发布：调整管理页的导航、搜索与操作栏、标题和结果分组。项目列表以 Material 3 色面区分行和选中状态。清理列表、设置和工具栏的重复说明，更新页的构建标识和扩展 ID 收到「版本详情」。
- 未发布：桌面管理页的新建表单与条目详情从右侧展开，窄窗使用全屏表单并遵循系统的减少动态效果设置。
- 未发布：Wi-Fi 同步改用 Material 3 Expressive 分段设备列表与连接按钮组，按需显示二维码或输入配对链接。同步设置默认折叠，保留安装指引、传输状态与接收确认。
- 未发布：Material 3 Expressive 组件升级到 2.14.1。保留现有主题配色，适配列表读屏名称和详情页焦点。
- 未发布：更新 Google Material Symbols 至 0.50.0，保留原有图标及其选中态。
- 未发布：Wi-Fi 同步把扫码和粘贴链接的入口放到页首，新建和详情统一侧栏样式，详情的来源与时间可展开查看。
- 未发布：修复管理页、工具栏弹窗和自动填充选择器的小图标偏移。

- 未发布：Bitwarden 连接弹窗在窄窗大字号下可用滚轮到达底部操作，KeePass 与 Bitwarden 的 Tab 顺序正常经过操作区。缩短工具栏锁定页并纠正解锁提示，调整设置说明、Steam 窄窗详情和 SSH 结果布局。

- Bitwarden 同步跳过无法解密、缺组织密钥或未知类型的远端项目时，保留未确认修改及持久回执；恢复可读后继续同步，受回读阻塞的已提交回执也继续保留。备用账号资料接口取得的有效 ID 写入加密缓存，缺失或无效的同步 ID 不再清掉有效缓存。 详见 [验证记录](../verification/bitwarden-partial-sync-recovery.md)。

- 未发布：补齐 Bitwarden 创建失败／结果未知冲突在再次同步与重启后的防误删保护；只有与当前条目身份一致、无待确认创建操作的远端删除证据才开放接受删除。新迁移计划在哈希和持久化前用目标 Cipher 密钥补齐 URI 校验值，保留 URI 字节、顺序和匹配规则；旧的已尝试计划不改写。详见 [验证记录](../verification/bitwarden-conflict-uri-followup.md)。

- 后续 Release 同时提供 Firefox XPI 及校验文件，Preview 自动下载并核对同批 Firefox 产物后再发布；缺包或不一致阻止更新。现阶段明确标为未签名，仅供临时加载，正常永久安装仍需 Mozilla 签名。

- 修复窄屏大字号下较长项目类型撑高编辑器标题、挤出保存按钮的问题；类型保留完整名称提示，列表主操作维持至少 44px 点击区域。浏览器回归更新为改版后的更多菜单、备注编辑和数据库信息展开流程。

- 与 Android 335 对齐，为新建 Passkey 提供默认关闭的 PRF 开关；旧凭据保留原 PRF。含 PRF 的文件导出要求加密；Android 备份省略默认 ES256 算法时仍能用原凭据登录。

- 支持 Android 333 导入 Passkey 的 PRF、credBlob、largeBlob：保留完整密钥材料，支持经用户验证的 PRF、签名 credBlob 与 largeBlob 读取，响应回执加密绑定当前会话。Bitwarden 和不支持这些字段的邻近传输明确拒绝，避免材料丢失。

- 收紧 Passkey 绑定与结构化详情字段：先展示网站和账号摘要，展开后逐项查看，收起即重新隐藏秘密内容；复制与显隐使用有明确标签的正式图标。恢复副本改为紧凑列表和统一密码输入，保留受保护副本、取消与删除确认。

- 逐项重整二级页面与弹窗：设置、密码源、备份恢复、历史和内容编辑采用更清晰的分组与操作层级，统一正式图标并适配大字号。账号选择窗按结果数量收紧布局，单条结果的填充按钮靠近列表；保留目标网站、跨页面提示、可选关联及锁定保护。

- 重新设计密码编辑器、存储位置与添加内容入口的图标，统一视觉重量并区分密码、API 密钥、令牌与验证等用途；适配主题与深浅色，保留窄窗、大字号及原有编辑操作。

- 表单旁新增「选择其他账号」：独立窗口搜索和分页查看全部登录项，网站没有推荐项也可选择后填写原表单。支持可选关联当前网站，默认不勾选；保留原网站和账号内容，仅追加来源地址。页面改变、锁定、取消及请求过期后停止填写，原有网站匹配和免解锁权限不变。

- 重整管理页导航与上下文工具栏，让已启用筛选直接可见并可逐项移除；项目列表改为紧凑行，编辑、复制、附件、历史和恢复操作收进右键／更多菜单，支持键盘、触屏入口和多选。修复菜单进入编辑后焦点丢失、解锁后普通刷新误关菜单，以及迟到密码读取跨锁定写剪贴板的问题；保留窄屏 Passkey 状态、验证码和锁定提示。修正导入导出页备份入口的图标拉伸，统一使用正式图标，不使用 emoji 占位。

- 进一步精简设置、生成器、密码源和钱包编辑器：低频说明与高级选项按需展开，MDBX 管理按连接、数据、历史和诊断分区；钱包卡面改为紧凑入口，打开后编辑预览、图片及显示方式。统一圆形图标与操作层级，保留已有配置和附件。

- 按桌面端重整新建密码页：紧凑存储位置、顶部类型与收藏、连续账号字段，补充信息按需添加；已有内容自动显示。数据库选择改用独立 M3E 菜单，展开不再挤动表单；API 令牌和其他共用编辑器同步精简层级。

- 全面重整工具栏自动填充弹窗：紧凑品牌与锁定状态、去重的网站信息、圆形图标、M3E 分组列表和底部入口；解锁与 Passkey 说明按需展开，Windows Hello 保留管理页入口。新增主密码显隐切换，清空或成功解锁后自动隐藏，适配窄窗、大字号及减少动态效果。

- 重新整理新建项目选择和各类编辑表单：圆形图标、分组卡片、双栏字段及按需展开的补充信息。保留字段内容、保存与取消行为，并适配窄屏和大字号。
- 统一备份、恢复副本、运行诊断与密码源卡片的层级；收紧自动填充排除项空状态，减少不必要的留白。
- 修复库内包含仅有元数据的 Passkey 时导入导出设置页空白：不兼容的导出格式显示提示，可改选 Monica JSON，导入入口保持可用。

- 精简「解锁与保护」页的常驻说明，以 Material 3 Expressive 控件整理自动锁定、剪贴板清理和 Windows Hello；详细说明按需展开，保留原有校验与确认流程。

- 移除 CLI 联动开关、侧栏管理页及宿主连接。旧 CLI 数据库和待核对操作记录保留，不再连接或重发操作；MDBX、Wi-Fi、Windows Hello 及已导入项目的格式兼容保留。

- 修复 CI 依赖审计失败：更新 ws、cross-spawn、minimatch 及其必要依赖；提交与源码匹配的构建标识，并在 Linux/Windows 耗时构建前只读校验。正式打包继续拒绝未提交源码。

- 重整筛选和新建项目弹窗：官方 M3E Filter Chip、色调分组表单、圆形图标与局部形变反馈。修复快捷筛选按下时按钮组重排引起的弹窗跳动，保留键盘操作、减少动态效果及窄屏大字号适配。

- 修复本地附件与项目列表并发冷读取时，已解锁密码库偶发误报“已锁定”的问题：附件读取进入统一密码库操作队列，避免两次解密互相作废。保留锁定、到期和会话失效检查，新增真实 IndexedDB 旧库迁移、并发附件下载和冷启动回归。

- 修复管理页已有解锁会话、但首次读取项目失败时误显示空库的问题：完整读取成功后才进入列表，失败明确提示并可重试。后台版本握手和状态读取增加单次 15 秒等待上限；超时不重发解锁或写入，不重置密码库。新增带库升级、迁移中断与迟到响应回归。

- 更新管理页、设置、详情、生成器和 Popup 的 Material 3 Expressive 外观：统一圆形图标底形，采用分层色彩、分组列表、原生按钮组和形变加载指示。悬停与聚焦保持圆形；支持减少动态效果、窄屏和大字号，锁定立即清除敏感内容。Nothing 保持单色与红色点缀。

- 修复再次体验发现的状态提示：选择统一备份后只显示恢复流程，可取消并清除文件、密码和预览；缺少导出认证时说明如何配置，不再误提示将调用 Windows Hello。Wi-Fi 的配对完成不再显示为数据同步完成。

- 备份设置突出“备份全部数据与恢复”，旧格式恢复和本机恢复副本收进次级入口；Monica ZIP 明确标为项目交换文件。恢复后可直接进入密码库，本地库恢复不再误提示外部连接已停用；保留实际备份范围和恢复确认。
- Wi-Fi 设置按安装检测、设备配对、同步接收分步说明，检测真实调用通信组件，断开后清除成功状态。仍需手动安装组件并保持页面打开。删除说明可在回收站恢复，兼容数据归入高级入口，解锁失败提供输入检查和备份恢复指引。

- 登录密码、Wi-Fi 密码和项目内密码增加就近生成入口，可调整长度、重新生成并明确使用；取消保留原值，不经剪贴板。图标设置按需展开并适配窄屏大字，缺少名称时聚焦对应字段。

- 编辑登录项、笔记/钱包和 API 令牌时，关闭前确认未保存的修改；可继续编辑或明确放弃，锁定仍清除草稿。Passkey 分类使用专属网站创建说明与密码源入口，避免误开普通密码表单。

- Code 128 条码改用上游按需 SVG 编码入口，保留字体、外观和输入限制，移除未使用格式及 Canvas 的打包成本。离线 Wi-Fi 助手、MDBX 引擎、许可证和全部语言保留；不宣称全部操作都变快。

- Passkey 在扩展更新或重载后识别旧页面失联，提示保存网页内容后手动刷新；不自动重放请求。增加提交结果待确认、凭据已注册、锁定及来源不可用的操作建议，并解释网站拒绝时的重新注册路径。

- 新增统一加密备份向导：逐来源收集扩展状态、可读恢复副本与完整 MDBX/KDBX，明确缺失和外部内容范围，最多 256 MiB。独立恢复校验全部文件，只向空配置恢复扩展状态并停用旧连接；有保留操作记录时要求回原环境核对。MDBX 可接入独立副本，中断重试复用原操作，避免重复创建。原生库仍需原解锁凭据，Wi-Fi 传输暂存和硬件密钥不包含。

- MDBX 条目冲突支持主动授权读取双方内容，逐项显示，默认隐藏所有值；支持的普通条目可按字段合并或保留为独立两份。确认保存时重新核对版本，过期选择不会覆盖后续修改，重复提交不会重复创建。附件、关联、Passkey、删除状态和未知结构继续限制拆分处理；锁定或关闭比较会清除显示内容。

- 浏览器 MDBX 启动改为按需加载库文件，普通元数据操作不读取附件；损坏的闭库或附件块不再阻止健康库启动和保存。锁库释放已加载文件缓冲，无变化请求跳过目录扫描，保留原目录格式、完整校验和严格事务。大附件合成负载明显改善，小库性能未统一提升；详见大库验证记录。

- 修复 Wi-Fi 安装组件可能携带旧版 MDBX 助手的问题：按已验证 Release 的源码/二进制记录选择产物，并检查原操作恢复能力；拒绝无来源记录、过期或带测试钩子的组件。

- MDBX 未完成操作新增逐来源只读核对和确认停止；停止决定先严格持久保存，重启只能核对或重试停止，已提交部分和完整草稿保留。旧版拒读停止日志，未知来源不会触发原复合删除。扩展恢复状态与原生块统一检查 strict 事务，异常或不支持时保留原数据。

- MDBX 普通编辑和 Passkey 新建现在等待原生持久提交及本机投影完成；云同步不阻塞本机保存。中断保留原操作和凭据，重试不重复创建；旧待写队列沿用原身份恢复。原生修订冲突保留完整加密草稿，重新审阅后再编辑，草稿页禁止生成验证码及读取当前附件，已审阅草稿可明确确认删除。保留旧后端归属、磁盘格式与 KDF；待恢复记录存在时拒绝旧扩展写入。
- MDBX 恢复时，已确认结果对应的项目若被另一写入方永久清除，保留原草稿并进入审阅。若其他来源结果仍未知，持久停止剩余操作，重启或项目重新出现也不自动执行旧删除；提示保留原库和加密备份供核对，这类多来源未知结果目前不能自动解除。

- 修复浏览器 JSON WebAuthn 参数解析补入 `credProps:false` 后，Passkey 登录被误判为不支持的问题。只忽略已知的关闭状态；未知或启用的不支持扩展仍交给浏览器原生认证器。
- 首次使用增加「通过 Wi-Fi 导入」：先沿用本机保护设置，再进入仅接收的 Nearby 配对；显示助手安装指引、稍后处理和文件导入入口。接收预览须明确确认，锁定、取消和内容变化使旧确认失效；保留已创建库与持久接收数据。Wi-Fi 仍需要本机助手。取消或重启后切换同步方向也需重新确认旧暂存，空接收不再弹出零条确认；接收恢复依赖持久应用回执。未完成接收期间旧扩展拒绝打开新状态，便携备份不包含传输暂存。

- 减少大库同步时的重复复制和比较。Bitwarden 增量同步只复制合并所需的本地数据。KeePass 按需建立字段引用索引，内容指纹完全一致时跳过重复解析指纹。原有 Bitwarden 账号和 KDBX 文件可继续使用。

- Bitwarden 无变化检查通过会话、来源及本地状态核验后避免复制全库；自动同步调度只读取账号与队列路由。批次内复用不可导出的加密密钥，保留 MAC 校验与原加密/KDF；支持的浏览器使用原生 Base64，旧浏览器保留兼容路径。同步入库失败会撤销远端缓存，避免重试误报无变化。扩展本地库升级后按记录加密，单条修改和同步回执在同一事务提交；迁移先读回核对，原主密码与旧加密备份继续可用。

- 本地加载 `dist` 时，标准构建先在临时目录编译和验证，成功后逐文件更新并最后替换清单；构建失败保留旧包，替换失败尝试回滚，避免构建先清空已加载目录的风险。尚未证明这能覆盖浏览器移除扩展注册的所有原因。

- 设置页版本号旁的内部代号更新为“Hanekawa Tsubasa”（羽川翼），检查更新入口和版本详情保持一致。

- 将首次使用的“创建密码库 / 打开已有的密码库 / 恢复插件备份”移至独立入口页，选择后才显示对应表单；日常解锁不显示这些入口。返回会清空已输入的密码，创建、导入或恢复期间暂时禁用返回。

- 弹窗全部登录项改为后台分页搜索，每次只传递20条摘要；支持跨标题、账号、网站和公开凭据标签的多词查找及重音归一化，快速改词和锁定后丢弃旧结果。归档/删除、密码组序号、网站排除和最终填写授权规则保留。通用条目编辑器、MDBX源管理、附件管理及KeePass历史按需加载，减少管理页初次加载资源。

- 优化大库操作：Bitwarden 普通同步诊断与同步结果在同一加密事务保存，避免额外重写整库；入库失败或入库前取消不记录成功，原有写入恢复回执和冲突保护保留。弹窗优先显示当前网站登录项，随后补齐其他结果，锁定或切换后拒绝迟到结果；复制密码只读取所选条目，空卡包查询不复制全库。超过 20 页时采用数字页码跳转，避免创建大量页码组件，保留任意页跳转、键盘和大字号操作。

- 兼容 Android 增强 V2 加密 ZIP（PBKDF2-HMAC-SHA256 600,000 次）：导入自动识别 V1/V2，导出可选 V2 并要求文件密码，默认继续使用 V1。WebDAV 读取 V2 后，记录、附件和历史修改生成的新快照保持 V2；未知版本、异常参数、错误密码与文件篡改拒绝处理。补齐八种界面语言的格式选项和提示。
- WebDAV 附件按会话缓存分块读取，避免每个分块都重复下载解密；锁定、取消、移除密码源或到期后拒绝迟到结果并清零缓存。单附件缓存上限 64 MiB、总上限 128 MiB，连续 5 分钟未读取主动清除。
- 补齐界面翻译：密码内容块与完整副本、Passkey 绑定元数据、GPG 字段、卡面选项、附件预览与上传、新建菜单说明等此前在所有语言下都显示中文；日语、韩语、德语、西班牙语、俄语和越南语中原先仍为英文的 284 条文案也已翻译。
- 修正文案拼接：英文“Master password (optional)”和列表中的“Login · Favorite”恢复正确空格；内置本地库在列表和详情中按界面语言显示名称；只读详情的网站分组不再标注“可选”。
- 内置浏览器 MDBX 引擎改用 zip 9.0.5，消除 GitHub 对 zip 2.4.2 报告的严重、高危和中危告警；完整备份 ZIP 格式不变，已与 zip 2.4.2 互相读取验证。可选 Windows 本机助手仍使用 zip 2.4.2，因为其 Rust 1.86.0 工具链需与已审查的核心版本一致。
- API 密钥新增自定义字段时，如已有 64 位字符串字段标识，不再生成无效标识导致无法保存。
- 开发与发布检查：`npm run check` 改用 vue-tsc，单文件组件的脚本与模板纳入类型检查；修复每次运行都失败的 MonicaDocs 通知工作流和每周全历史密钥扫描（逐条复核的误报按精确路径排除，并由 `verify:workflows` 限制排除范围）；开发依赖 minimatch 覆盖为 11.0.4，`npm audit` 不再报告 ESLint 工具链的 moderate 告警。
- 减少无变化时的重复写盘：解锁时若锁定自动填充缓存的内容与密码库摘要都未变，跳过重写；缓存损坏或内容变化仍自动重建，摘要绑定与最小化字段投影不变。自动同步重复失败不再改写密码源记录、不追加完全相同的诊断；队列中有待写修改时的重试计数、恢复回执与成功诊断同事务提交的语义保持不变。重新加载扩展并解锁后，无改动的本地库不再产生额外写入，重复同步失败不再刷穿诊断环形缓冲。

## English

**Unreleased**

- When the vault is locked, selecting Unlock Monica beside a web form opens the toolbar popup so you can unlock and fill on the original page. If the browser cannot open the popup, Monica rechecks the source page and window before opening the manager. See [#44](https://github.com/Monica-Pass/Monica-for-Extension/pull/44).
- Unlock an enrolled device-key vault with Windows Hello in the toolbar popup. Reopen the popup to see a pending prompt or retry after cancellation. Enrollment and revocation stay in the manager. In shorter popups, the manager and sidebar buttons appear directly below the unlock controls. See [#45](https://github.com/Monica-Pass/Monica-for-Extension/pull/45).

- Speed up initial device sync for large vaults. MDBX reads records in small groups and local vaults reuse the digest of the same unlocked snapshot. Sync batches account for attachment count and size, keep linked records together and avoid extra copies of large files. Continuous WebRTC sessions poll less often while idle and can reuse an outgoing snapshot after verifying both the local vault and replica. [Verification](../verification/webrtc-device-sync.md)

- Speed up bulk deletions and attachment transfers during device sync. Deletions in the same batch share one original snapshot. Each receive round reads the attachment index once. The first write to an empty MDBX vault reserves room for root creation to avoid retrying a smaller batch. [Verification](../verification/webrtc-device-sync.md)

- Sync devices across networks with WebRTC using native helper 0.1.8. Pair with Android using manual QR codes, HTTPS WebDAV or self-hosted WSS. Includes foreground sync, TURN-only connections and password history for local logins. WebDAV pairing now checks device identity while removing temporary files. The helper sends each encrypted frame with its length header to reduce message count and verifies both the prefix and full file in one read pass when resuming. [Verification](../verification/webrtc-device-sync.md)

- Redesigned setup, unlock, the vault manager and the toolbar popup. Navigation, list and settings icons use Material 3 Expressive shapes that respond to focus, selection and setup steps. Shapes switch instantly when reduced motion is enabled.

- After importing an Android backup and connecting the same backup over WebDAV, All items and Logins show a single row for each unambiguous pair of identical logins. Filter by database to view or edit either copy. Both rows appear when their contents differ. See [#42](https://github.com/Monica-Pass/Monica-for-Extension/issues/42).
- Fixed URI match settings falling out of sync between Bitwarden, Vaultwarden and Android. Sync and JSON import distinguish default, base domain and host matching. Unknown match codes disable autofill suggestions for that URI. See [#43](https://github.com/Monica-Pass/Monica-for-Extension/pull/43).
- Updated SignalR’s transitive dependency `ws` to 7.5.16 to address denial-of-service risks in WebSocket message handling.
- Updated Vite to 8.1.7 to fix a remote code execution risk on network-exposed development servers. Updated `postcss-selector-parser`, `parse5` and `semver` to fix denial-of-service risks when parsing certain inputs.
- Added an internal Monica Cloud v1 item codec. It preserves the original format for unknown types and omits key material when encoding device-bound Passkeys. See [#41](https://github.com/Monica-Pass/Monica-for-Extension/pull/41).
- Added internal Monica Cloud v1 API and encryption components. Login and sync are not enabled yet. See [#40](https://github.com/Monica-Pass/Monica-for-Extension/pull/40).
- Fixed false change warnings when Seafile and other WebDAV servers return unquoted ETags. KeePass and MDBX conditional replacements still require a valid strong ETag. See [#38](https://github.com/Monica-Pass/Monica-for-Extension/issues/38) and [#39](https://github.com/Monica-Pass/Monica-for-Extension/pull/39).
- Fixed long words in the locked autofill description pushing login editor buttons off narrow screens at large text sizes, including in Russian.
- Editing or syncing a few items in a large vault can now reuse unchanged, validated records to save time. An isolated Bitwarden push can start sooner, while bursts still coalesce into batches.
- With automatic sync off, manual sync releases the duplicate Bitwarden server snapshot and keeps verified results for subsequent reads. Dynamic pages allocate fewer temporary sets and skip redundant scans when inserting nodes one at a time.
- After a password edit, the background reads only the data needed for sync status and conflicts. Small login updates can refresh site matches after a successful save. Dynamic pages do less work when replacing text.
- Bitwarden checks small batches of changes in parallel and can switch to a full read on slower connections. With automatic sync off, manual syncs can reuse verified decryptions during the same unlocked session. Locking the vault clears this cache.
- The manager now loads one item snapshot after unlocking. Reusing verified records within the same session reduces repeated reads and decryption for large vaults.
- Process large Bitwarden syncs in batches so inline suggestions can appear sooner. Save prompts read only matching logins, and form exclusions check multiple fields in one lookup.
- Recover a uniquely matching Bitwarden login or authenticator after an interrupted create response, including when the server omits default fields or the authenticator has no PIN. Older receipts can also recover when the original content can still be verified.
- The option to fill while locked is now directly visible when creating or editing a password. Save to allow the selected username and password to be filled on matching sites while the vault is locked. Clear the checkbox and save to revoke access.
- [#37](https://github.com/Monica-Pass/Monica-for-Extension/pull/37) Autofill recognizes verification code fields on sites such as GitHub and skips recovery code and authenticator setup fields. Suggestions include authenticators linked from Android and ignore deleted or archived authenticators.
- Fixed sync incorrectly marking many items from older Vaultwarden servers as unreadable. Compatibility mode still preserves items with conflicting duplicate fields.
- Switch between grid, classic stack and layered wallet views. Filter by type, then drag items or use the arrow keys to reorder them while hidden items keep their positions. Brand, Bank, Ticket, Poster, Badge and Rail layouts work without an image. Transfers check attachment names against the owning item. Embedded copies also verify plaintext sizes and SHA-256 digests.
- Select multiple tags to find password projects matching all of them. Monica reads and writes native KDBX tags. Mixed login entries link directly to OTP or Passkey details. Expand password history and reveal or hide individual passwords.
- New KDBX Passkey entries get the default title suffix `(Passkey)` and a native `Passkey` tag. You can change or clear the suffix. Counter updates preserve existing titles and tags. When creating a KeePass group, you can set its default Auto-Type sequence under Advanced options.
- If local changes remain after an automatic MDBX merge, Monica schedules at most one additional upload per poll while the extension is visible and the vault is unlocked. Conflicts or blocked streams prevent this follow-up. WebDAV sync reads history directories in small parallel batches.
- Browser CSV imports map fields by their headers. Logins without a name use the first URL as their title. Rows with a different number of columns than the header are skipped and counted.
- Switch Steam accounts, check login status and filter confirmations by type. Monica converts individual transaction details to plain text locally after retrieval. Review selected confirmations before approving or rejecting a batch. Processing stops on an uncertain result. Remembering a device is off by default for login approvals. Filter inventory by trade or market eligibility and search by wear value where available.
- maFile imports check account identity, keys and existing session data, reject conflicts and ignore zero-account placeholders. Older Steam records and Bitwarden login entries remain supported. Session refreshes write back only to original TOTP records.

**Earlier development notes**

- Missing or damaged vaults now trigger checks for surviving data and a separate initialization marker. Setup cannot overwrite the remaining records. Recover from a verified checkpoint or encrypted JSON file while preserving the original ciphertext and pausing external sync. Added browser storage protection.
- In supported browsers, choose a folder in Settings and backup. Monica keeps its browser working copy and automatically saves a separately encrypted extension vault and up to three previous versions. You can renew access or disable saving. File conflicts stop replacement.

- Fixed sign-in for V2 accounts on self-hosted Vaultwarden 1.38.0. Monica now sends browser protocol version `2026.10.1` to meet the server's minimum version requirement. [#36](https://github.com/Monica-Pass/Monica-for-Extension/issues/36)

- Improved compatibility with Cloudflare Turnstile. Monica skips challenge frames and pauses autofill while a verification control has focus. Select the username or password field to resume filling.

- [PR #35](https://github.com/Monica-Pass/Monica-for-Extension/pull/35) adds read-only autofill from Monica Desktop with bridge v2 on Windows Chrome and Edge. With both vaults unlocked, the popup and inline menu request summaries and fetch only the chosen password on click. The user submits the form. Pairing lasts for the browser session and must be renewed after Desktop locks or restarts. Firefox is currently unsupported.
- Fixed the Monica header covering menu items in short windows. You can now cancel a KDBX read. If the password or key file is incorrect, a message appears below the preview button so you can correct the password, replace or remove the key file, and retry.
- Source cards share sync queue and conflict controls. WebDAV flags failed jobs, KeePass waits for status before suggesting reconnection, and OneDrive databases no longer show WebDAV instructions.

- Autofill filters logins by site before copying matches and avoids repeated scans on dynamic pages. The popup can use the main page when a frame stalls. After sync, a failed refresh retries only the read. Locking discards late results. Failed MDBX status checks no longer imply a missing copy.

- Vault detail buttons stay at least 44 pixels tall from the first frame when switching categories. Pressing Escape immediately after opening a tile menu with the down arrow returns focus to its button.

- The optional Windows helper now uses the same ZIP library version as the built-in browser engine for full backups. The backup format is unchanged.

- The manager displays confirmed saves immediately, combines refreshes and avoids repeated preference reads. Failed writes keep the draft. If a read fails after a confirmed save, only the read is retried. Switching between passwords and API tokens preserves discard confirmation.
- Manager and popup searches ignore accents and word order. Matched logins remain available if a passkey, wallet or other login query fails. Locking clears candidates and discards late results.

- Unreleased: Keep editor actions and language options reachable, wrap locked-autofill badges, and align MDBX diagnostic icons in narrow layouts with large text. Remove duplicate keyboard focus outlines on buttons and clear the required-name alert when corrected.

- Unreleased: Keep full Bitwarden revision precision, verify restored items, and fetch personal attachments by item. Folder and attachment acknowledgements no longer advance unseen edits or consume pending changes. Inline sign-in suggestions stay available while another tab saves.

- Unreleased: Read images in the Wi-Fi and barcode editors, and preview password verification codes before saving without changing the HOTP counter.

- Unreleased: Configure an inline authenticator when creating or editing a password, or within an individual credential group. Set it up manually, paste a link, or import a QR image and save it with the password.

- Unreleased: Filter and settings chips use a rounded keyboard focus ring instead of a duplicate square outline. Selected chips retain their fill and check mark.
- Unreleased: Use filled controls and tonal groups for filters, forms, password sources and management dialogs. Remove repeated outlines and explanatory copy, while keeping the right-side sheets, visible keyboard focus and confirmations for consequential actions.
- Unreleased: Refine toolbar popup surfaces and action hierarchy. Remove decorative outlines from site context, the unlock area, and footer actions while keeping keyboard focus visible.
- Unreleased: File export prompts for a format and offers Monica JSON when needed. Secure Send can connect Bitwarden or Vaultwarden in place. Protection changes open on demand, and encrypted backup has separate create and restore actions. Improve large text in narrow navigation, editors and toolbar unlock, and shorten KeePass, Bitwarden and MDBX dialog copy.
- Unreleased: Refine manager navigation, search and actions, headings, and result groups. Vault lists use Material tonal surfaces to distinguish rows and selection. Trim repeated explanations in lists, settings, and the toolbar, and move update identifiers to Version details.
- Unreleased: Vault creation forms and item details slide in from the right on desktop. Narrow windows keep full-screen forms, and motion follows the system preference.
- Unreleased: Wi-Fi Sync uses a Material 3 Expressive device list and connected pairing buttons. QR codes, the pairing link field and sync settings open on demand. Component setup, transfer status and receive confirmations remain available.
- Unreleased: Update the Material 3 Expressive components to 2.14.1. Preserve existing palettes, accessible list labels and focus in item details.
- Unreleased: Wi-Fi Sync puts QR and link pairing first. Creation and detail sheets share a visual treatment, with source and timestamps available on demand.
- Unreleased: Center smaller icons in the manager, toolbar popup, and autofill picker.
- Unreleased: Update Google Material Symbols to 0.50.0 and preserve the existing icon set and selected icon states.

- Unreleased: Bitwarden connection actions are reachable by scrolling in narrow windows with large text. Tab reaches the Bitwarden and KeePass dialog footers. Tighten the locked toolbar layout and unlock copy, and improve settings disclosures, narrow Steam details and SSH results.

- Bitwarden sync retains unacknowledged mutations and durable receipts when remote records cannot be decrypted, lack organization keys or use unsupported types. Retries resume when readable; committed receipts blocked by readback also remain pending. Valid fallback profile IDs are cached in the encrypted vault and survive missing or invalid sync IDs. See [verification](../verification/bitwarden-partial-sync-recovery.md).

- Unreleased: retain failed and unknown Bitwarden creates through repeat sync and restart. Accepting deletion requires remote-deletion evidence for the current item identity and no unconfirmed create intent. New transfer plans generate target-key URI checksums before hashing and persistence, preserving URI bytes, order and matching rules. Previously attempted plans remain unchanged. See the [verification record](../verification/bitwarden-conflict-uri-followup.md).

- Include the Firefox XPI and checksum in future releases. Preview verifies the Firefox artifact against the same build before publishing; missing or mismatched packages block the update. Current XPIs are explicitly unsigned for temporary loading; normal permanent installation still requires Mozilla signing.

- Keep editor save actions visible with long translated item types at narrow widths and enlarged text. Type controls retain full-name tooltips, and list actions provide at least a 44px target. Browser regressions follow the current more-actions, notes editing and database-details flows.

- Add opt-in PRF for new passkeys, preserve PRF on existing credentials, and require encryption for files containing PRF. Android backups that omit the default ES256 algorithm retain usable passkeys.

- Support Android 333 imported Passkey PRF, credBlob and largeBlob material: preserve complete keys, evaluate PRF after user verification, sign credBlob and read largeBlob. Protect response receipts with the current unlock session. Reject unsupported Bitwarden/nearby transfers instead of dropping material.

- Compact Passkey binding metadata and structured detail fields: show site/account summaries first, reveal fields on expansion and remask secrets on collapse. Copy and visibility actions use labelled formal icons. Recovery copies use compact rows and consistent password fields, retaining protected copies, cancellation and deletion confirmation.

- Reworked secondary pages and dialogs with clearer groups and actions across settings, password sources, backup/recovery, history and content editing. Formal icons and scalable text remain consistent. The account chooser now fits small result sets and keeps fill actions near the list, preserving destination/frame warnings, optional site association and lock protection.

- Redesign icons in the password editor, storage selector and add-content picker with consistent visual weight and clearer distinctions between passwords, API keys, tokens and verification. Preserve theme support, narrow windows, large text and existing editing actions.

- Added an inline “Choose another account” window with searchable, paginated access to all logins for explicit filling when no site recommendation exists. Optional website association is off by default and appends only the origin. Navigation, locking, cancellation and expiry invalidate the original target; ordinary matching and locked-autofill grants remain unchanged.

- Reorganize manager navigation and contextual tools, with removable active filters and compact item rows. Editing, copying, attachments, history and recovery are available through context/More menus, with keyboard, touch and selection support. Fix focus return after editing, menus dismissed by unchanged refreshes after unlock, and late password reads crossing a lock cycle. Preserve narrow-screen Passkey status, verification codes and protection indicators. Fix stretched backup-entry icons; use consistent icons without emoji placeholders.

- Simplify settings, the generator, password sources, and wallet editing. Guides and advanced options open on demand; MDBX management separates connection settings, data, history, and diagnostics. Wallet artwork uses a compact entry that opens the preview, image, and display controls while retaining existing settings and attachments.

- Reorganize creation around the desktop editor: compact destination, header type and favorite actions, connected credential fields, and optional content added on demand. Existing content remains visible when editing. Database selection uses a separate M3E menu without moving the form; API token and shared editors use the same simpler hierarchy.

- Redesigned the toolbar autofill popup with a compact brand and lock status, deduplicated site context, circular icons, M3E grouped lists and footer actions. Unlock and Passkey details expand on demand; Windows Hello still opens the manager. The new password reveal control resets when cleared or successfully unlocked, with narrow-window, large-text and reduced-motion support.

- Refine the create picker and item editors with circular icons, grouped cards, paired fields and supplemental sections. Preserve field values, save and discard behavior, and support narrow viewports and enlarged text.
- Align backup, recovery copies, runtime diagnostics and provider cards, and reduce excessive empty space in autofill exclusions.
- Keep file-transfer settings usable when a vault contains metadata-only Passkeys. Unsupported export formats show a compatibility message; Monica JSON and file import remain available.

- Simplify always-visible copy in Unlock and protection, with Material 3 Expressive controls for automatic locking, clipboard cleanup and Windows Hello. Detailed guidance is available on demand; existing validation and confirmation flows remain in place.

- Remove the CLI integration toggle, manager page and native connection. Existing CLI databases and pending-operation metadata remain intact without connecting or replaying requests; MDBX, Wi-Fi, Windows Hello and imported item compatibility remain available.

- Fix CI dependency audits by updating ws, cross-spawn, minimatch and its required dependency. Commit the matching source build identity and check it without rewriting files before expensive Linux/Windows builds; trusted packaging still rejects uncommitted source.

- Refine vault filters and item editors with official M3E Filter Chips, tonal form groups, circular icons and local shape feedback. Fix quick-filter presses reflowing the button group and shifting the dialog; preserve keyboard controls, reduced motion and narrow layouts with large text.

- Fix concurrent cold local-attachment and item-list reads incorrectly reporting an unlocked vault as locked. Attachment preparation now uses the vault operation queue so concurrent decryptions cannot invalidate each other. Lock, expiry and session-invalidation checks remain enforced, with real IndexedDB migration, concurrent attachment download and cold-restart regressions.

- Fix the manager showing an empty vault when an existing unlocked session's initial item read fails. The list opens only after successful reads; failures offer an explicit retry. Runtime compatibility and status reads have a 15-second per-attempt deadline without replaying unlocks/writes or resetting storage. Add populated-vault upgrade, interrupted migration and late-response regressions.

- Refresh the manager, settings, details, generator and Popup with Material 3 Expressive tonal surfaces, grouped lists, native button groups and morphing loading indicators. Icon backplates remain circular on hover and focus. Reduced motion, narrow windows and large text remain supported; locking removes sensitive content immediately. Nothing keeps neutral tones with red accents.

- Correct follow-up usability issues: selecting a unified backup shows only the restore flow, with cancellation clearing the file, passwords and preview. Unavailable export authentication explains the required setup instead of promising Windows Hello. Completing Wi-Fi pairing no longer claims that vault data has synchronized.

- Backup settings now prioritize “Back up all data and restore”, with legacy formats and local recovery copies under a secondary entry. Monica ZIP is clearly described as an item exchange format. Restoring offers a direct path into the vault and only mentions disabled external connections when applicable; backup scope and confirmation remain explicit.
- Wi-Fi settings explain installation and detection, pairing, and synchronization in separate steps. Detection contacts the helper and clears its success state on disconnect. Manual helper installation and keeping the page open are still required. Deletion explains trash recovery, compatibility data moves under advanced details, and unlock errors offer input checks and backup recovery guidance.

- Generate login, Wi-Fi and grouped passwords directly beside their fields, adjust length and apply explicitly without the clipboard. Cancelling keeps the previous value. Icon settings open on demand and wrap at large text sizes; missing names receive focus.

- Login, note/wallet and API token editors confirm dismissal of unsaved changes; users can keep editing or discard, while locking still clears drafts. The Passkey category now explains website creation and links to password sources instead of opening a password form.

- Code 128 uses the upstream named SVG encoder, preserving fonts, output and input limits while omitting unused barcode formats and Canvas code from the bundle. Offline Wi-Fi helper, MDBX engine, licenses and all languages remain available; this is not a claim that every operation is faster.

- Passkey detects stale pages after extension updates or reloads and asks users to save page content before refreshing; requests are never replayed automatically. Added guidance for unconfirmed saves, excluded credentials, locked vaults and unavailable sources, plus website re-registration guidance.

- Added a unified encrypted backup wizard with per-source coverage for extension state, readable checkpoints and complete MDBX/KDBX files, bounded to 256 MiB. Independent restoration verifies every file, restores extension state only into an empty profile and disables old connections. Retained operation records require original-environment review. MDBX copies use durable import identities for interruption retries without duplicate creation. Original native unlock credentials are still required; Wi-Fi staging and hardware keys are excluded.

- MDBX entry conflicts offer explicit two-version comparison with values hidden until individually revealed. Supported ordinary entries can merge selected fields or keep both as independent items. Saving rechecks the reviewed versions; stale decisions cannot overwrite later edits and exact retries do not create duplicates. Attachments, relations, Passkeys, deletion and unknown structures restrict splitting. Locking or closing the comparison clears displayed content.

- Browser MDBX loads vault files on demand and skips attachments for ordinary metadata operations. Corrupt closed vaults or blob blocks no longer prevent healthy vaults from starting and saving. Locking releases loaded file buffers, and unchanged requests skip directory traversal while retaining the catalog format, full validation and strict transactions. Large-attachment fixtures improve; smaller workloads do not uniformly improve. See the storage verification report.

- Wi-Fi setup now packages the verified Release Host selected by its source and binary record, and checks original-operation recovery support. Unbound, stale or test-hook executables are rejected so component installation cannot silently downgrade the MDBX helper.

- Pending MDBX operations now offer per-source read-only checks and an explicit stop decision. Stop intent is strictly persisted before contacting sources; restart only queries or retries stopping. Committed work and complete drafts remain. Older readers reject stop journals, and unknown sources cannot resume the original compound deletion. Both extension recovery state and native blocks require strict transactions and retain original data on failure or unsupported browsers.

- Ordinary MDBX edits and new Passkeys now wait for native durable commit and the local projection. Cloud sync does not block local saving. Interrupted work retains its original operation and credential; retries do not create duplicates. Legacy queued writes keep their identities. Revision conflicts retain the entire encrypted draft for review before a new edit. Drafts cannot generate OTP codes or read current attachments; reviewed drafts can be explicitly deleted after confirmation. Existing backends, disk format and KDF remain, with older extension writers fenced while recovery records exist.
- During MDBX recovery, a confirmed outcome whose item was later permanently removed retains its draft for review. If other source outcomes remain unknown, remaining operations stay durably stopped; restarting or recreating the item cannot trigger an old deletion. Keep the original databases and encrypted backup for investigation. These mixed unknown outcomes cannot yet be resolved automatically.

- Fix Passkey login interception when the browser WebAuthn JSON parser supplies inert `credProps:false`. Unknown or enabled unsupported extensions still use native browser authentication.
- Add first-run Wi-Fi import: configure local protection, then pair in receive-only mode with native-helper guidance, file-import and later options. Incoming content requires explicit review; lock, cancellation or changed content invalidates consent while preserving the vault and durable received data. Wi-Fi still requires the native helper. Retained incoming content requires fresh confirmation after cancellation, restart or direction changes; empty receives finish without a zero-item review. Recovery uses durable application receipts. Older extensions reject unfinished receive state, and portable backups exclude transport staging.

- Reduced copying and comparisons during large-vault syncs. Bitwarden incremental sync copies only the local data needed for merging. KeePass builds its field reference index on demand and skips re-parsing matching entry fingerprints. Existing Bitwarden accounts and KDBX files continue to work.

- Clean Bitwarden revision checks avoid full-vault copies after validating the session, source and local state; automatic scheduling reads only account configuration and queue routing. Operation keys reuse non-exportable WebCrypto imports with MAC checks and the existing encryption/KDF. Supported browsers use native Base64 with a legacy fallback. Failed sync adoption invalidates the remote baseline so retries cannot report an uncommitted revision as unchanged. Authenticated migration moves the local IndexedDB vault to encrypted records. Changed rows and sync receipts commit atomically, with the same unlock credentials and portable backup format.

- Standard local builds now compile and validate in staging before replacing files in `dist`, publishing the manifest last. Failed compilation preserves the previous build and replacement failures attempt rollback, avoiding the empty-directory window. This does not establish the cause of every browser installation disappearing.

- Settings now show the updated internal codename “Hanekawa Tsubasa” beside the version, consistently in the update entry and version details.

- Moved first-run Create vault, Open existing vault and Restore plugin backup choices to a separate entry page. Each choice opens its own form, while daily unlock omits these entries. Going back clears entered passwords and is unavailable while creating, importing or restoring a vault.

- Popup all-login search now filters and pages in the background, returning only 20 summaries per request. Search supports multiple terms across titles, usernames, websites and public credential labels, including accent normalization; superseded and locked responses are discarded. Archived/deleted exclusions, credential numbering, site policies and final fill authorization remain intact. The general item editor, MDBX source manager, attachment manager and KeePass history load on demand to reduce initial manager resources.

- Improved large-vault operations: ordinary Bitwarden sync diagnostics share the encrypted sync-result transaction instead of rewriting the vault again. Failed or cancelled adoption cannot record success; durable mutation receipts and conflict checks remain intact. The popup shows current-site logins before loading supplementary results, rejecting late responses after locking or changing context. Password copying reads only the selected item, and empty wallet queries avoid a full-vault copy. Lists with more than 20 pages use numeric page jumps to bound pagination components while preserving arbitrary page access, keyboard input and large text.

- Added Android enhanced V2 encrypted ZIP compatibility (PBKDF2-HMAC-SHA256, 600,000 iterations). Imports detect V1/V2 automatically; exports offer password-required V2 and keep V1 as the default. WebDAV preserves V2 when publishing record, attachment and history changes from a V2 snapshot. Unknown versions, unsupported parameters, incorrect passwords and tampered files are rejected. Format options and messages cover all eight interface languages.
- WebDAV attachment reads cache bytes per session instead of downloading and decrypting the entire file for each chunk. Locking, cancellation, provider removal and expiry invalidate late results and zero cached bytes. Caching is limited to 64 MiB per attachment and 128 MiB in total, with automatic clearing after five idle minutes.
- Completed interface translations. Password content blocks and complete copies, Passkey binding metadata, GPG fields, card face options, attachment preview and upload, and create-menu descriptions previously showed Chinese in every language. 284 messages that Japanese, Korean, German, Spanish, Russian and Vietnamese still showed in English are now translated.
- Fixed text concatenation: "Master password (optional)" and "Login · Favorite" have their spaces back, the built-in local vault name follows the interface language in lists and details, and the read-only website section is no longer labeled optional.
- The bundled browser MDBX engine now uses zip 9.0.5, which resolves the critical, high and medium GitHub advisories reported for zip 2.4.2. The complete-backup ZIP format is unchanged and was cross-read with zip 2.4.2. The optional Windows helper keeps zip 2.4.2 because its Rust 1.86.0 toolchain must match the reviewed core release.
- Adding a custom field to an API key that already has 64-bit string field IDs no longer creates an invalid ID that blocks saving.
- Development and release checks: `npm run check` now uses vue-tsc, so single-file component scripts and templates are type-checked. Fixed the MonicaDocs notification workflow, which failed on every run, and the weekly full-history secret scan; reviewed false positives are excluded by exact path and `verify:workflows` keeps the exclusions narrow. The development dependency minimatch is overridden to 11.0.4, so `npm audit` no longer reports the moderate ESLint toolchain advisory.
- Fewer redundant writes when nothing changed. Unlocking skips rewriting the locked-autofill cache when its content and the vault envelope digest are both unchanged; damaged or changed caches are rebuilt as before, preserving the digest binding and the minimized field projection. Repeated automatic-sync failures no longer rewrite the provider record or append identical diagnostics, while retry counters for queued mutations, recovery receipts, and the shared transaction for successful sync diagnostics keep their semantics. Reloading the extension and unlocking an unchanged vault no longer produces extra writes, and repeated failures no longer flood the diagnostic ring buffer.
