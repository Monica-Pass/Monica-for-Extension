# 解压扩展同目录重复注册导致启动不加载（2026-12-15）

用户在 Vivaldi 中手动“加载已解压”本仓库 `dist/` 后，扩展条目会整个从 `vivaldi://extensions` 消失，需要重新加载；重新加载后密码库数据仍在。该症状在 2026-10-20 之后每次浏览器进程重启都会出现，会话内手动加载一次后直到下次重启都正常。本次定位到根因并完成修复与重启验收。

## 根因

同一目录上存在两条 unpacked 注册记录：

| 扩展 ID | ID 来源 | first_install | last_update | location | disable_reasons |
| --- | --- | --- | --- | --- | --- |
| `leokhpjcedajjfcnelgbgpdjoddbkfkc` | 目录路径哈希（manifest 无 `key` 时期） | 2026-07-24 | 2026-08-14 | 4（UNPACKED） | `[4]`（DISABLE_RELOAD） |
| `lebnfedmijifofonogjdphpojihgohmc` | manifest `key` 公钥哈希（2026-10-20 `a16770d` 起） | 2026-10-31 | 2026-11-21 | 4（UNPACKED） | 无 |

Chromium 启动加载扩展时，`InstalledLoader::LoadAllExtensions` 分两趟处理：第一趟把每条 unpacked 记录的 manifest 从磁盘重新读入，算出的扩展 ID 与记录 ID 不一致时，只把该记录的**路径**加入 `invalid_extensions_`（`std::set<base::FilePath>`）；第二趟 `Load()` 开头按路径查询该集合，命中即直接返回。因此旧记录 ID 与当前 manifest 算出的 ID 不一致时，同一路径上的当前记录也被跳过，两条都不注册。

两条记录本身都不被修改或删除，prefs 和存储原样保留，所以表现为“管理页一个条目都没有，重新加载后数据还在”。Chromium 源码中保留了 `TODO(jstritar): migrate preferences when unpacked extensions change IDs`，未做 ID 变更迁移。

旧记录的 `disable_reasons=[4]`（DISABLE_RELOAD）是 2026-10-20 之后对旧 ID 执行过一次重载留下的指纹：重载会禁用旧 ID，但 `UnpackedInstaller` 从同一目录读出的已是新 ID，于是新建了当前记录；启动时的重载清理只作用于已加载的扩展，旧记录每次被跳过，该禁用原因一直保留。它不是消失的原因。

触发条件只是浏览器进程启动，与构建、Vivaldi 升级没有直接因果：升级只是强制了一次重启。

## ID 算法与证据

- 扩展 ID 为 SHA-256 前 16 字节，每个十六进制位映射到 a–p。
- Windows 上路径哈希使用 **UTF-16LE** 编码：`C:\workspace\Monica-for-Extension\dist` 的 UTF-16LE SHA-256 正好等于 `leokhpjcedajjfcnelgbgpdjoddbkfkc`。
- 当前 manifest `key` 按 Base64 解码后取 SHA-256，正好等于 `lebnfedmijifofonogjdphpojihgohmc`。

两个算法均用隔离 Chromium 实测校准：Playwright 以 `channel: "chromium"` 的新 headless 加载临时扩展，浏览器分配的 ID 等于该目录的 UTF-16LE 路径哈希；UTF-8 编码不匹配。

```js
const id = (h) => h.slice(0, 32).replace(/[0-9a-f]/g, (c) => String.fromCharCode(97 + parseInt(c, 16)));
const pathId = (p) => id(createHash("sha256").update(Buffer.from(p, "utf16le")).digest("hex"));
const keyId = (k) => id(createHash("sha256").update(Buffer.from(k, "base64")).digest("hex"));
```

对照：同 profile 中另一个手动加载的扩展（juso-search dev，`C:\workspace\search\.output\chrome-mv3-dev`）只有一条记录，location 4、creation_flags 38、无禁用原因，与当前记录同构。它从未改过 `key` 或路径，因此不触发。

Vivaldi `User Data\Default\Preferences` 的 `extensions.settings` 为空，注册信息全部在 `Secure Preferences`；`protection.macs` 覆盖全部扩展 ID，两条记录均有对应 MAC，没有完整性校验失败的迹象。

## 时间线

