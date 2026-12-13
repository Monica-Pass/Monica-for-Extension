# 性能测量与维护

日期：2026-09-11。相对 0.1.26，本轮主要减少大列表的 DOM、验证码的重复计算、动态网页的节点保留和首次加载的字体资源。Nothing 外观、默认跟随系统主题、八种语言和现有数据协议保持兼容。

## 测量结果

同一台 Windows 机器、Chromium 149.0.7827.55，隔离浏览器配置，德语深色界面，2,000 条合成登录项及 100 条 TOTP。管理页为 1366×900，Popup 测量页为 390×600。每个样本等待两帧、移开鼠标并通过 CDP 请求垃圾回收。

下表为 **保留 V8 堆，单位 MiB（1 MiB = 1,048,576 字节）**。数据来自同条件的单次顺序采样，存在正常运行波动。

| 场景 | 0.1.26 | 0.1.27 | 降幅 |
| --- | ---: | ---: | ---: |
| 首次打开管理页、尚未创建密码库 | 5.14 | 5.12 | 0.3% |
| 导入后概览 | 8.58 | 6.52 | 24.0% |
| 登录列表 | 59.74 | 8.08 | 86.5% |
| 验证码页 | 22.52 | 8.92 | 60.4% |
| 从验证码页锁定后 | 22.07 | 7.88 | 64.3% |
| Popup | 14.07 | 5.79 | 58.8% |

V8 堆不等于浏览器或扩展总内存。它不包含完整的渲染器原生对象、字体解码、GPU、后台 worker、Native Host 或加密派生峰值。原始记录另列 CDP backing storage 和 DOM 计数；上述表格只比较 `heap`。测试未测量所有网站，也不构成内存上限保证。

| 其他指标 | 0.1.26 | 0.1.27 |
| --- | ---: | ---: |
| 登录列表 DOM 节点（含分离节点） | 172,711 | 5,270 |
| Popup DOM 节点（含分离节点） | 42,240 | 1,279 |
| 动态网站移除 500 个 Shadow DOM 组件后节点数 | 22,913 | 8 |
| 验证码页活动 interval 数 | 100 | 1 |
| 同一验证码周期内 4 秒的额外签名次数 | 400 | 0 |
| 管理页首次请求的本地资源字节 | 6,309,245 | 2,287,050 |
| Popup 首次请求的本地资源字节 | 5,532,407 | 1,598,258 |
| Material Symbols 字体文件字节 | 3,961,284 | 21,164 |

网站节点实验的初始值为 8，优化后回到初始数量。OTP 对比把时钟固定在当前周期中间，避免跨周期干扰；正常跨周期更新、HOTP、mOTP、Steam 与 Yandex 的行为另有测试。资源字节是页面实际请求文件的磁盘大小之和，不是压缩网络传输量或内存占用。

## 实现

- 管理页每页最多渲染 50 条，Popup 每个结果区最多 20 条。全库搜索和筛选先执行，再分页；可选择页码，删除末页后自动回到有效页。所有分页操作支持八种语言、键盘和至少 44px 点击区域。
- 列表快照使用浅层响应式，避免为整个密码库创建深层代理。锁定时清理界面快照、编辑器、二维码和派生缓存，关闭相关对话框，并拒绝旧异步刷新重新填回数据。
- 验证码按周期缓存；同一可见页面共享一个计时器，隐藏或无订阅时停止。HOTP 无周期计时器，复制操作再次获取当前值，卸载时释放缓存和提示计时器。
- 网页组件移除时断开对应 observer、监听器与 ShadowRoot 引用；重新挂载后恢复表单捕获。
- 英文之外至多保留两套词库；普通网页等到保存提示或 Passkey 流程需要时才初始化语言。生成器、Secure Send 与二维码生成依赖按需加载。
- 使用实际需要的 221 个图标字体，保留原来的线宽及外观。构建会核对图标覆盖和校验和，浏览器回归逐个检查图标渲染。
- 工具栏 Popup 显式提供 390px 初始宽度，解决内容与视口互相依赖时缩到 35px 的问题。独立 Popup 窗口继续适配 320px 宽度与短窗口。

主密码派生仍为 Argon2id、64 MiB、3 次迭代。该派生过程需要相应工作内存，本轮没有降低加密参数。分页限制的是渲染数量，已解锁的全库数据与搜索仍会随实际库大小增长；本轮没有更改加密信封或同步格式。

## 复现

安装开发依赖和 Playwright Chromium 后，使用合成数据运行：

```powershell
npm run build
node scripts/performance-probe.mjs --extension dist --items 2000 --output .artifacts/performance/after.json
```

