# Passkey JSON 参数与首次 Wi-Fi 导入

状态：阶段 A 首轮结果经独立复核发现两个接收恢复缺陷，补修及修后验收已完成，阶段 A 已经独立复核确认；原用户特定环境未复现。阶段 B 持久保存改造与最终独立复核见 MDBX 原生接入报告。未发布。版本保持 1.0.105，本机助手 0.1.6。

## 修复与边界

浏览器 `PublicKeyCredential.parseRequestOptionsFromJSON` 会在空 `extensions` 中补入 `credProps:false`。原接管策略将其作为不支持的参数，转交系统认证器。生产扩展反例在修复前无法出现 Monica 登录提示；修复后同一注册公钥验证新挑战签名成功。现在只忽略已知且关闭的 `credProps` 和 `enforceCredentialProtectionPolicy`；未知参数和不支持的启用参数仍交回原生。没有调整 RP/origin、UV、计数、高水位、BE/BS 或密钥格式。

原反馈没有提供站点、浏览器、来源或具体失败阶段，因此这里只确认上述已复现问题，不能宣称已经复现用户的特定环境。

首次页面新增「通过 Wi-Fi 导入」。沿用主密码／设备密钥保护后创建本地接收目标，再进入既有 Nearby 管理页，设置仅接收、关闭自动同步。保护页与接收页说明需要本机助手，并提供既有组件安装说明、文件导入和稍后处理。URL 中的引导标志支持当前页面刷新后继续；关闭页面后也可从设置与备份重新进入。失败和取消不清库，普通 MDBX 文件使用仍不要求助手。

仅接收流程将传入内容暂存在加密传输副本，展示数量、附件和对端，明确确认后才采纳到应用库并发送确认。确认绑定会话、源摘要和待接收内容摘要，锁定、取消、切源或内容变化使旧确认失效。确认后直接采纳已审阅内容，不再次合并未经审阅的数据。来源保留；未知或不兼容内容仍按现有有界 codec 拒绝，不伪造可用的便携 Passkey。大批次保留既有逐批回执恢复语义，不承诺跨整个传输的原子性。

## 验证记录

- 真实隔离 Edge：旧版 JSON 参数登录反例失败；修复后注册、新挑战登录、RP 哈希、origin、UV/UP 与原公钥验签通过。
- 初始 Passkey 基线 10 通过、1 个 Bitwarden 删除同步断言失败。原包行为复测通过，未定位首次失败原因，不能将其算作本次已修复问题。
- 首次入口缺助手、设置前取消、设置后保留已有合成条目、刷新继续及锁定解锁通过；真实两个 Edge 实例经 Native Messaging 完成配对、预览、确认接收及刷新保留。
- 首次入口全部 8 种语言在 320px、200% 字号、深浅色、减少动画和键盘激活下通过自动检查；已查看中英德代表截图。设计 Canvas 三个画板已实际打开并检查。图片和浏览器配置仅留本地。
- 107 项 coordinator/owner/Passkey 策略测试通过，含实际待接收记录在确认、取消、锁定、源变化及待接收内容变化下的采纳／拒绝；安全套件 771 项、lint 护栏 14 项、运行时命令审计 29 项通过。生产构建及安全产物审计通过。
- 实际 Firefox 生产包通过启动、MDBX WASM 持久读写、完整备份、网页 Passkey 注册／认证、锁定安全窗口和浏览器重启后带库解锁。

首轮生产构建标识 `1cf2309b8116fa7e49e3`（下文首轮矩阵保留历史记录；复核补修构建见末节）。Edge 核心 8 项整批通过（首次 8 语言、缺助手、真实接收与重复同步、取消刷新再接收、已存后确认前断连并冷启动、Passkey warm/cold-worker/reload）。MDBX browser 与 native 两个来源另外通过注册→显式同步→来源 revision→新挑战原公钥验签；这仍是阶段 A 既有显式同步边界，注册返回前原生持久确认留给 B，不提前声称完成。

