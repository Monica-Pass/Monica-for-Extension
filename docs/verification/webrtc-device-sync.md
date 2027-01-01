# 浏览器扩展 WebRTC 设备同步验收

2027-01-01，Windows x64，扩展 1.0.108 开发构建 9fa00184ee4f0027deef。本次变更与本文同一提交，基于 42db503c。Windows 助手 0.1.8 的生产构建 SHA-256 为 f79f9c2e5fc390ee0e2a7ef8a6afa48959a5166976ef0756e49dbf50a00b02c3。扩展使用 [Android 同步核心 202cdeae](https://github.com/Monica-Pass/Monica/tree/202cdeaea16dfae9cf03e1a69a4afd40b235923d/Monica%20for%20Android/rust-lan-sync)，保留精确 JSON 补丁。文件清单见 [LAN-PROVENANCE.json](../../native/mdbx2-host/LAN-PROVENANCE.json)。验收按 [Android 接入指南](https://github.com/Monica-Pass/Monica/blob/main/docs/storage/WEBRTC-DEVICE-SYNC-INTEGRATION.zh-CN.md) 第 6 节执行。

## A · 手动双向写库

MuMu x86_64，普通版隔离测试应用。测试驱动调用 DeviceSyncCoordinator、DevicePasswordSyncProvider、SecurityManager 和 JNI，使用独立 Room 磁盘库。手动测试使用应用内置的 JNI，SHA-256 为 37b8c1035eec198ad27af4b82df222f44e517a1dfad5a0ee5f766dfc107782d0。浏览器各用临时配置和 Native Messaging 注册，真实后台与加密本地库。只用合成数据。测试驱动在内存交换连接码，逐端操作确认。

| 浏览器 | 扩展发起首配 | Android 发起首配 | 重开、反向写回、无变化重连 |
| --- | --- | --- | --- |
| Chrome 159.0.8154.113 | 通过 | 通过 | 两种角色均通过 |
| Edge 159.0.4402.78 | 通过 | 通过 | 两种角色均通过 |
| Firefox 155.0.1 | 通过 | 通过 | 两种角色均通过 |

每组从一条登录项和一个空库开始。仅扩展确认时两库数量不变。双方确认后空配对包完成，原连接继续内容轮。重新打开 Room 和锁定再解锁扩展，检查条数、登录密码及备注。接收方修改备注为 round-2，交换角色重新连接后原记录更新，无变化重连时仍各一条。Android 原局域网配对条目仍存在。Edge 直连曾跑通三轮，但 MuMu NAT 下也出现返回码等待或反向重连超时。表中完整复测使用每轮独立的本机 UDP TURN，两端强制仅中继。Edge 管理页另以二维码图片导入真实邀请，粘贴返回码，核对数字并完成写入。

### Avalonia 桌面端交叉测试

另用本机 Avalonia 开发工作区（基于 1b1a2eb，含未提交的 WebRTC 实现），在隔离测试进程中编译其 DeviceSyncCoordinator 和 DevicePasswordSyncProvider，使用真实 MDBX、SQLite 和独立设备偏好。该工作区当时自带的 Rust 核心完成内容回执后直接退出，未交换 Android 协议接下来的手动持续连接标志。两种首配方向均出现桌面端 completed、扩展 connection-closed，未判为成功。

仅在隔离测试构建中把 Avalonia 原生桥的同步核心指向 Android 0574a515。Edge 与桌面端通过本机直接连接，互换首配方向，各通过单边确认零写入、双确认、重开 MDBX 并核对密码、反向改备注及无变化重连。此项验证使用桌面端实际存储和协调器，未覆盖发布版桌面程序。桌面端仍需对齐 Rust 版本。

## B · 辅助连接与持续连接

Android Room 与每个浏览器分别执行了以下组合。两种模式均验证单边确认零写入、只交换一次邀请、两端确认后直接内容同步、重新打开、无连接码反向写回与无修改重连。无变化轮检查一条原记录，无重复。每个单元格包含双方各发起首配一次，各跑三轮。

| 浏览器 | HTTPS WebDAV | 自建 WSS |
| --- | --- | --- |
| Chrome 159.0.8154.113 | 通过 | 通过 |
| Edge 159.0.4402.78 | 通过 | 通过 |
| Firefox 155.0.1 | 通过 | 通过 |

两端均使用隔离 TLS 测试构建。在 Android 官方 monica.lan.native.path 测试入口加载基于 [0574a515](https://github.com/Monica-Pass/Monica/commit/0574a5152c1c331af71b8f155b3a336303c633d6) 的 JNI。Windows 助手使用本次实现。双方仅在实验构建中将 WebPKI 根替换为本地测试 CA，保留主机名和证书校验。信令经 ADB 反向端口映射访问本机回环服务，数据经临时 UDP TURN 仅中继。服务结束后检查信令槽为空。正式构建使用标准信任源。

两个独立 Edge 库使用隔离测试 CA、回环 HTTPS WebDAV 和 Android 示例 WSS 邮箱。实验助手由相同源码编译，测试信任源限本轮 CA。两种模式都验证错误认证失败、一次邀请、双确认、写入、重开反向修改与无变化自动重连。修订收敛后没有接收轮或写入结果。Rust 测试另覆盖过期和篡改的邀请、ICE、本机 TURN 和辅助信令。手动持续连接实测空闲轮和新增记录。

## C · 内容与恢复

- 两个 Edge 本地库实测仅发送到仅接收、重开的 TOTP 密钥、保护字段和密码历史。双方仅发送时报告方向冲突。接收审阅期间新增本机项目会中止旧确认，重新连接并审阅后待处理记录只写入一次。
- Edge 本地库与内置 MDBX 通过 WebRTC 交换 142 条记录，包含 40 条关联记录和一个可导出 Passkey。对接收私钥执行签名验证，修改 MDBX 密码后反向同步，复查重复同步、保留删除、允许历史删除和回收站恢复。恢复后核对 600000 字节附件的 SHA-256。相同数据路径另跑 LAN 回归。
- 未知字段、历史行额外字段和精确数值由编解码和助手测试覆盖。共享 Rust 测试验证了中断后的密文续传、损坏检查点时完整重传和取消后禁止提前确认。硬件绑定密钥、非零计数器、不可导出的扩展字段沿用既有兼容性检查。未在 Android 实测所有记录类型与硬件密钥，未做跨网络 WebRTC 大文件中断后的字节级续传验收。

## D · 中断及版本

错误六位数字拒绝并在锁定重开后核对零配对，撤销等待中的设备后拒绝旧身份。持有设备配对时切换来源请求被拒绝。持续连接期间锁定接收库，发送端新增记录，重开后接收库无新增，双方明确重新连接后仅新增一条。等待另一端时锁库会隐藏二维码。管理页断开重连后旧邀请失效。使用模拟摄像头验证预览和收起后停止采集。Playwright 默认模拟焦点时切换标签未触发可见性事件，改为在隔离 Edge 中关闭自动焦点覆盖，实际切换标签后记录到 hidden 和 visible，连接码及二维码清空。另在等待返回码时结束该扩展的 Service Worker，重开后零配对。WebDAV 和 WSS 服务不可用时均报错并保留零配对。真实 Edge 管理页验证缺少助手，旧版能力协商由模拟响应验证。后台租约、失效、切源和恢复日志另有共享层测试。未对每种 WebRTC 模式注入进程强杀、磁盘写满、切库及后台中断组合。

## 工程检查

- Chromium 和 Firefox 构建、内置 WASM、Windows x64 原生助手、Clippy、供应链与可复现助手包校验通过。
- Edge 管理页与 LAN 回归 9 项、WebRTC 回归 3 项分别通过。锁定测试首次在远端 ICE 超时前尝试重连时收到 busy，改为显式结束原发送会话后重连。管理页测试改为关闭结果对话框后再次连接。构建标识与写入临时测试探针的护栏并行检查时曾报过期，待探针退出后单独复查通过。
- 扩展 410 个测试文件、5373 项通过。原生助手 143 项通过。共享核心 77 项常规通过，需信令服务的 1 项在独立服务夹具中单独通过。运行时消息与 lint 护栏 49 项通过。安全审计通过。

## 环境边界与复测

本次未用两台真机相互拍摄，也未验收公网运营商、公开证书链或长期部署的 TURN。检查 KMP 远端 main 214c5900 和本地开发分支 afce60a8，未找到 MRTC1 设备同步入口。Android 与 KMP、KMP 与扩展两组仍待具备兼容入口的构建联测。

构建内置引擎、Windows 助手和扩展后，按本仓库 E2E 环境设置 MONICA_E2E_NATIVE_HOST_EXECUTABLE。运行 `npx playwright test tests/e2e/nearby-rtc.spec.ts tests/e2e/nearby-native-coordinator.spec.ts tests/e2e/nearby-manager-owner.spec.ts tests/e2e/nearby-manager-ui.spec.ts --workers=1 --trace off`。Android 联调另需前台隔离测试应用、测试信令服务和中继，参照上述指南逐项操作。测试日志仅记录阶段、固定错误与数量。