本次基线来自之前已打包的 0.1.26，原始记录保存在 `.artifacts/performance/before.json` 和 `after.json`。若已更新默认解压目录，可把保留的旧 ZIP 解压到独立目录重新比较：

```powershell
Expand-Archive -LiteralPath release/monica-extension-0.1.26.zip -DestinationPath .artifacts/performance/baseline-0.1.26
node scripts/performance-probe.mjs --extension .artifacts/performance/baseline-0.1.26 --items 2000 --output .artifacts/performance/before.json
```

探针在临时浏览器配置中创建和移除测试密码库，不连接真实密码源或修改日常浏览器配置。复测请按顺序运行两版并保持相同浏览器版本、数据量和机器负载。`--items` 可设置 100–10,000 条合成登录项，另固定添加 100 条 TOTP。

相关功能回归：

```powershell
npx vitest run src/core/otp-display-cache.test.ts src/lib/foreground-clock.test.ts src/content/content-lifecycle.test.ts src/i18n/runtime.test.ts
npx playwright test tests/e2e/performance.spec.ts tests/e2e/locked-autofill.spec.ts tests/e2e/responsive-layout.spec.ts
node scripts/action-popup-probe.mjs
```

新增图标时，运行以下维护命令后一起保存字体、许可证及 inventory；普通构建只运行 Node 校验器，无需 Python：

```powershell
python -m pip install --target .artifacts/font-tools -r scripts/icon-font-requirements.txt
python scripts/generate-icon-font.py --tools-dir .artifacts/font-tools
npm run build
```

完整验证范围及安装方式见 [0.1.27 验证记录](verification/VALIDATION-0.1.27.md)。

## 0.1.32 首页搜索测量（2026-09-13）

本轮在同一台 Windows 机器、Chromium 149.0.7827.55、1440×1000 英文浅色界面中，对 0.1.31 和 0.1.32 顺序采样。每种数据量使用独立浏览器配置，在十条固定样例之外增加 10,000 或 50,000 条合成登录项，按每批 5,000 条导入。未连接真实密码源。

操作耗时从 DOM 的 input/change 事件派发开始，到目标结果出现并完成两次动画帧回调为止。每类操作连续测量五次，下表列中位数；第一条选卡查询包含按需建立搜索索引的时间。数据库切换测量不包括随后异步保存范围偏好的时间。

| 指标 | 条目增量 | 0.1.31 | 0.1.32 |
| --- | ---: | ---: | ---: |
| 选卡搜索中位耗时 | 10,000 | 28.7 ms | 16.8 ms |
| 选卡搜索中位耗时 | 50,000 | 111.5 ms | 15.5 ms |
| 选卡搜索最大样本耗时 | 50,000 | 132.1 ms | 41.8 ms |
| 数据库切换中位耗时 | 10,000 | 17.2 ms | 15.8 ms |
| 数据库切换中位耗时 | 50,000 | 33.3 ms | 34.8 ms |
| 原列表搜索中位耗时 | 10,000 | 16.6 ms | 16.5 ms |
| 原列表搜索中位耗时 | 50,000 | 36.4 ms | 41.0 ms |
| 已解锁页面冷重载 | 10,000 | 1,449.1 ms | 1,439.1 ms |
| 已解锁页面冷重载 | 50,000 | 6,679.8 ms | 8,013.4 ms |
| 返回首页后的保留 V8 堆 | 10,000 | 12.68 MiB | 14.11 MiB |
| 返回首页后的保留 V8 堆 | 50,000 | 34.31 MiB | 40.77 MiB |

选卡器缓存安全摘要、类型和来源的搜索文本，避免每次输入都重新翻译及拼接全库文本。候选项仍每页八条，手动固定卡片最多 24 张。5 万条场景下，本次选卡搜索中位耗时减少约 86%；此结论仅适用于上述搜索路径。新增交互及缓存存在空间开销，本次测量没有证明启动速度或内存占用改善。

页面冷重载各测一次，包含导航驱动、后台数据读取、消息传输及渲染时间，不等于首次解锁耗时。保留 V8 堆在返回首页并请求垃圾回收后测量，不是浏览器总内存。小样本受机器负载、JIT 和垃圾回收影响，不能用作延迟保证。加密参数、全库存储方式和 Native Host 均未因本次首页优化而更改。

原始记录：

- [0.1.31：1 万条](../.artifacts/home-performance/before-0.1.31.json)
- [0.1.31：5 万条](../.artifacts/home-performance/before-0.1.31-50k.json)
- [0.1.32：两种数据量](../.artifacts/home-performance/after-0.1.32.json)

