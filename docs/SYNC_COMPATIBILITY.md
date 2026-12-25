# 自动同步与 Android 兼容

扩展的 Wi-Fi 类别选择适用于当前浏览器的手动、自动和首次接收。整项筛选，登录项所含的备注、内嵌验证码、历史和附件随该登录项传输。限制类别时，本机助手对完整扫描后的加密传输副本裁剪；不从库中移除记录，不发送独立的未选项目或其专属附件。部分同步跳过删除和回收站记录。来端仍可能把未选类别传到电脑的临时接收区；助手在合并到同步副本之前过滤，不将其写入目的密码库。取消勾选不清理过去已接收的项目。若此前未完成的接收含现在未选的类别，须恢复原范围再审阅。旧助手不支持范围限制时会停止，不会退回全量发送。

如果所选项目明确关联了范围外的独立记录（例如登录项绑定到单独的笔记），按类别互传会提示同时勾选关联类别或取消原类别，再重试。不会为传输改写原记录的关联或同步版本。

适用版本：正式版 0.1.37（汇总原 0.1.40 本地开发阶段的同步改动）。最后核对：2026-09-14。

## 用户可见行为

“设置与备份 → 自动同步”默认开启，只影响当前浏览器，不写入 Android 的数据库或首页设置。手机把修改上传到双方连接的共同服务器后，插件自动读取，管理页的列表、已打开的详情和 Popup 会刷新。本机编辑保存到加密库后，会合并短时间内的操作并安排上传。

正在编辑的草稿不会被后台刷新覆盖。保存时若同一条目已经变化，保留草稿并提示重新打开最新条目；不会静默覆盖手机的新内容。不同密码源分别调度，最多两个源同时同步，每个源的同步串行执行。失败重试带退避并遵守服务器的 Retry-After，重新联网后可立即恢复普通网络失败的同步。

锁定 Monica 后停止通知连接和自动同步。单独锁定 KeePass 或 MDBX2 数据库时，该源也会暂停，后台重启不会解除这个暂停；用户重新打开数据库后恢复。后台同步与列表刷新不延长无操作锁定时间。关闭自动同步后保留手动同步。

MDBX 的 WebDAV 检查会先收发增量段，包括读取审计。为了避免空闲检查本身反复产生 Multi 审计，扩展在同一解锁会话内核对库身份、全部分支头、同步状态句柄、上次成功时间和本地条目摘要。匹配且没有待写、冲突或阻塞时才跳过重复解密。标签单独提交也会使分支修订变化。锁定或后台重启会丢弃这份检查记录，旧助手不支持修订检查时仍执行完整读取。检查记录只保存在内存，不用于授权读取或确认待写操作。

首次移入 MDBX 默认目录时，扩展会核对活动目录与回收站。两者均为空才允许引擎随首笔写入创建根目录。已有目录却无法唯一识别根目录时停止移动。目标写入、回读和附件核对完成后才允许删除来源。

Bitwarden 按 UTC 比较修订，保留服务端的亚毫秒精度。写请求仍发送服务器给出的原始时间。旧客户端若只留下毫秒基线，且有待上传的修改，不能以「同一毫秒」认定没有冲突；无待写的项目可在完整同步后取得精确基线。还原操作前后均从条目详情核对身份、回收站状态和加密内容；未确认时保留待写操作。个人附件只读取目标 Cipher，但仍验证上传后的字节。文件夹列表的活动条目计数、删除文件夹后的路由核对以及组织附件所需的密钥仍可能需要整库读取。

普通条目变更会取消旧的填充选择；只有焦点仍在原字段或菜单时才重新查询。锁定、换会话、改填充策略和已关闭的菜单不会自动重开。重新查询不会自动填入凭据。候选摘要在同一次读取中生成并核验；已点选的登录项若遇到其他记录提交，只有同一解锁会话、所选记录及关联验证码、网站/字段策略和授权均未改变，才会发送一次填写请求。

文件夹、Collection 和附件操作成功，只确认各自修改的部分。如果另一端同时修改了条目正文，Monica 不会用这次操作的回执把旧正文标成最新版。只有本地各关联条目的修订和加密原文都能核对时才推进基线；否则由正常同步读取新内容或报告冲突。已排队的本地编辑不会被附件回执清除。

## 四种来源

