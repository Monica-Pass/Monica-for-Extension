# 扩展兼容版本最终验收

版本1.0.105，运行时构建 e034cfa7dc4b1f00269d，工作分支 codex/extension-staged-improvements。未创建标签、GitHub Release、商店提交或 main 推送。用户日常 profile、账号及数据库未参与；没有 Android/KMP 仓库或设备改动。

## 已执行

- 完整 Vitest：377文件、4840项通过，379.60秒；真实KDF和加密边界保留。最终类型检查、lint、运行时产物安全审计、工具链/lockfile/工作流及原生来源验证通过。构建单测8通过、1项Windows符号链接权限测试按原条件跳过。
- 最终安装版 Chrome：4/4、29.7秒，覆盖暖页、冷worker、扩展真实重载后旧页提示与刷新后注册/验签、浏览器MDBX持久记录。第5阶段另有Edge18/18的ES256/RSA、RP hash/origin/UV、取消/锁定与原生验证器回归。
- 最终安装版 Edge：20个不同方法均取得通过。首批19/20、6.4分钟；native升级夹具误把未绑定文件句柄交给浏览器路由而被拒绝。修为由实际Native Host打开自有合成文件再接入其vault句柄后，browser/native两项升级复测2/2、28.5秒。未改生产路由或放宽断言。
- 升级基线55b6fcad97762d7298aff119c10fa8dbc7ffcf66的1160个文件全部匹配历史SHA清单。两种后端均使用同profile、同扩展ID、原主密码、原库handle和原生对象；迁移前断言待写项目没有remoteId，迁移后真实原生reveal内容及保留连接通过。
- 首次Wi-Fi八项：八语320px/大字、助手缺失、取消、真实助手配对/接收、重载、切发送、冷启动、空结果和保存后ACK丢失。没有自动弱化首次保护或绕过接收确认。
- 原生恢复：双真实Host进程竞争、提交至回复前退出、停止持久化至回复前退出、旧Host拒绝重放；生产恢复界面不可用来源保留、冷重开、旧reader拒读和锁定清显示。
- 冲突比较/统一备份：真实生产界面授权读取、遮罩、合并/两份/过期选择/锁定清除，以及独立新profile恢复完整加密MDBX、历史和附件、损坏拒绝、commit成功丢回复后重试无重复、完整浏览器冷重开。
- 合成WebDAV：真实WASM和原生格式/附件/Passkey通过丢回复与完整重启；合成OneDrive：取消登录、选择真实加密KDBX、自动发布、断连修改保留、重启及恢复。微软网络与云账号为模拟，不等于真实服务验收。
- Firefox155.0.1：核心11项和附加UI7项通过。包含真实扩展/私有引擎、MDBX文件SHA导入导出、Passkey注册/认证/锁定验证窗口、原生handoff取消、实际Windows助手Native Messaging、sidebar租约和浏览器重启。CLI独立程序不存在，原有附加CLI项明确跳过；未冒称该项通过。剪贴板使用合成内存，不读取系统剪贴板。

## 产物与来源

WASM 6687041字节和Release Host未在本阶段修改，复用前阶段已编译、测试的固定源码产物并重新核对完整来源。随包Wi-Fi助手中的exe SHA256为48200be36a6a18fc3eb3845ae9caa03b9e03fbfdcc6a896829df3e49e831a1d2，与已验Release Host一致；不是旧Debug助手。八个阶段7Native Messaging注册回执均restored=true。

新增隔离打包选项：MONICA_FIREFOX_DIST让构建/验证/验收/XPI统一使用新目录，已有目录立即EEXIST且manifest哈希不变，避免清理受保护旧产物。MONICA_PACKAGE_VERIFICATION_ROOT把两次确定性打包检查直接放到指定盘并保留审计输出；检查与包内容不变。最终开发包从干净候选提交生成，SHA及实际打包检查结果记入最终收尾报告；Firefox产物为未签名XPI，未上传或发布。

## 明确未覆盖

用户最初失败网站/浏览器/具体步骤仍未提供，不能称其站点已复现并验收。真实云账号、Android/KMP双向、实体安全密钥/Windows Hello硬件、OEM、物理掉电及所有浏览器版本不在本轮范围。扩展更新后旧网页需要刷新，未实现无刷新接续；本地计数不能修复RP已存状态。大库全部操作更快不成立，热保存回退和样本限制见包体/热路径报告。

本地日志/trace/profile位于D:/MonicaEvidence/20261129-extension-gaps，冻结与保留清单位于.codex-tasks/20261129-extension-remaining-gaps/tasks/acceptance。失败原记录、旧对照及恢复材料保留；截图/profile不入库。未向审查会话主动发送消息，未声称新的独立审查已经完成。
