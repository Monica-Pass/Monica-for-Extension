# 可复现发布流程

后续每次 GitHub Release（正式版和 Development Preview）必须同时带上 Chromium ZIP、同版本 Firefox XPI 及各自 SHA-256 校验文件。Firefox 桌面版使用独立的 `build:firefox` / `package:firefox`，输出 `dist-firefox/` 和明确标为 `unsigned` 的 XPI；缺包或校验失败不能静默漏发。未签名包仅用于临时加载，正常永久安装仍需 Mozilla 签名。最低版本、签名与 OneDrive 应用回调配置见 [Firefox 说明](FIREFOX.md)。

## 环境

扩展从 `1.0.101` 起采用 `1.0.<递增修订号>`，当前版本为 `1.0.106`，常规下一版为 `1.0.107`。浏览器清单、`package.json`、`package-lock.json` 根版本必须相同，GitHub 正式发布标签使用 `v1.0.106` 形式。更新检测按三段数字比较，查询该仓库的最新正式 Release；不把预发布标签、草稿或旧版本视为可更新版本。`0.1.x` 已发布记录保持原样。此处记录命名规则，不代表已创建标签或发布。

- Node.js 22
- 使用仓库中的 `package-lock.json` 执行 `npm ci`
- 干净的 Git 工作区和受支持的 Chromium E2E 环境
- 内置 MDBX 包：Rust 1.97.0（提交 `2d8144b7880597b6e6d3dfd63a9a9efae3f533d3`）及 Emscripten 4.0.18；Native Host 继续使用其原来的 Rust 1.86.0。先加载本地 SDK 环境，运行 `cargo +1.97.0 fetch --locked --manifest-path native/mdbx2-browser/Cargo.toml` 和 `npm run build:mdbx2-browser`。预取不限制目标平台，确保离线构建同时拥有宿主平台构建脚本所需依赖。随后普通 `npm run build` 复用并验证产物，不重复编译 Rust。CI 已加入对应源码构建步骤。

## 构建标识预检

源码或依赖变更后，运行 `node scripts/build-identity.mjs` 并提交生成的 `src/runtime/build-id.json`；只提交部分修改时，在隔离的候选源码上生成。构建标识绑定源码内容，不绑定 Git 提交号。CI 在安装依赖和编译原生引擎前执行只读的 `npm run verify:build-identity`，`release:check` 也以此开始，过期时直接失败并提示刷新命令；不得用 `--allow-dirty` 绕过正式打包的工作树校验。

## 完整门禁

Windows 本机助手的普通 Release 使用 `npm run build:mdbx2-host`，该命令复用 Cargo 增量缓存，并在可执行文件旁记录对应源码和二进制哈希。自定义共享构建目录时，构建助手及扩展期间使用同一 `CARGO_TARGET_DIR`；Wi-Fi 打包也可通过 `MONICA_WIFI_HOST_EXECUTABLE` 明确选择已有产物。助手、Wi-Fi 安装包和校验脚本使用同一选择规则，不把共享目标复制回仓库。普通 UI 构建不会自动编译 Rust。

已有 EXE 但缺少构建记录、源码/二进制不匹配、包含故障注入钩子或缺少原操作恢复接口时，打包会拒绝。没有可用的 Windows EXE 时沿用组件不可用状态；显式指定的路径不存在会报错。Wi-Fi 安装组件注册与 MDBX 相同的 Host 名称，因此打包除 Nearby v2 外也验证 localBatch/query/stop/ACK 调度，避免安装组件退回不具备恢复能力的助手。探针仅使用独立测试目录，不注册浏览器或打开用户库。

```bash
npm ci
npm run release:check
npm run package:firefox
```

`release:check` 依次通过官方 npm registry 审计生产依赖，再执行单元测试、TypeScript/生产构建、安全测试与审计、Chromium MV3 E2E、正式打包和独立发布验证。

随后 `package:firefox` 从同次 Chromium 构建生成 Firefox 包，核对清单转换、完整文件清单和运行文件字节，写入源码提交与干净工作树证据，并重新读取 XPI／校验文件验证。Firefox 功能验收另按 `test:firefox` 执行；打包检查不等同于 Firefox 运行时验证。

供应链预检还要求 `.npmrc` 默认禁用依赖生命周期脚本、固定官方 npm registry，并验证 lockfile 中每个 registry 包都有官方来源 URL 和 SHA-512 integrity。