以上为已移除概览页面的历史测量。0.1.37 起移除专用概览探针，使用列表性能探针：

```powershell
node scripts/performance-probe.mjs --items 2000 --output .artifacts/performance/current.json
```

旧探针默认测量 10,000 和 50,000 条；当时可用 `--items 50000` 单独测量一种数据量。完整功能验证及交付见 [0.1.32 验证记录](verification/VALIDATION-0.1.32.md)。

## 0.1.42 UI 资源调整（2026-09-15）

M3 Expressive 界面改用系统字体，移除 Doto、Space Grotesk 和 Space Mono 四个字体文件及其不再使用的许可文件，不引入远程字体请求。Material Symbols 子集包含 225 个候选图标名称、23,948 字节；保留 FILL 轴，固定 `wght=400`、`GRAD=0`、`opsz=24`。图标维护命令和构建哈希校验沿用上文流程。

拆分新建菜单复用现有 M3E Lit 组件，仅在打开时计算可用高度，并在窗口改变时调整；菜单和控件动效尊重减少动态效果。m3e-canvas 只用于设计 JSON，未加入 React / Next.js 或编辑器运行时。本轮没有重测大库启动、总内存或同步吞吐，不以资源变化推断这些指标。

## 0.1.44 网站图标（2026-09-15）

网站图标仅在条目进入视口附近时加载，继续使用现有列表分页；每个页面最多同时进行四个图标查询，同网站的并发请求合并。内存缓存最多 128 个来源，成功结果保留 30 分钟，失败结果保留两分钟，避免失败的网站在切换列表时反复请求。离开条目时取消无订阅者的请求，锁定密码库时清除页面图标缓存。

浏览器缓存优先；直接获取仅访问公开 HTTPS 来源的固定 `/favicon.ico`，每次请求最多三秒，响应最多 256 KiB。图片使用固定 24 × 24 显示区域，不因加载成功或失败改变行高。网站图标不会写入密码库、备份或同步数据。本轮验证了缓存、取消、并发及 320–2560px 布局；没有重新测量大库启动、总内存或同步吞吐。

## 交互卡顿（2026-10-17）

上一轮只测量了内存与 DOM 数量。本轮测量交互时主线程的长任务：2,000 条登录项加 100 条 TOTP，Chromium 141 无头模式，同一机器上两版各运行三次，取最长单个长任务的中位数。

| 交互 | 修改前 | 修改后 |
| --- | ---: | ---: |
| 打开动态验证码页 | 3,140 ms | 366 ms |
| 打开登录项列表 | 378 ms | 272 ms |
| 在搜索框输入 | 76 ms | 50 ms |
| 打开项目详情 | 139 ms | 68 ms |

原因与处理：

- **列表项强制同步布局。** M3E 的 `ResizeController` 在每个列表项渲染后立即同步读取 `getComputedStyle` 与 `scrollHeight` 计算行数。一页磁贴同时渲染时，每个列表项都先写 DOM 再读布局，浏览器因此重复整页布局数百次。`src/lib/list-item-layout.ts` 把这些读取合并到同一个动画帧中执行；读取内容不变，库本身已把状态写入推迟到之后的帧。
- **隐藏菜单提前渲染。** 每个磁贴都预先渲染“更多操作”菜单的 3–5 个菜单项，每项都带阴影 DOM、波纹、状态层与焦点环。现在在指针移入或键盘聚焦触发按钮时才创建菜单项，早于点击或按键，因此菜单打开时内容已就绪。`tests/e2e/vault-tiles.spec.ts` 检查菜单项不会预先渲染，并验证键盘打开的菜单包含完整操作。
- 曾尝试缓存线性进度条在 `render()` 中读取的 `clientWidth`，强制布局消失，但同等的布局开销转移到浏览器的常规渲染阶段，长任务没有可测量的改善，因此未保留。

剩余开销主要来自 50 个磁贴本身的样式与布局。解锁约 0.9 秒来自 Argon2id（64 MiB、3 次迭代），属于有意的密钥派生成本，未作更改。

## 未登录时打开扩展弹窗页面（2026-12-13）

Windows，Chrome 159.0.8154.58 无头模式，1280×900，en-US，减少动画。Monica 使用构建 `0a43e976bc8ed2e4c7d3`，其他扩展使用已核对开发者签名的商店包。每个临时配置只加载一款扩展。脚本在独立标签页打开清单中的 `action.default_popup`，从文档导航开始逐帧检测，直到指定的设置或登录按钮已定义、可见、启用且中心点未被遮挡。计时不含启动 Chrome、安装扩展或点击按钮。

