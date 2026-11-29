# MDBX 本地持久接入与原任务回归

2026-11-29。版本 1.0.105 / Host 0.1.6，未提交、未发布。A/B/C 已完成，独立复核在声明范围内通过。B 的初始冻结及下方历史矩阵保留；C-R1 修复、最终产物与限制见文末。

## 用户行为与持久边界

管理器普通保存及 MDBX Passkey 注册现在先持久保存加密意图，再等待 MDBX 本地事务及扩展投影完成。单条干净编辑不再要求完整 provider sync；云传输单独调度。成功不表示云端已收到，也不表示验证了物理掉电。

结果未知时保留原 scope、对象及凭据，恢复查询/重放同一意图；不删除已提交对象作为补偿。Passkey 完成还需核原请求、页面和解锁会话。原生成功但投影失败时保留恢复材料，重新解锁原库后恢复。原用户的特定 Passkey 故障环境没有提供；本次实际修复的是 JSON 参数默认 `credProps:false` 导致误转系统认证器，详见 [阶段 A 报告](passkey-first-wifi-20261129.md)。

首次 Wi-Fi 入口经过本机保护设置进入仅接收，需要可用的本机助手。传入数据先加密暂存，预览确认后采纳；取消、切方向和重启不能绕过旧暂存确认。空接收不弹零条确认。没有修改 Android/KMP 或操作真实用户库。

## 入口覆盖与源码

| 入口 | 接入与限制 |
| --- | --- |
| 管理器普通新建/编辑、批量及 popup/网页保存 | 现有 `SecureVaultService` 用户写队列统一进入 `local-write-coordinator.ts`；持久回执后更新投影。后台仍核调用方，网页不接触原生 handle。 |
| 密码组、内容块、HOTP、历史及项目移除/恢复 | 同一扩展业务操作冻结完整 before/after、队列和额外字段；一个 provider 的有界对象事务一起提交。原生最多 50 对象且有字节上限，超限明确拒绝；跨 provider 不承诺原子性。 |
| Passkey 注册/元数据 | `passkey-runtime.ts` 等待原生持久保存，unknown 保留同一 credential；原公钥验签、RP/origin/UV/UP/计数政策不放宽。 |
| 目录、附件、原生内容、复制/移动/完整备份 | 复用既有 native content/transfer/backup 事务及恢复回执，不重复执行普通队列。MOVE 的来源条件和既有保源边界保留。 |
| 旧 mutationQueue | 本地有界 `syncLocal` 沿用旧 operation scope，先恢复原请求再接受新编辑；不静默搬 backend。 |
| 同步 | 原生 CAS 与受保护投影合并处理编辑竞争；WebDAV/OneDrive 继续复用 immutable segment、checkpoint、blob 恢复，网络等待不占普通编辑队列。 |
| 读取 | `getItem` 针对选定 MDBX 原生对象读取，按来源和修订判断。多原生来源不擅选第一个，未知 schema/不支持类型保留并拒绝有损写入。列表仍使用受保护摘要/投影。 |

核心文件：`src/providers/mdbx2/local-write-coordinator.ts`、`local-write-journal.ts`、`src/security/secure-vault-service.ts`、`src/background/mdbx-runtime.ts`、`provider-sync-runtime.ts`、`passkey-runtime.ts`、`native/mdbx2-host/src/local_commit.rs`。共享核心的变更仅在扩展 vendored overlay：按稳定 operation ID 查询已存在事务，保留来源和补丁清单。

## 复合冲突与恢复

部分来源提交、其他来源拒绝或旧 epoch 过期时，原 journal 转为待审阅，保存每个来源的实际观察。失败投影从原状态构建，不发布旧 `fields.after`、未保存的本地草稿或其他队列，不复用旧删除/移动/授权证明。原项目整体继续受审阅保护；移除/恢复的 not-staged 判断也读取 native journal。

重新审阅读取当前各来源及项目成员，来源分别显示；之后编辑生成新意图，旧草稿仍加密保留。只读草稿禁止生成或复制 OTP、推进 HOTP 或读取当前附件，包括内嵌卡片与关联笔记；普通只读详情语义不变。已审阅草稿可通过不可撤销确认显式删除，仅移除该 journal，不改当前原生数据、ACK outbox 或其他意图。`supersedes` 仅用于追溯，没有恢复读取依赖。上限 32 条的容量出口是恢复/审阅后主动放弃不需要的草稿，不自动清理未知操作。

