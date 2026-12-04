# CLI 联动已移除 / CLI integration removed

浏览器扩展不再提供 CLI 联动开关、侧栏管理页或 `app.monica.cli` Native Messaging 客户端。旧版已开启联动的配置也不会显示入口或连接宿主。CLI 数据库、目录、密码、连接、SSH/GPG 密钥和 AI 授权请直接通过 CLI 管理。

移除联动不会删除或修改 CLI 数据库、已安装的宿主/注册信息或已有 AI 授权，也不自动复制数据到扩展。旧开关和未确认操作的公开标识记录保持原样，不查询回执或重发操作；若此前有保存结果未确认，请在 CLI 中核对实际数据库内容。

扩展的 `nativeMessaging` 权限仍用于已有 MDBX 本机工作副本、Wi-Fi 通信和 Windows Hello。已导入的 API 令牌等项目保留原格式与未知字段兼容，移除联动不改变密码库格式或加密方式。

The browser extension no longer includes a CLI toggle, management page or `app.monica.cli` native client. Previously enabled preferences cannot restore the feature. Manage CLI databases, credentials, keys, connections and AI grants directly in the CLI.

Removal does not modify CLI databases, installed helpers/registrations or existing grants. Legacy preferences and public pending-operation metadata are retained without querying receipts or replaying requests. Check any previously unconfirmed write directly in the CLI database.

Native Messaging remains available for existing MDBX native copies, Wi-Fi communication and Windows Hello. Imported item formats and unknown fields remain compatible; vault encryption and storage formats are unchanged.
