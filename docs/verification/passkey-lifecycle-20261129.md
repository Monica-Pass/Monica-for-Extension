# Passkey 页面生命周期与操作建议

实现：识别旧 isolated context 失效，在 ready 和 begin/accept 路径以 NotAllowedError 结束当前请求，显示手动刷新提示；停止对明确失效 context 的 transport 重试。提交时断开明确提示结果未知，不删除或重复注册。页面首次加载缓存当前应用语言以便失联后显示。错误分类沿用已有后台代码；详情帮助解释网站重新注册与计数边界。新增八语文案，无新权限、远程请求或敏感日志。

最终构建 b0229f8f67aed084a35d：180 项定向/语言/文档测试、lint、typecheck、29 个命令审计及产物安全审计通过。完整安全测试 776 项和 14 护栏通过于最终两处提示补充前；补充后重跑对应定向、构建、lint 及产物审计，未声称重新执行完整安全集。

Installed Edge 最终 18/18 通过（3.8 分钟）：暖页、冷 worker、扩展真实重载、MDBX 浏览器及真实 Native Messaging、ES256/RSA、RP 端公钥验签、origin/RP hash/UV、锁定、Escape/abort/导航/超时、原生 handoff、注册排除和 Bitwarden 合成来源。Installed Chrome 4/4（24.6 秒）：暖页、冷 worker、扩展重载、浏览器 MDBX 的真实注册/验签。并发请求与错误来源拒绝另由 content 单测覆盖。重载后旧页明确拒绝并显示提示，刷新后正常签名；390px/150% 页面截图已查看。八语提示全部通过 DOM 文案、closed shadow 和非可信点击检查。

失败保留：units01 166/167，旧断言仍期待单独错误文本，修为完整错误加建议断言；check01 JSDOM Window 类型错误已修。Edge01 15/16，Native 用默认旧 C 盘 Debug Host 超时，且此批后半段构建更新，不能作为最终来源冻结证据。Edge02 显式使用已核验 D 盘 Release Host，SHA256 48200be36a6a18fc3eb3845ae9caa03b9e03fbfdcc6a896829df3e49e831a1d2；原生注册表在两批均恢复。Host/WASM 本阶段未改。

边界：合成 RP、虚拟或密码用户验证；不代表用户原网站、真实云、硬件认证器、Android 往返或物理掉电通过。Firefox 在最终兼容阶段单独验证。旧页面仍需刷新，没有自动接续与自动重放；没有存活 isolated script 时沿用 MAIN 的就绪超时和 native fallback。计数/私钥/来源等原保护不变。

本地完整日志及截图在 D:/MonicaEvidence/20261129-extension-gaps，阶段冻结记录在 .codex-tasks/20261129-extension-remaining-gaps/tasks/passkey/freeze-final.json；截图与 profiles 不入 Git。