原生本地回执使用 identity + 双槽 + epoch。每 64 个已 ACK 终态可退役，保留所有 prepared/未 ACK；旧代未知 scope 拒绝，不能当新请求执行。初始空双槽可完成初始化，后续缺槽/损坏/缺 marker 不回退为旧 epoch。ACK 与投影一起持久化，每批最多八条，等待在普通编辑队列外，bind/解锁/后续操作可重试。

C-R1 复核发现已提交或已拒绝的意图在当前对象永久缺失时会反复读取失败。修复仅在原库身份核验和明确 `object-not-found` 后记录缺失，保留真实终态和完整草稿；临时 I/O、锁定、损坏和不支持读取仍保留未知。单组或所有组均有可确认结果时进入整项目审阅；不复活旧对象，不继续上层移除/MOVE清理。先核已知终态组，避免组顺序导致先执行未知删除。

缺失事实按来源/项目关联持久保存于加密 journal；仅这类记录使用 journal version 2，正常记录仍为 1，旧开发版本拒绝 2。扩展 schema 仍为 3，MDBX 磁盘格式及原生协议未变。该停止事实不会因对象重新出现、重启或重试消失；落盘失败也停止本轮。若其他来源仍无终态，则保留整笔 pending，当前没有安全自动解除入口：保留原 profile、原生数据库和扩展加密备份交维护者核对，不能删 journal 或清库。未来需要原生仅查询的 localBatch 结果确认能力；旧 `object.operation.resolve` 只查旧日志，不能代替。不能宣称所有此类恢复都可经审阅解锁。

任何未完成接收、native journal 或 ACK 都要求扩展 schema 3，旧扩展拒绝写入；清理单个子系统不使其他未完成记录降级。便携扩展备份保留加密写意图，但不包含完整 native 工作库及 Nearby transport 暂存。恢复仍需原 profile/数据库及独立完整备份，不承诺重装旧包无损回退。MDBX 磁盘格式、云目录和 KDF 未改变。

## 验证证据

原始证据位于本地独立任务盘，报告只记录合成环境和结果。自动化操作没有占用桌面鼠标。

| 批次 | 实际结果与范围 |
| --- | --- |
| b-all-units-60 | 369 文件、4772 项通过，436.02s；含协议、服务、迁移、同步、复制/恢复、Passkey、i18n。 |
| b-host-all-60 / b-host-local-62 | 全量 133/134，140.37s；一项旧 epoch 测试未先初始化空双槽。修正测试前提后 local_commit 7/7，23.13s。没有把首轮称全绿。 |
| b-host-clippy-63 / build-63 | Clippy 通过，14.34s；release 2m10s。之前 items_after_test_module 失败保留，移动测试模块后通过。 |
| b-wasm-64 | 固定 Rust 1.97.0/Emscripten 4.0.18，54.98s，WASM 6,554,209 字节；真实重建并核 provenance，未改清单冒充重建。 |
| b-capacity-unit-65 | 26/26，含容量不自动剪除、未审阅/锁定拒绝删除、删除 reviewed 后 ACK 与原生记录原样保留。 |
| b-check/lint/security-65 | 类型检查、lint、安全测试、护栏、命令审计及生产构建通过；安全 771/771、护栏 14/14、命令审计 29/29。 |
| b-upgrade-webdav-50 | 2/2，43.8s；相同 profile/扩展 ID/原密码/原生库/旧待写队列升级，以及真实 WASM + 合成 WebDAV 丢回复/重启。 |
| b-durable-edge-61 | 4/4，1.8m；engine harness、真实 offscreen 生命周期、草稿生产 UI、两个实际 Host 进程。 |

engine harness 使用生产 WASM 和实际 strict IDB，注入 abort、持久 commit 前停止 worker、持久 commit 后回复前停止 worker，原请求重放核 operation/commit ID。它不是完整管理页故障 UI；管理页投影 IDB abort 与 offscreen owner/后台 worker 生命周期另有用例。

两个 Host 用例实际并发同一请求，收到提交回复后停止其中一个进程，冷重开恢复未 ACK 事务，再执行 64 次提交/ACK 验证退役。它没有在 Host 核心提交与回复之间定点杀进程；纯协调器 reply-loss 注入也不替代这个硬故障窗口。没有物理掉电、磁盘损坏恢复或浏览器清站点数据保证。

失败记录全部保留：早期草稿 h2/h3 重名选择器、关联笔记缺 `note:` 前缀、合成解锁密码错误；旧 WebDAV 使用已替换组件标签；只替换 unpacked 文件仍跑旧 worker 的升级反例。升级测试现调用真实 runtime reload，确认新 buildId 后才验原库。修测试没有删保留数据、验签或持久性断言。

