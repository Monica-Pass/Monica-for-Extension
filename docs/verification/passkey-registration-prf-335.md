# Android 335 与扩展的 Passkey PRF 互通

扩展构建 `b5b8d91b73cf83cef649`，2026-12-11。本轮用合成凭据验证新建和继续使用 PRF 的行为。

| 路径 | 检查与结果 |
| --- | --- |
| 网页注册与登录 | Chrome 159 和 Edge 158 调用标准 WebAuthn API。开关默认关闭；网站不请求 PRF 或仅传底层 `hmac-secret` 时不生成种子。满足条件的注册要求用户验证，并返回两个派生结果。关掉开关后，同一凭据用 `eval` 和 `evalByCredential` 登录仍得到原值，签名能由注册公钥验证。取消、锁库和不匹配的 RP 都不返回结果。 |
| Android → Chrome → Android | MuMu API 35 加载 Monica Android 335 Debug APK 的注册、备份及加解密代码，生成加密 ZIP。Chrome 用导入的凭据完成网页登录：验签通过，两个结果的摘要与 Android 注册时一致。重新加密导出后，Android 校验凭据 ID、公钥和两个结果；恢复的私钥能签名新挑战，原公钥能验签。 |
| Chrome → Android | Chrome 通过网页新建另一把凭据，导出加密 ZIP。Android 解密并恢复后，通过相同的结果比对与签名验证。两条路径的固定输入均为三个字节 `00 FF 11` 和空字节串。 |
| KeePass 与 MDBX | 在 Edge 选择实际密码库作为默认写入目标并新建凭据。将导出的加密 KDBX 载入第二个空白配置；MDBX 则关闭后用原密码重开并读取已保存的对象。两条路径都核对了完整密钥材料，再通过网页登录、两个 PRF 结果和验签。 |
| 不兼容目标 | Bitwarden 目标经扩展写入路径和合成服务器响应验证：新建普通密钥，返回 `prf.enabled: false`。已有 PRF 材料不能拆开迁入 Bitwarden 或旧邻近传输格式。文件导出拒绝含 PRF 的明文 Monica JSON 和未加密 ZIP；加密 ZIP 与 KDBX 往返另有回归覆盖。 |

Android 会省略默认的 ES256 算法字段。先用真实备份发现扩展误将这类密钥读成仅有元数据，再按 Android 默认值修复。显式不支持的算法、算法与密钥不匹配、只有设备引用的记录仍不能签名。

[网页用例](../../tests/e2e/passkey-prf-registration.spec.ts)使用已安装浏览器访问隔离测试网站。[设备用例](../../tests/interop/android-app/prf335/PasskeyPrfInterop.java)在 Android Runtime 中加载 APK 和辅助程序，在独立目录执行 `create` 和 `verify`。扩展侧用正式备份编解码器和管理页导入消息交换文件。此轮未操作用户库，也未测试 Android Credential Manager 的完整界面、Wi-Fi 自动同步、真实 Bitwarden 服务、Firefox 或硬件密钥。

常规回归用 `npx playwright test tests/e2e/passkey-prf-registration.spec.ts`。复测跨端时，在设备上运行 `create`，将 `android.enc.zip` 和 `android-public.json` 放入专用夹具目录。设置 `MONICA_PRF_INTEROP_DIR` 为该目录、`MONICA_PRF_ANDROID_INPUT=1`，并用 `MONICA_PRF_CHROME_EXECUTABLE` 指定已安装的 Chrome，再运行网页用例。把输出的 `browser.enc.zip`、`browser-public.json` 和 `android-return.enc.zip` 放回原设备夹具目录，运行 `verify`。设备的原始公开回执用于验证往返，不以扩展重新计算的值替换它。
