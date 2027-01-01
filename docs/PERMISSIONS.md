# 浏览器权限说明

Monica 的单一用途是安全管理并按用户明确操作保存、同步和填充密码、身份、支付信息与 Passkey。以下权限均服务于该用途。

| 权限 | 使用目的 | 不会做什么 |
| --- | --- | --- |
| `webNavigation` | 枚举当前标签页的主页面和跨域 frame，使用户能选择正确的登录/支付 frame，并在后台重新核验 frame URL。 | 不跟踪用户跨站导航轨迹。 |
| `unlimitedStorage` | 降低扩展 IndexedDB 密码库、加密恢复副本和设备密钥因配额或浏览器存储压力被回收的风险。管理页还会向支持的浏览器申请持久存储，是否批准由浏览器决定。 | 不增加网站权限或任意文件访问能力。应用仍限制单库加密数据为 64 MiB。 |
| `storage` | 使用仅可信扩展上下文可访问的 `chrome.storage.session` 临时保存解锁会话密钥、校验失败的库头摘要、桌面桥接配对令牌及 MDBX WebDAV 限流冷却时间（按服务源与用户名的散列区分）；在 `chrome.storage.local` 保存界面语言、上次检查持久存储的扩展版本和曾初始化密码库的布尔标记，以及读取并删除旧原型数据以完成一次性安全迁移。 | 不持久化桌面令牌，不使用同步存储上传密码库。 |
| `alarms` | 每分钟检查解锁会话是否到期，并为用户配置的密码源安排自动同步和重试已授权的目录写入；锁定后清除待保存密码、Passkey 请求并停止同步。自动同步可在设置中关闭。 | 不用于后台遥测，不向用户未配置的密码源上传密码库。 |
| `favicon` | 为用户保存的登录网址读取 Chrome／Edge 本地缓存的网站图标，显示于列表、详情与 Popup。 | 不枚举浏览历史，不使用第三方图标服务。未命中时的网站图标请求范围见隐私政策。 |
| `cookies` | 用户切换 Steam 账号、刷新或操作确认、库存和市场时，按需临时设置 `steamcommunity.com` 的会话 Cookie。同一 Cookie 存储中的请求串行处理，成功或失败后均尝试恢复原值。 | 不读取或修改其他网站的 Cookie。Steam API 请求不携带浏览器 Cookie。 |
| `identity` | 为用户明确发起的 Bitwarden 企业 SSO 和 WebAuthn 两步验证打开官方 OAuth/connector 窗口，并接收一次性回调。 | 不读取其他扩展的身份数据，不保存 OAuth code、PKCE verifier 或 WebAuthn token。 |
| `nativeMessaging` | 通过可选本机助手访问已有 MDBX 工作副本、Windows Hello、局域网同步和 WebRTC 设备同步。新建或导入 MDBX 使用内置浏览器引擎，无需安装助手。Host 清单只授权精确插件 ID。 | 不自动移动或转换旧工作副本，不向 Host 暴露网页来源；不再连接 CLI 宿主。 |
| `offscreen` | 在受控后台文档中运行内置 MDBX 专用 Worker，以支持数据库、附件、备份和重启恢复。 | 文档先认证自身上下文，连接只接受本扩展后台；普通页面不能接管，脚本和 WASM 不对网站开放。 |
| `sidePanel` | 用户点击 Popup 的“打开侧栏”后，在 Edge 真实侧栏中打开同一个 `index.html` 管理页；查询参数只标识呈现位置。 | 不自动打开、不替换 Popup、不绕过主密码或锁定状态；不扩大网页、内容脚本或可访问资源的权限。 |

## 设备同步与扫码

可信管理页通过专用 Native Messaging 连接启动本机助手。助手负责局域网发现和 WebRTC 传输，以及用户选择的 HTTPS WebDAV、WSS、UDP STUN 和 TURN 连接。仅在用户点击扫描时请求浏览器摄像头授权，使用本地解码器识别画面。停止、配对阶段切换、收起或离开页面时关闭摄像头。也可以选择图片或手动粘贴。

## 主机权限

| 权限 | 使用目的 |
| --- | --- |
| `http://*/*` | 在用户访问的 HTTP 网页/frame 中检测字段、显示保存/Passkey 确认 UI；支持本地 WebDAV、Bitwarden 开发服务，以及用户配对后固定 `127.0.0.1` 地址上的 Monica 桌面桥接。桌面填充目标和远端密码源要求 HTTPS。 |
| `https://*/*` | 在 HTTPS 网页/frame 中检测和填充字段，连接用户选择的 WebDAV、Bitwarden US/EU 或自托管服务。用户操作 Steam 账号时，按需访问 Steam API、社区和静态资源，详见[隐私政策](PRIVACY.md#steam可选)。 |

广泛的 HTTP/HTTPS 主机范围是密码管理器跨网站工作的必要条件。插件不会因为拥有主机权限就把完整密码库注入网页；Content Script 只能扫描字段、提交候选并接收用户单次选择后的填充载荷。

Popup 与后台会使用 `chrome.tabs.query/get/sendMessage` 访问当前 HTTP/HTTPS tab，但这些 API 调用本身不要求 `tabs` 权限；匹配的主机权限已提供当前页面 URL/标题访问。因此 Manifest 不申请冗余的 `tabs` 或 `activeTab` 权限。

## Manifest V3 脚本

- 隔离世界 `content.js` 在适用的 HTTP/HTTPS frame 中扫描字段、执行明确填充以及显示保存/Passkey 确认 UI。
- 两套脚本都通过 `exclude_matches` 排除 `challenges.cloudflare.com` 及各站点 `/cdn-cgi/challenge-platform/` 下的验证文档。普通登录页上的验证控件按标识单独排除，焦点位于验证控件时暂停填充。
- MAIN world `main-world.js` 在 document-start 安装 WebAuthn/开放 ShadowRoot 桥接。它不包含密码库、Provider 凭据或 Passkey 私钥。
- Web-accessible resources 仅包含品牌图 `icons/logo-256.png` 和明确列出的日、韩、德、西、俄、越六个离线语言 JSON，使用动态 URL。语言文件只含应用文案，供网页内提示按需加载，不包含可执行代码、密码库或用户数据。
- 所有运行时代码随扩展打包；Content Security Policy 禁止远程脚本和任意对象加载。

更详细的数据流见 [隐私政策](PRIVACY.md) 和 [架构说明](ARCHITECTURE.md)。

1.0.315 互通适配后的最低 Chromium API 版本为 128，保证无损 JSON 的 `JSON.rawJSON` / reviver source 能力；本次真实浏览器验收只使用 Microsoft Edge。侧栏与全页遵循相同的 runtime sender origin/path 校验与会话级解锁，未引入新远端脚本。