| 时间 | 事件 |
| --- | --- |
| 2026-07-15 | 仓库创建 |
| 2026-07-24 | 旧 ID 记录首次安装（当时 manifest 无 `key`） |
| 2026-08-14 | 旧 ID 记录最后更新 |
| 2026-10-20 | `a16770d` 为 manifest 加入 `key`，加载 ID 变为 `lebnfedm…` |
| 2026-10-21 | 用户报告“每次开机后掉加载”（[排查记录](unpacked-cold-start-20261021.md)） |
| 2026-10-31 | 当前 ID 记录首次安装，即最后一次“掉→重装” |
| 2026-11-18 | Edge 验证的只读复查见到旧/现两条记录，未认定原因（[记录](unpacked-dist-build-20261118.md)） |
| 2026-12-14 | Vivaldi 升级重启后条目全部消失 |
| 2026-12-15 | 移除旧记录，恢复 `key` 后重新加载，完成重启验收 |

## 修复（界面操作，已执行）

1. 临时移除 `dist/manifest.json` 中的 `"key"` 行（只改构建产物，不改源码；原文件备份到 `%TEMP%/opencode/monica-dist-manifest-backup/`，删除前后 JSON 解析校验，其余字段不变）。
2. `vivaldi://extensions` → 加载已解压 → 选择 `dist`。加载出的 ID 为 `leokhpjcedajjfcnelgbgpdjoddbkfkc`，与旧记录一致。
3. 移除该条目。旧 ID 记录及其 MAC 项一并删除；旧 ID 名下的扩展存储（2026-10-20 之前的旧密码库副本）随条目删除，当前密码库不受影响。
4. 恢复 `dist/manifest.json` 的 `key`。本次 `npm run build` 因本地 `node_modules` 落后于 lockfile 在类型检查阶段失败，按备份逐字节恢复；失败发生在暂存阶段，`dist/` 未被触碰。
5. 重新加载 `dist`，ID 为 `lebnfedmijifofonogjdphpojihgohmc`。

备选方案是关闭浏览器后手改 `Secure Preferences`（`extensions.settings` 为逐项校验，可单独删除旧 ID 及其 MAC 项），本次未使用。

## 验收

- 移除后只读核对：旧 ID 的记录和 MAC 项均不存在；指向 `dist` 的记录仅 `lebnfedm…` 一条，location 4、无 disable reasons、MAC 存在；`extensions.settings` 总数 43 → 42。
- 用户重新加载后完全退出并重启 Vivaldi（`debug.log` 在 15:31 记录两组独立进程启动，间隔约 37 秒），用户确认每次 Monica 均直接出现在列表、无需手动加载，密码库数据完整。
- 修复后只读复查 `Secure Preferences`：当前记录仍为 location 4、无禁用原因，MAC 完整。

## 只读诊断方法

下次再遇到条目消失时，关闭浏览器后读取 profile 的 `Secure Preferences`，按 `path` 列出所有记录：

```js
const prefs = JSON.parse(readFileSync(join(profile, "Secure Preferences"), "utf8"));
Object.entries(prefs.extensions.settings)
  .filter(([, e]) => e.path === "C:\\workspace\\Monica-for-Extension\\dist")
  .map(([id, e]) => ({ id, location: e.location, disable_reasons: e.disable_reasons }));
```

同一路径出现两个及以上 ID 即为本问题；只有一个记录仍消失，则按 `chrome_debug.log` 中 `Extension error: Could not load extension` 的末尾错误文本继续排查（空文本对应 ID 不一致，`Manifest file is missing or unreadable` 对应文件缺失）。

## 预防

- 已注册的 unpacked 扩展不要修改 manifest `key`、不要移动目录；必须修改时先在扩展管理页移除旧条目。已补充到 [CONTRIBUTING](../../CONTRIBUTING.md)。
- 日常 Chrome 配置可能同样残留两条记录（2026-11-18 只读复查时见过），本次未处理；如需清理按同一流程操作。

## 限制

- 机制结论依据 Chromium main 源码（`installed_loader.cc`、`extension_registrar.cc`、`unpacked_installer.cc`）与现场行为、ID 算法实测三方一致；未逐行对照 Vivaldi 8.3 所基于的 Chromium 分支。
- 未在隔离配置中构造“同路径两条记录”复现，修复直接用现场配置验证。
- `dist/` 仍为 1.0.105（构建标识 `ac966f7a53f50186b97c`），本地依赖未更新导致构建未完成；与本次问题无关。
- profile 中另有 13 条仅含 ID、无 manifest 的空记录，修复前后均存在，未发现与本问题的关联，未处理。
- 本次只改文档，未修改扩展源码、`public/manifest.json` 或构建脚本。
