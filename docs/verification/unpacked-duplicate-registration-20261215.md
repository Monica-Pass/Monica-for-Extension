# Vivaldi 重启后不加载同一目录下的已解压扩展（2026-12-15）

用户报告，自 2026-10-20 之后，手动加载的 Monica 在 Vivaldi 重启后会从扩展管理页消失。手动重新加载 `dist/` 后，当前密码库仍可访问。2026-12-15 移除同一路径下的旧注册后，用户连续两次重启均能看到扩展。

## 注册记录与加载机制

同一目录上存在两条 unpacked 注册记录：

| 扩展 ID | ID 来源 | first_install | last_update | location | disable_reasons |
| --- | --- | --- | --- | --- | --- |
| `leokhpjcedajjfcnelgbgpdjoddbkfkc` | 目录路径哈希（manifest 无 `key` 时期） | 2026-07-24 | 2026-08-14 | 4（UNPACKED） | `[4]`（DISABLE_RELOAD） |
| `lebnfedmijifofonogjdphpojihgohmc` | manifest `key` 公钥哈希（2026-10-20 `a16770d` 起） | 2026-10-31 | 2026-11-21 | 4（UNPACKED） | 无 |

Chromium 的 [InstalledLoader](https://github.com/chromium/chromium/blob/main/chrome/browser/extensions/installed_loader.cc) 在启动时从磁盘重新加载已解压扩展的 manifest。如果加载失败，或计算出的 ID 与注册 ID 不同，`LoadAllExtensions` 会把路径放入 `invalid_extensions_`。随后 `Load` 跳过该路径上的所有记录，包括 ID 仍然匹配的那一条。这能解释为什么两个条目都不可见，重新加载当前 ID 后仍能访问其数据。

旧记录的 `DISABLE_RELOAD` 与重载行为相符，单凭此标记无法还原注册过程。两条记录指向同一目录、旧 ID 与当前 manifest 不符、移除旧注册后重启恢复，这三点共同支持本次判断。

## 核对扩展 ID

Chromium [优先使用 manifest 公钥，缺少公钥时使用路径](https://github.com/chromium/chromium/blob/main/extensions/common/extension.cc)。2026-10-20 的提交 `a16770d` 加入固定 `key`，同一个 `dist/` 从此对应新的 ID。只要公钥不变，移动目录通常不会改变 ID，但旧注册仍可能指向原来的目录。没有 `key` 时，移动目录可能改变 ID。

本例在 Windows 上使用浏览器记录的绝对路径，以 UTF-16LE 编码计算旧 ID。当前 ID 则由 Base64 解码后的公钥生成。两者都取 SHA-256 的前 16 字节，将每个十六进制位映射到 a–p。以下 Node.js 函数可用于本地核对。

```js
import { createHash } from "node:crypto";

const id = (h) => h.slice(0, 32).replace(/[0-9a-f]/g, (c) => String.fromCharCode(97 + parseInt(c, 16)));
const pathId = (p) => id(createHash("sha256").update(Buffer.from(p, "utf16le")).digest("hex"));
const keyId = (k) => id(createHash("sha256").update(Buffer.from(k, "base64")).digest("hex"));
```

贡献者在隔离 Chromium 中加载临时扩展，观察到无 `key` 时分配的 ID 与 Windows 路径的 UTF-16LE 计算结果一致。路径 ID 随环境变化，请使用实际路径核对，不要照抄表中的旧 ID。

## 先只读排查

1. 确认受影响的浏览器和配置文件，完全退出浏览器。本例的注册信息位于该配置的 `Secure Preferences`。只在本地查看 `extensions.settings` 中指向目标目录的记录，核对 ID、路径及禁用原因。不要编辑或公开上传浏览器配置文件。
2. 比较磁盘 manifest 对应的 ID 和各条注册记录。多个 ID 指向同一路径是排查线索，还要核实是否存在 ID 不匹配，并检查 manifest 是否缺失或无法读取。
3. 如果没有发现不匹配，结合启动日志中的加载错误继续排查。仅凭条目消失或错误文本为空，无法确认原因。

## 移除注册前先保护密码库

**移除扩展可能删除该 ID 下的本地存储，包括尚未同步的密码库。** 新旧 ID 的存储彼此独立。当前库可以解锁，并不能证明旧库里的条目已全部迁移。

先分别检查两个 ID 下的密码库和待同步修改，为需要保留的数据创建加密备份，并在隔离环境验证能够恢复和解锁，核对关键条目。旧库无法访问、数据归属不明或恢复验证未通过时，保留原注册、数据和恢复材料，停止移除操作。

## 本次处理与验收

贡献者报告在 Vivaldi 中临时使用不含 `key` 的构建产物加载原目录，确认出现的是路径生成的旧 ID 后，在扩展管理页移除了该条目。**旧 ID 下的本地密码库副本也随之删除。** 随后恢复原 manifest，重新加载固定公钥对应的扩展。此处记录的是该个案的实际操作，未记录旧库备份恢复验证。

- 只读复查时，该目录仅剩当前 ID 的一条注册记录，没有禁用原因。
- 用户完全退出并重启 Vivaldi 两次，扩展均直接显示，无需重新加载，用户确认当前库数据完整。

## 验证范围

本次对照了 Chromium 主线的加载逻辑，未逐行核对 Vivaldi 8.3 所用的 Chromium 分支，也未在隔离配置中复现重复注册。此前的 [Chrome 静态检查与 Edge 隔离验证](unpacked-dist-build-20261118.md)和[冷启动排查](unpacked-cold-start-20261021.md)可供对照。Chrome 个案没有执行同样的移除与重启验证，仍无法确认原因。