## 性能与体积

同机 Edge 158.0.4370.45，旧基线 b-baseline-02 与 b-edge-48；小库和有 500 次历史提交的库各 30 次单字段热更新。旧版必须显式 provider sync 才到原生持久边界，新版保存返回已经到该边界；均逐次独立 reveal 核内容。

| 工作负载 | 旧版 p50/p95 | 新版 p50/p95 |
| --- | --- | --- |
| 小库 | 39.79 / 52.49 ms | 41.12 / 59.60 ms |
| 500 次历史提交 | 48.99 / 62.30 ms | 41.25 / 65.18 ms |

主表采用最终串行 b-performance-72，小库中位和两种工作负载的 p95 均比旧基线高；仅 500 历史的中位下降。较早 b-edge-48 的小库 38.26/53.22ms、500 历史 38.73/61.03ms 留作历史证据。这不是 KDBX 同条件对照，没有降低 KDF、减少历史或只计算排队耗时。最终整批 b-final-edge-66 同时运行 Firefox，50.22/63.66ms 与39.13/69.62ms 不作为独立性能结论。新增加密意图、原生 CAS/回执和投影确认有成本，未减少安全边界以追求数字，不宣称全面提速。冷/热解锁、网络同步的 30 样本分位、峰值内存、完整逐次网络和 IDB 字节没有完整采样，不能从热保存耗时推导。后续 C-R1 修复的分支未重新采集性能分位，72 批是该修复前的冻结测量。

## 最终复核状态与限制

最终矩阵如下；原始清单和冻结 SHA 保存在本地 `tasks/B/freeze-final-72.json`。支持范围仍限合成数据、Windows 测试机；真实云服务、真实用户网站、OEM/硬件认证器、Android 对端与 SDK 4.0 未验。本轮没有提交、推送、标签、发布或操作用户库。


## 最终产物及补充验收

- B 阶段冻结生产构建 ID `e36ad1627f974fdf11a3`，由 b-security-65 执行；到 freeze72 期间只补测试、文档和 Firefox 测试环境参数。之后 C-R1 修改 TS 协调器与 journal，最终构建见文末。
- b-final-edge-66：31/31，6.6 分钟，实际 Edge 158.0.4370.45；含首次 Wi-Fi 8、Passkey 5、引擎/路由/offscreen/WebDAV/内容/草稿2/Host/升级/普通编辑与两处投影 abort/附件3/批量迁移。8 个 Native Messaging 注册回执全部 restored=true。
- b-compound-ui-68：网页真实提交→保存提示关闭→立即原生 reveal 通过；复合编辑测试因旧路径未打开新增凭据组的独立内容弹窗失败。修正操作流程后 b-compound-ui-70 单项通过，7.1s：真实编辑器修改、增加密码和凭据组，四条原生对象同一 commit，320px 可操作，原密码冷重开内容和 revision 保持。没有用显式 sync 才兑现保存。
- b-chrome-69：实际 Chrome 158.0.8127.38，warm/cold worker/reload/MDBX browser 四项 4/4，15.2s，原公钥验证新挑战签名。
- Firefox 155.0.1：b-firefox-66 核心 acceptance 11 项通过，含真实 MDBX 完整导出/重导入、网页 Passkey/锁定认证、浏览器重启保库。随后附加 UI 脚本因缺失相邻 CLI helper 文件失败；b-firefox-ui-67 显式排除并报告该 CLI 项，其他7项通过，使用本次新构建 MDBX Host。此 UI harness 合成 native WebAuthn，不能当硬件认证器实测。CLI 本轮未验证。
- 草稿真实 UI 已验 TOTP/HOTP/绑定 OTP、内嵌卡片/关联笔记、附件零请求及锁定拒读；已审阅草稿八语言、320px/200% 字号、深浅主题与取消/确认删除通过。已查看中文正常卡片、德文大字裁图和320px复合编辑截图；没有声称逐页逐语言人工目检。新增140条中文文案在其余七个字典均有值。
- 工具链、末次 lint、docs index 与 diff 空白核对通过。文档索引首轮漏更新分组总数导致2/3，修正计数后3/3；保留原失败。
- 现有完整备份证据为最终生产 UI 文件导出/独立导入、Firefox 完整文件恢复及 engine harness 的附件/原凭据恢复。历史 Android `edge-passkeys.mdbx` 输入不在当前磁盘，未运行依赖它的旧 `mdbx2-complete-backup-real`，不计为通过；没有改 Android 重新造输入。