| 来源 | 手机修改后的接收方式 | 增量边界 |
| --- | --- | --- |
| Bitwarden / 标准 Vaultwarden | 官方 SignalR WebSocket + MessagePack 通知；从认证 API 读取对应 Cipher | 正常单条通知仅下载并解密该 Cipher。首次打开、重连、账户上下文变化或修订补偿仍需 `/sync` |
| MDBX + WebDAV | 空闲时前后台约每分钟检查，另有编辑、唤醒和手动同步 | MDBX3 沿用不可变分段、检查点和 blob 路径。MDBX1 和 MDBX2 升级只改工作副本，不改远端初始库。旧读写器不能打开 MDBX-3，新旧客户端混用前需确认协议兼容性 |
| KDBX + WebDAV | 同一检查周期，先检查远端 ETag | 未变化不下载、不重新投影。变化后传输完整 KDBX，并按原三方合并及 ETag 条件写入处理冲突；不支持网络上的逐条文件增量 |
| Monica Android ZIP / 加密 ZIP 快照 | 检查最新快照名称与 ETag，存在新快照才下载 | 仍是整包备份。手机必须先发布新快照，插件本地修改也写入新快照；不能称为条目增量或 Android 自动恢复 |

手机本地库的全量恢复副本没有共享同步身份。把同一个备份恢复到两端，不会因此自动建立同步；需要两端明确连接同一个 Bitwarden 账户或 WebDAV 数据库位置。

Android `WebDavHelper` 当前普通改动备份默认有 **2 分钟静默期、15 分钟最小上传间隔**。这段时间数据还未到服务器，插件无法提前读取。Bitwarden 本地修改桥接到前台同步控制器或即时 WorkManager；MDBX2、KDBX 也需手机侧完成自己的上传。

15 秒是页面可见时的检查间隔，不是全链路延迟保证。Chrome/Edge 的后台暂停、浏览器关闭、锁库、网络、服务器和手机上传调度都会影响接收时间。当前 Manifest 最低 Chromium API 版本为 128（无损 JSON 读取和真实侧栏要求）；WebSocket 心跳可保持通知 worker 活跃，每分钟 alarm 仍提供兜底唤醒。本次互通实际浏览器验收使用 Microsoft Edge。

## Bitwarden 的实现与恢复