每款扩展用 5 个全新配置各测首次打开，在第一个配置中关闭页面再开 20 次。下表为同一轮顺序测量，单位为毫秒。百分位取排序后向上取整的位置，只统计检测到按钮的样本。

| 扩展 | 首次成功数 | 首次 P50 | 重开成功数 / 尝试数 | 重开 P50 / P95 |
| --- | ---: | ---: | ---: | ---: |
| Monica 1.0.107 | 5/5 | 540.6 | 20/20 | 157.1 / 229.5 |
| Proton Pass 1.45.0 | 5/5 | 783.1 | 20/20 | 118.3 / 163.0 |
| Bitwarden 2026.11.1 | 5/5 | 1736.2 | 0/2 | 无有效样本 |
| 1Password 8.12.48.25 | 0/5 | — | 未运行 | — |

Monica 首次打开较快，重开中位数比 Proton Pass 慢 38.8 毫秒。此前另一轮完成了这两款扩展的全部样本，首次 P50 分别为 877.1 和 1379.7 毫秒，重开 P50 分别为 249.3 和 180.2 毫秒。两轮差距有波动，不能把单次结果当作固定预算。

Bitwarden 重开时连续两次在 10 秒内没有检测到登录按钮，余下 18 次跳过。1Password 首次打开有 3 次按钮检测超时、2 次浏览器操作超时，首个配置未满足重开条件。这些结果只说明当前测法未取得有效样本。各产品的初始页面和动作不同，本测试未测真实工具栏点击、解锁后搜索、同步或自动填充。有关表单识别和网页收到填充值的单独测量，见[复杂表单与响应时间](verification/autofill-form-compatibility.md)。

安装开发依赖及 Google Chrome，准备好 `dist` 后，在仓库根目录运行以下命令。无参数时只测 Monica。可选参数为可信的已解包扩展程序目录，各目录需包含带原始公钥的 `manifest.json`。脚本只校验加载后的扩展 ID，不验证包签名。不要传入浏览器配置目录。

```powershell
node scripts/benchmark-popup-startup.mjs
node scripts/benchmark-popup-startup.mjs ./references/proton ./references/bitwarden ./references/1password
```

脚本按产品逐行输出 JSON。`fresh` 和 `reopened` 分别记录首次和重开结果，`failed` 与 `skipped` 分开计数。第一个配置首次失败时跳过重开，重开连续失败两次时提前停止。Monica 有缺失样本时脚本返回非零退出码。复测其他版本时请核对主按钮文案。

### 预计算 M3E 形状后的复测

CPU 采样显示，每次打开页面，形状和加载指示器都会重新采样固定的 SVG 路径并对齐多边形顶点。构建 `fe66996138503ee5d71f` 改用 `@m3e/web` 自带的 `generateClipPaths` 在打包时生成坐标。解包目录由 24,731,492 增至 24,869,251 字节，增加约 135 KiB。Vite 插件只处理已核对的两个初始化片段，升级组件库时若片段变化，构建会中止并提示复核。

用上面的 Chrome 设置和按钮检测方法，按旧、新、新、旧顺序各启一个独立配置，每组首次打开后再重开 20 次。旧版为 `0a43e976bc8ed2e4c7d3`。合并每版的两组重开样本后，80 次全部成功，P50 从 146.4 降至 125.3 毫秒（减少 14.4%），P95 从 190.8 降至 185.1 毫秒。

另一次运行 `node scripts/benchmark-popup-startup.mjs ./references/previous-monica ./references/proton`，按新版、旧版、Proton Pass 顺序测得首次 P50 分别为 457.1、466.5、1182.4 毫秒，重开 P50 为 111.6、128.9、181.7 毫秒。两次新旧对照的改善方向一致。Proton Pass 的跨轮波动较大，这些数据不足以判断各款扩展日常操作的整体快慢。

## 2026-12-13 · 10,000 local logins

A headless Chromium 149.0.7827.55 profile ran build `f7d0265f2b2a8aaa6774` offline with reduced motion at 1366 × 900. After importing 10,000 synthetic logins, 20 exact searches in the manager took **16.6 ms P50 and 20.9 ms P95** from the input event to the single correct visible result (nearest rank). This measures a populated local index.

Single observations were 3,560.9 ms for the bulk import, 1,114.7 ms for reloading the manager and showing the first 50 rows, 27.6 ms to read the final item, 69.4 ms to save an edit with a revision check and 1,873 ms to unlock again. The count, edit and original password were checked after unlocking. These measurements precede the cross-vault transfer changes and exclude cloud latency and other products.