Host release 10,687,488 字节，SHA256 `c6f78b9a6c44224b8be4894d1a62055fbe00efe8cd0ac8d17a6624fe59984660`；WASM 6,554,209 字节，SHA256 `77ee72dea13d6f573f9a103f23ec6a0975d52ce6dd3f50aaf75b9da8727cd4bc`。Host Rust1.86.0；WASM Rust1.97.0/Emscripten4.0.18；来源 pin/补丁/源码 inventory 均校验。

历史 freeze72 的 dist 总计28,515,340字节，Firefox dist28,515,097字节。本地开发 ZIP 使用 `package-release.mjs --allow-dirty`，验证也明确使用 `--allow-dirty`；它不是 clean-source 正式发行。首轮验证漏此参数主动拒绝，补参数后成功；未改验证规则。历史 freeze72 ZIP SHA256 `96078a7bf9efc50f5f7d5f0666fc870293c448c514459ecb894fde31feed55c6`。当前82产物见下文。未安装到日常配置、提交、推送或发布。

任务证据超过2GiB的部分是唯一基线、每批合成 profile、失败 trace、恢复数据和增量构建缓存。均在近期保护内，复用同一Host/WASM target；没有可核实的废弃 APK/mapping，回收0字节。最终 storage.json 记录位置和占用。公共模拟器未操作。

## C-R1 修复后验证

最终产品构建 `8918aeffc9f7479c96ca`，来自 c-security-build-81，Host/WASM/provenance 与 freeze72 一致，没有改 Rust、原生协议、SDK 或 MDBX 格式。2026-11-29 08:12 独立复核重新计算3195源码和两套各1160产物文件，连同Host/WASM/provenance/开发ZIP全部匹配freeze82；C-R1在声明范围内关闭。

当前 freeze82 的 dist 为28,522,945字节、Firefox dist为28,522,702字节、开发ZIP为15,219,153字节，ZIP SHA256 `d68e884b1b6b1600b8dc03a31ca78bdb4bf854b7db6bf5dea6a2fe340eed4b3a`。最终验收后仅更新本文结论及产物标注，补充清单绑定原freeze82；产品源码和构建不变。

- c-r1-red-73：旧代码两种实际服务恢复路径失败（提交回复丢失／投影 abort 后当前对象缺失），其他六个负向检查通过。
- c-r1-final-unit-81：8 文件131项通过。涵盖 committed/rejected 后精确缺失、其他读取错误保持 pending、原库身份、完整草稿、多个已终态来源、未知删除组优先排序、缺失事实落盘 abort、加密备份带标记保留、重建服务与对象重新出现、owner-removal runner 不执行、migration/crypto/i18n/docs。条件原生夹具模拟合法缺失，不是硬故障或真实 WASM 永久 purge 实测。
- c-r1-unit-76：新增备份重排夹具漏传原库 currentPassword，2项验证失败；补正确合成原密码后通过。原日志保留，未更改产品密码验证或放宽断言。
- c-check/lint-81、c-final-lint-82、c-docs-82 和 diff 检查通过；c-security-build-81 安全771/771、护栏14/14、命令审计29/29及产物检查通过。c-security-build-78 是持久标记前的历史构建，不代替81。
- c-edge-82：9/9、1.5分钟。真实网页保存、多账号四对象同提交、两处扩展投影 IDB abort 冷恢复、Passkey warm/cold/reload/MDBX browser/native 与原公钥验证新挑战通过。
- c-draft-83：2/2、18.0s。生产UI导入version1待审阅及version2带缺失标记的已审阅草稿，动态OTP/附件请求保持零；保留八语言、大字号、窄窗、锁定和显式删除验证。82批筛选表达式未包含这两项，因此单独执行83，未称82已覆盖。
- c-chrome-83：MDBX browser Passkey 注册/验签1/1、6.6s；c-firefox-82：Firefox155.0.1核心11项通过，含真实MDBX保存、完整加密导出/导入、Passkey、锁定及浏览器重启保库。CLI仍沿用前述未验证限制。
- c-package-82 / c-package-verify-82：正式脚本的 `--allow-dirty` 本地开发包和两次独立一致性校验通过；无发布。

原生 runtime 未公开 `purge_tombstone` 桥接，本轮不为造端到端证据扩展原生接口。多组未知无自动恢复出口、Host核心提交至回复前定点kill、真实用户站点/库/云及物理掉电等限制继续保留。旧 freeze72 与失败全部保留，新冻结在本地 `tasks/C/freeze-final-82.json`。