[旧版 Vaultwarden](https://github.com/dani-garcia/vaultwarden/blob/1.32.7/src/db/models/cipher.rs#L264-L272) 会在 `data` 中重复返回名称、备注、自定义字段、密码历史和分类字段。扩展只在名称、类型和每个重复字段均可核对时使用外层字段，按原有条目密钥和认证流程解密。编辑时提交更新后的分类字段，由服务端重新生成副本。若副本含独有数据、字段冲突、混入密封文档或带有 `partialData`，扩展保留本地记录和待同步操作，跳过该项写入。

新版个人账号支持带独立盐的 PBKDF2 和 Argon2id 解锁。扩展用解锁得到的签名密钥验证 ML-DSA-44 账号安全状态和公钥签名，并核对 RSA 密钥对。签名、版本或密钥 ID 不一致时中止，不能退回旧密钥。原有账号不会自动转换。

新版个人库新建条目使用独立的 XAES-256-GCM 密钥。编辑密封条目时保留原有条目密钥和可匹配的未知字段，拒绝混合表示或无法无损合并的数据。附件兼容新版密钥包装下的旧式文件内容，尚不支持直接使用新算法加密的文件正文。尚未接入 ML-KEM。

预登录支持旧版平铺字段和新版 `kdfSettings`。两套参数同时返回时必须一致。扩展仍限制 Argon2id 内存为 128 MiB、并行度为 4、内存与迭代次数的乘积为 512 MiB，超过任一上限都会中止登录。

连接时可按服务区域打开网页保险库注册。已连接来源的「账号安全」可打开相应服务器的主密码和 KDF 设置。请先确认网页中登录的账号，修改后在原来源重新登录。实际操作由网页保险库完成，自托管服务器需提供对应页面并允许相关操作。链接不携带账号和登录信息。扩展保留本人登录时的邮箱验证码，不处理其他设备的登录审批。

跨库复制到新版个人库时，扩展重新生成条目密钥并密封内容。复制回旧版时，按目标格式重新加密字段并重建网址校验值。无法无损转换的未知字段、已启用但目标格式不能保留的登录设置、部分密封数据都会阻止复制，保留来源。模拟回执丢失后重启，用密封文档中的操作标记识别已创建条目并核对内容和附件。

[官方 SDK 合成向量及版本](../src/providers/bitwarden/fixtures/README.md)覆盖账号签名、Type 7 和密封文档。另用 Android 普通版和 F-Droid 生成的两份合成数据，在隔离浏览器中通过本地模拟服务完成登录、同步、编辑、上传、锁定、解锁及再次同步。独立读取器确认回写后仅标题发生预期变化，条目密钥保持一致。此项未连接真实云账号。

- US 使用 `https://notifications.bitwarden.com/hub`；EU 使用 `https://notifications.bitwarden.eu/hub`；标准自托管使用 `<vault>/notifications/hub`。协议依赖固定为官方使用的 SignalR 10.0.0。
- 通知只用于唤起读取，不直接导入通知载荷。过滤其他用户与本机 context；Cipher 变化通过 `GET /api/ciphers/{id}/details` 验证，删除也先重新 GET，防止乱序删除通知误删已经恢复的条目。
- 增量覆盖在完整远端内存基线上，绝不把局部结果当成全库。保留完整父 Cipher、其他 FIDO2 凭据和未知字段。只有变化的 Cipher 需要重新解密与计算来源指纹。
- 通知可用时每 5 分钟核对账户 revision；通知不可用时约每分钟检查。每 15 分钟强制完整上下文核对；修订不变不下载全库。revision 在完整下载前读取，下载期间的新变更不会被错误确认。
- 首次解锁、worker 重启、重新连接、密钥或服务器变化都重建基线。缓存只在解锁期间存在，最多 4 个账户，每个不超过 20,000 条 Cipher / 16 MiB JSON；超过上限安全退回完整读取。
- 有待写修改或持久回执时先完整读取，继续使用原有加密队列、回执恢复、版本冲突及异常空库保护。单次最多处理 100 项，剩余批次继续安排。
- 新文件夹、组织密钥及其他全库通知会先刷新上下文。单 Cipher 更新后不擅自提高全库 revision 水位；下一次校对仍可能完整读取，这是漏通知恢复的保守边界。

历史非零 Bitwarden Passkey 仍先同步、递增并确认服务器写入后签名；后台同步占用源时等待并支持取消。零计数凭据保留离线路径，只更新本机使用统计。非零计数并发限制及高水位保护见 [Passkey 审查后修补记录](PASSKEY_COUNTER_REVIEW_FOLLOWUP.md)，自动同步不能把服务端的版本容差变成严格 CAS。

## 数据与安全边界

自动同步开关在本机 `chrome.storage.local`，单库暂停在 `chrome.storage.session`。解密缓存仅在 worker 内存；令牌和远端凭据保存在原有加密密码库中。通知库禁用传输日志，避免 WebSocket URL 的 token 被记录。页面端口只广播 `vault-changed`，不广播条目或密钥；发送者限制为扩展自身管理页和 Popup。

后台合并前校验密码源身份，拒绝把旧服务器请求的结果应用到已改配置的新来源。确认删除也不能抹掉读取期间产生的本机编辑。取消、断线、存储失败及冲突继续保留待处理数据；没有以清空队列来换取“同步成功”。

## 核对来源

Bitwarden 固定参考提交：`e40ce6f08ebf963db3561464e77b4defe05247e8`。本轮实际读取该提交的远端官方文件核对协议和 API：

- [SignalR 连接](https://github.com/bitwarden/clients/blob/e40ce6f08ebf963db3561464e77b4defe05247e8/libs/common/src/platform/server-notifications/internal/signalr-connection.service.ts)
- [API service](https://github.com/bitwarden/clients/blob/e40ce6f08ebf963db3561464e77b4defe05247e8/libs/common/src/services/api.service.ts)
- [官方通知分发](https://github.com/bitwarden/clients/blob/e40ce6f08ebf963db3561464e77b4defe05247e8/libs/common/src/platform/server-notifications/internal/default-server-notifications.service.ts)

本地 Android 源码核对：`BitwardenMutationSyncBridge.kt`、`BitwardenSyncWorker.kt`、`Mdbx2RemoteSyncCoordinator.kt`、`RemoteKeePassSyncService.kt`、`KeePassRemoteUploadWorker.kt` 和 `WebDavHelper.kt`。本轮没有修改 Android 生产代码或改变跨端数据格式。

合成数据验证与安装包记录见 [0.1.40 验证](verification/VALIDATION-0.1.40.md)。这些结果不代表已使用真实 Bitwarden 云账户或 Android 真机进行联网验收。
# Nearby 接收恢复与旧扩展回退

首次 Wi-Fi 导入需明确确认；常规设置页的自动接收沿用用户已有选择。未确认暂存跨取消、模式变更、对端变更和重启保留，恢复时重新审阅。保存成功依据应用回执及持久完成证明，不能仅依据 transport pending 已为空。

有未完成接收授权时，扩展加密载荷使用 schema 3，旧扩展会拒绝打开；处理完成后恢复 schema 2。此门控不改变 MDBX 文件、同步协议或 KDF。不要在待处理期间降级、清空 profile 或覆盖恢复。扩展便携备份只携带已保存的应用内容；恢复会撤销原设备接收授权，并要求重新配对。原 transport 暂存及其恢复材料仍在原配置，需继续保留。

While receive authorization is pending, the encrypted extension payload uses schema 3 to reject older writers. Completed state returns to schema 2. Portable restoration revokes authorization tied to the original replica and requires fresh pairing; it does not transfer the transport staging database. Preserve the original profile and encrypted backup until recovery is complete.