| 验证 | 实际结果与限定 |
| --- | --- |
| JSON 参数旧反例 | 修前失败，修后通过；不是用户原网站复现 |
| 最终 Edge 核心 | 8/8，1.7 分钟，真实生产扩展与 Native Messaging |
| Bitwarden 计数 | 10 个模式通过，合成 transport；零离线、正历史、同步中、失败、取消、发现和三类回退保留原断言 |
| 其他来源／算法 | 本地正历史及重启 1 项；KeePass 离线双副本与取消/锁定/导航/换钥等 7 项；本地/KeePass/合成 OneDrive RSA 注册 3 项；加密 Android 格式 ES256/RS256/PS256/Ed25519 合成导入 1 项。未跑 Android 对端 |
| Chrome / Chromium | 实际 Chrome 158.0.8127.38 四项 4/4（13.5 秒）：warm、cold-worker、reload、MDBX browser；Chromium warm/cold-worker/reload 也通过。Chrome 首轮 1/4，另三项因旧加载方式没有启动扩展而超时；统一隔离开发者模式/CDP 加载后通过，无产品宽松开关 |
| Firefox 155.0.1 | 生产包注册/登录/锁定解锁/原库重启等既有 acceptance 通过；最后 Nearby 待采纳内容二次校验仅 Edge 重跑 |
| 单元和静态 | nearby/passkey/i18n/docs 502 项通过；最终补入 late-pending 后 coordinator 59 项通过；安全 771 项、护栏 14 项、命令审计 29 项通过；lint、check、生产 build 与 diff 检查通过 |

失败历史完整保留：最初 Wi-Fi 按钮／状态选择器错误；扩展重载关闭自己的管理页而测试仍调用旧页；重复同步未关闭结果弹窗、取消后 sender reload 未重新导航；9 个旧 Bitwarden 测试遗漏凭据要求的真实主密码窗口。均修测试流程且保留验签／计数／来源断言后通过。Chromium/Chrome 未打包重载多次失败，独立读取浏览器扩展状态确认 `unsupportedDeveloperExtension:true`；只在任务隔离配置启用开发者模式后重试，不改用户浏览器或产品权限。

一次早期全局测试超时跳过异步 finally，临时 Host 注册残留。核对本任务路径和最早原值后恢复；加独立 afterEach 清理，最终每个 native 测试均记录 restored=true。测试不强行停止其他进程。

## 构建与复核入口

- 从源码重建 WASM：Rust 1.97.0、Emscripten 4.0.18，Release 6,489,226 字节；provenance 检查通过。
- 本机助手：Rust 1.86.0 锁定 release 构建 3 分 33 秒；验收使用新编译程序，SHA256 `ac2f9ba8174d862e9866963371604503159cd08b46b1168f158840c7dc667684`。没有原生源码、磁盘格式或 KDF 变更。
- 复核命令：`npm run lint`、`npm run check`、`npm run test:security`；`npx vitest run src/nearby src/background/nearby-owner.test.ts src/passkey src/docs-index-coverage.test.ts src/i18n`；生产构建后运行 `first-run-wifi.spec.ts`、`passkey-json-options.spec.ts` 及上述来源矩阵。Windows 使用实际 Edge；Chrome 可为 JSON 测试指定 `MONICA_E2E_CHROME_EXECUTABLE`。大体积 profile 和日志通过现有 fixture 的 evidence root 环境变量放独立任务盘。
- 旧网页在扩展重载后须刷新才能连接新 content bridge；不自动重载用户网页。旧请求不会返回有效凭据，原库和凭据保留。此限制已验，未实现无刷新热接管。
- 本轮网络仅合成 transport、局域网两个独立 Edge；没有真实云端变更、物理掉电或真实硬件认证器验证。

只使用合成数据和隔离浏览器，未访问真实账号／用户库，未操作 Android、真实硬件认证器或真实云端。本轮没有提交、推送、标签或发布。

## 独立复核后的接收授权修正