## 本地已解压扩展的构建

加载仓库的 `dist/` 时使用 `npm run build`。标准命令先在 `.tmp/extension-build-*` 完成前台、后台、内置引擎和四页面校验，成功后逐文件替换 `dist/`，依赖先于 HTML，manifest 最后替换，再删除过期文件。构建失败不改原 `dist/`；发布文件失败时尝试恢复原文件。目录路径和清单公钥保留，构建脚本不读写浏览器配置或密码库。

同一工作区的构建串行运行。若进程异常退出留下 `.tmp/extension-build.lock`，先核对其 PID 确已停止，再删除该锁重试。回滚失败会保留 `.tmp/extension-publish-*` 中的恢复文件并报错。此流程消除清空目录和半编译产物的窗口，但多文件替换不具备整目录事务或断电恢复保证；运行中的旧页面仍应重新加载。直接运行 `vite build` 或单独的 worker 脚本不经过此流程。`npm run test:build` 验证失败保留、替换回滚、关键路径可读、过期文件清理和并发拒绝。

## 发布产物

### 自动更新的 Preview

固定预发布入口为 [Development Preview](https://github.com/Monica-Pass/Monica-for-Extension/releases/tag/preview)。每次上游 `main` 推送都会执行 CI；也可在 GitHub Actions 手动运行 `CI`（选择 `main`）。Linux 完整发布门禁与 Windows Edge / MDBX Host 验证均通过后，`publish-preview` 下载同一次运行的产物，复核 SHA-256、干净工作树证据及源提交，再更新 `preview` 标签和预发布附件。

公开附件包含 Chromium 扩展 ZIP、Firefox 未签名 XPI、Windows x64 MDBX Host ZIP 及各自校验文件，共六个文件。文件名追加 `preview-<提交前12位>-<运行编号>-<重试编号>`，归档内版本和源证据保留原构建内容；普通扩展更新检测继续使用最新正式版。Firefox 也保留 CI artifact，公开 XPI 必须标明未签名及临时安装限制。发布前逐文件比对 Firefox 与同批 Chromium 包，只有清单的浏览器转换和各自证据文档可不同；缺失、提交／版本／身份不符、运行文件差异或校验失败均阻止整批发布。

发布步骤串行执行，发布前再次核对 `main`，防止较旧运行覆盖新提交。新包全部上传成功后才更新发布说明并清理旧附件；构建或校验失败时继续保留上一次成功的 Preview。首次创建使用草稿，完整上传后公开。PR、分支和 fork 构建均不会写入 Preview。

GitHub Release 的公开下载附件上传 Chromium ZIP 与 `.zip.sha256`、Firefox XPI 与 `.xpi.sha256`。不要使用 `release/*` 通配符上传到 Release；独立证据 JSON 继续留在本地／CI 或归档内部，无需重复占用公开下载列表。GitHub 自动生成的两个 Source code 下载项保留。若另行发布可选本机助手，同样只上传它的安装 ZIP 和校验文件。

Windows 完整发行包还需包含 Wi-Fi 设置页可下载的可选通信安装 ZIP。Linux CI 的通用扩展产物不附带此 Windows 文件；制作完整包时使用已验证的 CI 核心文件，并将同次 Windows CI 的 Host 二进制通过 `MONICA_WIFI_HOST_EXECUTABLE` 传给现有 `build-nearby-setup.mjs`。随后重新执行标准打包、独立包验证、安全审计和实际下载入口检查，记录最终 ZIP 哈希及与 CI 文件的差异。CI 原始 ZIP 的来源证明只覆盖原 ZIP，不能当作补充后完整 ZIP 的签名。1.0.104 的发布实例见[发布验证](verification/release-1.0.104.md)。

用户按浏览器选择 Chromium ZIP 或 Firefox XPI；未签名 Firefox 包不提供普通版本的永久安装。历史 Release 不因此改写。后续正式 Release 显式列出四个文件，例如：

```bash
gh release upload vX.Y.Z release/monica-extension-X.Y.Z.zip release/monica-extension-X.Y.Z.zip.sha256 .artifacts/firefox/monica-extension-X.Y.Z-firefox-unsigned.xpi .artifacts/firefox/monica-extension-X.Y.Z-firefox-unsigned.xpi.sha256
```

对版本 `X.Y.Z`，`release/` 中生成：

- `monica-extension-X.Y.Z.zip`：可提交 Chrome/Edge 商店的 MV3 扩展。
- `monica-extension-X.Y.Z.zip.sha256`：ZIP 的 SHA-256 校验值。
- `monica-extension-X.Y.Z.sbom.cdx.json`：CycloneDX 1.5 SBOM。
- `monica-extension-X.Y.Z.third-party-licenses.json`：生产依赖版本、完整性值和许可证清单。
- `monica-extension-X.Y.Z.security-evidence.json`：源 commit、干净工作树、工具链和嵌入证据哈希。
- `monica-extension-unpacked/`：每次打包前完整清理并重新生成的开发者模式加载目录，内容与 ZIP 条目逐字节一致。

ZIP 内额外包含：

- `RELEASE-METADATA.json`：版本、固定时间、lockfile 哈希和每个归档文件的大小/SHA-256。
- `SBOM.cdx.json`：与外部 SBOM 字节一致。
- `THIRD-PARTY-LICENSES.json`：与外部许可证清单字节一致。
- `SECURITY-EVIDENCE.json`：与外部安全证据字节一致，并绑定源 commit 与 lockfile/SBOM 哈希。
- `LICENSE`：项目的 GNU GPL v3 完整许可证文本。

ZIP 自身的哈希不能嵌入 ZIP（会形成循环依赖），因此由并列的 `.zip.sha256` 文件提供。

Firefox 在 `.artifacts/firefox/` 生成 `monica-extension-X.Y.Z-firefox-unsigned.xpi` 和 `.xpi.sha256`。XPI 内含 `LICENSE` 和 `FIREFOX-METADATA.json`，记录版本、固定附加组件 ID、未签名状态、源提交和工作树状态；文件顺序及 ZIP 时间固定。获取 Mozilla 签名后须保留附加组件 ID，另验签并重新计算最终签名 XPI 的校验值，不能复用未签名文件的哈希。

## 确定性约束

- `dist/` 路径按稳定字典序加入归档。
- 所有 ZIP 条目的 DOS 时间固定为 1980-01-01 00:00:00；ZIP 格式本身不保存时区。
- 元数据、SBOM、许可证清单和安全证据按稳定顺序生成，不包含当前时间、绝对路径或机器信息。
- `package:verify` 在两个独立临时目录中重新打包，并要求 ZIP、checksum、SBOM、许可证清单和安全证据逐字节相同，同时与 `release/` 中的正式产物相同。
- `package:verify` 同时核对已解压目录的文件清单和内容，防止旧 HTML、旧哈希资源或多次构建文件混合。

## 手工校验

```bash
npm run package:release
npm run package:verify
```

发布前还应确认版本号、商店文案、隐私政策、截图脱敏和 Git tag/Release 指向同一已验证提交。商店账号提交和签名由账号持有人完成，不在本仓库自动化范围内。

## 本地开发包

需要在提交前加载和检查当前改动时，可使用：

```bash
npm run build
node scripts/package-release.mjs --allow-dirty
node scripts/verify-release.mjs --allow-dirty
```

此模式仍校验 ZIP、解压目录、文件哈希和两次独立打包的一致性；`SECURITY-EVIDENCE.json` 如实记录未提交工作树，产物只作为本地开发包。默认正式发布门禁仍要求干净工作树。

## 保留确定性打包证据

Windows CI 另存 `monica-mdbx2-host-build-receipt` artifact。完整扩展组装时将该来源记录放在同次 Host ZIP 解出的 EXE 旁，名称为 `monica-mdbx2-host.exe.build.json`，由助手打包脚本重新核对源码清单及二进制；不要根据当前文件伪造构建记录。该记录仅留 CI／本地审计，不作为公开下载附件。隔离升级测试设置 `MONICA_E2E_RETAIN_FIXTURES=1` 可保留本次合成升级目录用于复核。

`node scripts/verify-release.mjs --output-dir <package-directory>` 会独立打包两次核对内容与哈希。设置 `MONICA_PACKAGE_VERIFICATION_ROOT` 为已存在的本地证据目录，可直接在指定盘创建并保留这两份验证输出；未设置时沿用系统临时目录和自动清理。该选项只改变证据位置与保留，不跳过检查或改变待发包。
