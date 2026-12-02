# Changelog

`dsh-zsearch` 的版本变更。版本号只描述插件包本身；`docs/versions.md` 记录它与 DSH、知乎
Skill、CLI 的当前组合状态。

## 0.4.0 — 2026-12-02

### Added

- 插件日志系统：内存环（2000 条 / 2MB）+ 按天 JSONL（`$DSH_HOME/zsearch/logs`，保留 7 天，
  单文件 5MB，`0600`）。级别 `error/warn/info/debug`，默认 `info`；`debug: true` 或
  `logLevel: debug` 打开。所有事件同时镜像到 Cordis `ctx.logger('dsh-zsearch')`。
- 设置 → 诊断新增「导出日志」：`GET /zsearch/api/logs/export` 以 `attachment` 下载 TXT，
  内容含版本矩阵（插件/DSH/CLI/Skill/平台/时区）、最近一次检索、最近一次失败与时间线；
  磁盘与内存环按 `sn+ts+event` 去重，上限 5MB / 20000 条。
- 日志字段名命中 `secret|token|authorization|password|credential|cookie|api[-_]key` 直接丢弃，
  Access Secret 永不写入。
- 设置 → 诊断的 Secret 行支持「更换」：就地展开密码框（与引导页共用 `SecretForm`），
  保存走在线验证；失败保留输入并显示错误码文案，成功后刷新掩码。
- Secret 有效性探测：`probeAuth` 用 `zhihu-cli quota`（不消耗业务额度）判断 `valid/invalid`，
  结果缓存 3 分钟；设置页显示「已失效」红点与「更换」入口。
- 顶栏检索状态图标：部分来源失败为琥珀色、0 候选为红色；点开逐来源列出条数或错误消息，
  提供「重试检索」「导出日志」；关闭顶栏统计时仍保留失败图标。
- 右栏在全部检索失败时显示「检索没有完成」，不再复用「没有找到可用的证据」。
- 设置 → 诊断新增「检索额度」行（`remaining / total`），与 Secret 探测共用一次 `quota` 调用。

### Changed

- 检索失败不再被静默吞掉：`searchOnce` 返回 `{ items, error }`，`Code 20001/30001/30002`、
  `NETWORK_ERROR`、非 JSON 输出都会记录为 `retrieve.error`（按来源+错误码聚合）；
  每次 CLI 调用都失败时按 `error` 级别记录，部分失败为 `warn`。
- `console.log/warn` 改为日志事件（`retrieve.*`、`answer.*`、`llm.*`），不再依赖进程 stdout。
- 每次检索结束记录 `retrieve.done`（cached、候选、卡、引用、token、分阶段耗时）。
- `/zsearch/api/diagnostics` 的每条记录新增 `errors`（来源 + 错误码 + 消息）。
- `plan` 事件新增 `errors`；全部检索失败且 0 候选时不再调用模型，直接下发固定说明，并跳过 10 分钟缓存，
  「重试检索」会真正重跑 CLI。

### Fixed

- `debug: false` 时检索失败没有任何可追溯记录；报障只能靠截图推断。

## 0.3.5 — 2026-12-01

### Changed

- 设置面板「关于」的版本号改为读取 Host 上报的包版本（`/setup/status` 的 `version`），不再写死，避免发版漏改。
- 设置面板「用户交流群」去掉二维码下方的说明文字：有效期已标在二维码图片上，重复且容易过期。
- 仓库内用户交流群二维码换新（2026-12-01 版）；设置页与 README 都远程引用 `main` 上的图片，换图不需要发版。

## 0.3.4 — 2026-11-28

### Fixed