首轮的确认只保存在内存。复核确认：取消后切到仅发送或双向，持久 transport pending 会被当作可直接恢复的内容；完全空的接收也会弹出零条确认，阻塞自动下一轮。新增三个协调器反例修前全部失败。旧生产包的真实 Edge「取消→退出引导→仅发送→再次同步」没有再次预览，却显示「已保存 1 条」，因此首轮报告的取消保护不能覆盖这条路径。

修正后，首次引导通过 prepare 明确要求接收确认；普通设置页原有自动接收政策继续生效。合并传入数据前先加密保存 staging，绑定 replica、provider、scope、对端及配对身份、来源摘要和原 transport revision；读出完整 pending 后保存 awaiting/approved、不可变内容摘要及逐记录证明。旧 pending 和中断的标记不随方向或对端变化获得授权。恢复时先审阅旧暂存，确认采纳后才合并本轮传入内容，必要时再审阅；界面说明旧内容可能来自不同设备。

应用保存回执经过核验后，先把逐记录完成证明持久化，再移除 transport pending。恢复不把 approved 或空 pending 当作应用成功。未核实的预期内容缺失、摘要变化及无法解释的 transport revision 变化都会停止并保留材料；部分已保存内容按原回执确认，剩余内容重新审阅。只有完整读取证明无待处理内容，或全部预期记录已有应用证明，才结束无变化同步，不创建空确认或业务写入。

存在待确认接收状态期间，扩展加密载荷使用 schema 3 门控；旧扩展拒绝打开，而不是忽略新授权状态继续写入。处理完成后恢复 schema 2。MDBX 磁盘格式、同步协议和 KDF 未变。便携扩展备份保留原加密文件；恢复到另一配置时只恢复其中已保存的应用内容，移除与原 replica 绑定的接收授权并要求重新配对。它不包含 transport 暂存或完整 MDBX 文件，待接收内容仍需保留原 profile/设备恢复，不能据此清理原配置。

修后定向单元记录包含：切模式、重建 service/coordinator、换对端、merge 已完成但响应丢失；201 条内容在第二批前中断；应用写入后、完成证明后、transport 标记后中断；预期内容缺失；首次空源与普通自动仅接收连续两轮；便携恢复及原备份不变。75 项通过。修后真实 Edge 8/8 全部通过（2.4 分钟），见以下冻结结果。中间 Edge 接收已保护但确认后原 preview revision 过期的失败仍保留；已改为采纳旧内容后重新读取本轮 preview，并保留独立删除确认。


复核补修最终生产构建为 `a5c3caa87f88199c1422`。`a-review-edge-13` 的 8 项包含八语言入口、缺助手/取消保库、正常及重复同步、取消刷新、取消后仅发送、取消后冷启动再仅发送、空源和应用保存后掉确认再冷启动。冷启动用例还通过正式主密码再认证导出，将含 schema 3 的备份交给实际上一版隔离扩展；旧版拒绝恢复且原有合成条目保持不变。没有绕过导出认证。三张 retained-consent 截图保留，其中冷启动仅发送截图已查看，清楚显示尚未采纳及需要重新核对旧暂存来源。

最终 `a-review-security-10` 为 771 项通过、14 护栏与29命令审计通过，生产构建与产物安全审计通过；`a-review-lifecycle-11` 为75项通过，`a-review-proof-05` 为409项通过。全量 lint08 与末次聚焦 lint12通过；最新E2E夹具仅修正式再认证导出调用，产品源码仍与 build10/security10 一致。之前 edge10 的冷用例停在已禁用的旧导出命令，未执行冷恢复断言；该失败保留，本次走生产认证流程后通过。每个真实助手用例的临时注册都恢复并留有 restored=true 回执。

最终源码与 dist 清单另存本地 `tasks/A/freeze-review-13.json` 和 `results/a-review-dist-files-13.json`，首轮冻结不覆盖。阶段 A 后续独立复核已接受此冻结结果（REVIEW-A-FIXES.md）。此结果不代替阶段 B/C 的最终验收。