- 不再对每次模型调用固定传 `reasoningEffort: 'off'`：检索式改写、结果筛选、补卡与回答流改为按模型元数据解析，模型不支持 `off` 时回退到该模型的最低档，非推理模型则省略该参数；修复 `UNSUPPORTED_REASONING_EFFORT` 造成的「回答生成中断」以及改写/筛选静默降级（由 @buaazp 在 [#2](https://github.com/hAcKlyc/dsh-zsearch/pull/2) 定位并修复）。
- 模型元数据查询按 `provider/model` 缓存 5 分钟且失败不缓存，避免每次 LLM 调用都多一次元数据往返，同时保留模型切换后重新解析。

## 0.3.3 — 2026-11-19

### Added

- README 顶部增加用户交流群二维码。
- 设置面板底部增加「用户交流群」入口，引用 GitHub 远程二维码；图片加载失败时整个入口自动隐藏，不显示裂图。

## 0.3.2 — 2026-11-17

### Fixed

- Skill 检测增加 DSH `workspaceRegistry` 中已注册项目的 `.agents/skills/zhihu`；工作区里安装的知乎 Skill 不再显示「未检出」。缺失该服务或服务异常时保持原有本地/用户目录探测。

## 0.3.1 — 2026-11-17

### Fixed

- Windows：`cliCandidates()` 增加 `%LOCALAPPDATA%\ZhihuCLI\current\zhihu-cli.exe`、`USERPROFILE` 回退与 `ZHIHU_CLI_HOME` 的 `.exe` 后缀；安装成功后把 `binary_path` 写回运行时探测路径，修复「安装成功但 cli.found 恒为 false」。
- Windows：Skill 安装目录改用 `os.homedir()`，不再依赖空的 `HOME`。
- Windows：`Expand-Archive` 的路径改用 PowerShell 单引号转义，路径含 `'` 时不再断裂。

### Changed

- 发布到 npm：`dsh plugin --profile <profile> add dsh-zsearch` 可直接安装。
- README 与插件详情页安装说明改为 npm 优先；GitHub Release 和源码安装保留为备选。

## 0.3.0 — 2026-11-17

### Added

- **热门插件专题**：首页输入框下方新增专题入口；60 个社区插件按 GitHub Star 排序，卡片展示分类、简介、Star 与月下载。
- **插件详情**：复用 ZSearch 左答右证布局，左上插件卡 + AI 评价 + 右侧社区评价；插件模式通过 `mode=plugin&pluginId=` 走同一套检索/筛选/回答管线，使用专用 prompt。
- **一键安装**：经 DSH Plugin Manager 检查并安装到当前 Profile，保留第三方代码警告、安装脚本拦截与重启提示。
- Host 新增 `/zsearch/api/plugins/list`、`/plugins/install/inspect`、`/plugins/install`。
- `data/plugins.json`：60 条目录快照，按 Star 排序。

### Security

- 安装、配置、插件安装与检索流增加浏览器同源守卫，拒绝 cross-site 请求；未带浏览器安全头的本地 CLI 请求保持可用。

### Changed

- 右侧插件评测改为 JSON `groups` 分组契约，避免模型输出格式不匹配导致卡片扁平；无分组时回退到“其他评价”。
- 版本 0.3.0；插件专题的每次详情都重新生成，不写入普通搜索的面板状态。
- 插件目录为 2026-11-04 快照；旧 `dsh-zmarket` 的功能后续以本专题为准。

## 0.2.0 — 2026-11-15

### 2026-11-17 首页精简

- 移除首页标题下方的说明文字；标题与搜索框间距调整为 44px。

### 2026-11-17 参数调整

- 检索候选上限：知乎 20 → **50**、全网 12 → **20**；候选正文 420 → **500 字**；
  扩词 2–3 → **3–4 条**，最多 5 条查询。
- 分组调用 `maxTokens` 2400 → **8000**；移除全局 12 张卡上限；组数/每组条数调整为 **4–6 组、每组 2–6 条**（最多约 36 张）。
- 回答调用 `maxTokens` 8000、`reasoningEffort: off`（见下方 Fixed/Changed）。
- 回答 system prompt 重写：改为「表达与篇幅 + 引用」两段；正文 300–800 字（简单问题 ≤200），
  要求标准 Markdown、先给判断、不加套话；引用新增事实口径、资料冲突、被引用指令等规则。

### 2026-11-17 Markdown 渲染

- 客户端回答渲染器重写：支持 h1–h6、段落/软硬换行、粗体/斜体/删除线、行内代码、围栏代码块
  （语言标签 + 复制）、表格（对齐）、引用、嵌套有序/无序列表、任务列表、链接/自动链接、
  图片、分隔线、Setext 标题。
- 原始 HTML 不执行，按文本转义；链接只允许 http(s)/mailto/相对地址，图片只允许 http(s)，
  加 `loading=lazy` 与 `referrerPolicy=no-referrer`。
- 新增渲染测试：代码块内容不解析、表格、嵌套列表、任务列表、图片、原始 HTML 转义、Setext、分隔线。
- 修复真实 React 下列表项内容读取为 `undefined` 的问题：React element 的 children 在 `props.children`，
  不在顶层 `children`；此前测试 stub 同时提供两者，掩盖了空 bullet/白屏。

### 2026-11-17 设置面板

- 右上角改为统一操作区：DEBUG 在左、设置按钮在右，二者都在非拖拽层，修复 DEBUG 点击不稳定。
- 设置面板：主题（跟随/浅色/深色）、回答字号、密度、动效、划词浮层开关、每次强制刷新、
  顶栏统计、DEBUG 入口、数据清理、安装/诊断状态、关于。
- 设置存 `dsh-zsearch:settings.v1`，与 `panel.v1` 分开；清空本地面板不删设置。
- 强制刷新通过 SSE `refresh=1` 生效，不改 Host 配置。
- 诊断区展示 Skill/CLI/Secret、最近一次耗时与候选/卡片/引用/补卡统计，可复制。
- 修复顶栏选择器串联导致的布局事故：`padding-right:116px` 被误加到返回、搜索框、输入框、按钮和统计上，搜索提交按钮被撑成大蓝块；现只作用于结果页顶栏本身。

### 2026-11-17 Onboarding 重做

- 去掉大色团、巨型字标和三张独立卡片，改为与首页一致的淡蓝 wash + 网格 + 居中标题。
- 三步收进一张 setup 卡：01/02/03 进度、状态 pill、右侧「重新安装 / 更新 Secret」、单行 Secret 表单。
- 安装 CLI 或保存 Secret 后只刷新能力状态，不再自动关闭页面；「开始搜索」才离开。
- 底部固定安全说明：Secret 只进系统钥匙串，不进入仓库、日志或聊天记录。

### Added

- 筛选（模型 ②）与回答（模型 ③）并行：回答不再等待右栏分组完成。
- `candidateId` 引用契约：两个 prompt 共用候选编号，回答用 `[n]` 引用候选。
- `topic` 与 `citations` SSE 事件：主题晚到、引用编号到显示序号的映射单独下发。
- 「其他参考内容」补卡：回答引用了但没被筛进分组的候选，会单独摘句补到右栏底部
  （条件触发第 4 次模型调用）。
- 自动化测试：`test/integration.mjs`、`test/client-smoke.mjs`、`test/client-render.mjs`。

### Changed

- 回答（③）的输入从「≤12 条金句」改为「候选正文」：初始 ≤32 条，11-17 扩到 ≤70；`maxTokens` 1800 → 8000，`reasoningEffort` low → off。
- 检索候选正文截断 300 → 500 字（初始 420，11-17 调整）；知乎候选按词面重合 + 赞数排序，全网同站最多 2 条。
- 缓存改为筛选完成后写入，包含候选；命中缓存跳过扩词/CLI/筛选，但仍重新生成回答。
- 面板持久化 schema v1 → v2；旧状态会丢弃一次。
- 顶栏统计从「采纳 K」改为「精选 K」，有补充卡时显示「精选 K · 补充 J」。
- 首页视觉收敛：移除「ZSearch」字标行、底部说明行、输入框内的「知乎/全网」来源胶囊和外层阴影；
  背景从三团大色块改为很淡的顶部蓝色渐变，搜索框改为单行 + 发丝描边。
- 结果页信息收敛：顶栏移除「ZSearch」字标，搜索框改为绝对居中；左栏移除「你的问题」眉题和
  「ZSearch 综述 · 基于 N 条证据」头，问题标题直接接回答。

### Fixed

- 回答角标可能指向不存在的卡片（悬空引用）；现在每个能解析的角标都有对应卡片，
  解析不到的显示为不可点的灰色编号。
- 回答流的终止原因（`finish: error / aborted / max-tokens`）不再被忽略：以前流以半截
  文本结束也会被当成成功并直接 `done`；现在下发 `answer-status`，`done.answer` 带原因，
  客户端显示「回答生成中断」提示，并写入 DEBUG 日志与 `/zsearch/api/diagnostics`。
- 回答增加 180s 总超时；超时会保留已生成内容并说明原因。
- 诊断记录每次尝试的 finish / maxTokens / 首 token / 耗时，以及 retrieve / curation /
  firstAnswer / answer / backfill 分阶段耗时，用来定位“右栏先出、左栏卡住”的等待。
- 对话划词「ZSearch」气泡可能消失：`shell.overlay` 现在无条件注册，`layout` 改为点击时惰性获取。
  之前 `apply` 时若 `layout` 服务尚未挂载，整个浮层注册会被跳过。
- 回答首次尝试零文本时自动重试一次（400ms 后）：`error`/空 `stop` 用原预算；
  零正文重试仍是 8000；`aborted` 不重试。`done.attempts` 记录尝试次数。
- 缓存命中被误认为「0 次模型调用」；实际仍会调用一次回答模型，文档与实现已统一。

## 0.1.x（内部迭代）— 2026-11-13

未单独发版，包版本仍是 0.1.0。

- 视觉重做：DSH token、知乎蓝、左答右证两栏、结果页分组导航。
- 右侧证据改为「主题 + 2–4 组视角」，`MAX_CARDS` 从 10 改为 12（该全局上限已在 11-17 移除，组数/条数改为 4-6/2-6）。
- 回答 prompt 重写：结构、Markdown 规范、引用规则、长度 250–600 字。
- 候选排序加入词面重合；正文截断 300 → 420 字（随 0.2.0 一并生效）。

## 0.1.0 — 2026-11-04

首个可用版本。

- 「知乎 + 全网」双源检索、流式回答、引用卡、点击角标定位。
- 三步引导：安装知乎 CLI、配置 Access Secret、完成。
- 对话划词「ZSearch」入口；面板状态持久化；DEBUG 菜单。
- 三条 prompt：扩词、筛选摘引、回答，串行执行。
