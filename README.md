<div align="center">

<img src="assets/bridgeflow.svg" alt="Zotero BridgeFlow Logo" width="96" height="96" />

# Zotero BridgeFlow（桥引）

**面向 Zotero 10 ~ 12 的一体化科研读写工作台**

> 当前版本：**4.0.3** · 兼容范围：**Zotero `10.0` ~ `12.*`** · 开源协议：**AGPL-3.0-or-later**

[下载最新版本](https://github.com/groele/Zotero-BridgeFlow/releases/latest) · [核心原创功能](#核心原创功能) · [更新日志](CHANGELOG.md) · [安装包校验](#安装包完整性校验-v3120)

</div>

**Zotero BridgeFlow（桥引）** 在五层微内核架构之上整合了 **① 阅读工作区**、**② 可视化与简记**、**③ 检阅与反查**、**④ Word 引用**、**⑤ 每日文件夹**、**⑥ PDF 阅读**、**⑦ 科研配色** 与 **⑧ 科研图像** 八大独立子系统，串联从「多篇沉浸精读 ➔ PDF 批注、科研图像收集与配色提取 ➔ 集中简记与对比矩阵 ➔ 即时引文检阅/反查 ➔ Word 写作引用同步」的完整科研闭环。每个子系统均可在设置页独立热启停，按需启用。

---

## 4.0.0 · 项目图册与科研阅读

- 选择专辑后查看项目图册的论文数、图片数及来源清单。来源待核仅检查条目、附件关联和页码，不判断论文结论。导出整本专辑不受当前筛选影响，默认不含个人备注。批量操作可导出选中图表的离线 HTML。
- 按论文分组时组内单列。超过 80 张时每页 60 张，灯箱和全选保留整个筛选范围。可在科研图像设置中关闭。
- 在 PDF 中通过快速查找调用「正文与 SI 图号跳转」，输入 Fig. S2 等图号。只搜索同篇已打开 PDF，多个结果由用户选择。可用返回命令回到原页。
- 通过快速查找运行收藏健康检查，核实本库来源与缓存，按需导出报告。支持与旧专辑及子图共用已有数据。

## 核心原创功能

相较于单一职责的传统插件拼接，BridgeFlow 围绕真实论文精读、证据整理、科研作图与学术写作场景构建了以下核心原创能力：

1. **五层微内核架构与跨八域零耦合协同桥（`src/kernel/` + `src/bridges/`）**
   - 采用严格单向依赖微内核（`bootstrap` ➔ `kernel` ➔ `services` ➔ `domains` ➔ `bridges`），八大业务子域严禁横向直接导入，全部通过强类型窄契约端口（`DomainPortRegistry`）、自注册命令（`CommandRegistry`）与类型化事件总线（`TypedEventBus`）通信，任一子系统均可热启停而不影响其余模块；
   - 内置五大跨领域联动桥：复制引文自动沉淀至本地秒级反查库（`CopyHistoryBridge`）、Word 实时引用序数 `[N]` 投射至阅读侧栏与画廊看板（`CiteBadgeBridge`）、Spotlight `Ctrl+P` 一键将当前 Word 在引文献归组或生成对比矩阵（`SpotlightFusionBridge`）等，打通读写数据孤岛。
2. **OKLab 感知空间科研配色工作台与 PDF 插图取色（`src/domains/color-studio/`）**
   - 支持直接从论文 PDF 插图本地提取代表色卡，并在独立工作台中基于 **OKLab 感知均匀色彩空间** 进行单色精修或全局调色（可在圆盘中直接拖拽微调色点，超出 sRGB 色域时自动降低色度以保留明度与色相）；
   - 错位光谱按当前显示顺序最多绘制前 6 色，聚类散点图和导出保留整组配色。OKLab 色相盘、明度与图底对比度分布图和两张校样图在同一面板联动，支持原稿对照和色觉模拟，保留会话草稿撤销、另存副本及纯色号 JSON / PNG 色卡导出。
3. **独立科研图像子系统、同篇归组图表素材库、科研证据工作区与 SI 双页对照（`src/domains/images/` + `workspace` + `pdf-reader`）**
   - **独立科研图像与图表素材库**：独立于「阅读工作区」运行（关闭工作区或科研工作区仍可完整使用），在 PDF 阅读器左侧「PDF 图表目录」点击任意图表缩略图右上角书签图标，或在区域批注（`image` / `ink`）右键选择「收藏到图表素材库」，即可一键收藏并支持再次点击取消（不删除已有科研证据记录）；通过主窗口顶部工具栏图片书签图标（与 16px 标签页图标、页头标题共享单一彩色矢量源并支持升级自愈，紧邻科研配色图标，无需选中文献或打开 PDF，重复点击激活已有标签）、图表目录顶部「图表素材库」按钮、设置页直达按钮、Spotlight `> 图表素材库` 或科研工作区入口直达独立标签页紧凑网格画廊；
   - **同篇自动归组、专题专辑、高清大图灯箱、配色联动、独立备份与非破坏性子图裁剪**：默认按稳定 `(libraryID, parentItem)` 将同篇论文（含正文与 SI 附件）紧邻排列（跨文库或不同条目的同名论文绝不合并），论文组按最近收藏倒序、组内按图号自然序与页码排列且不插入分组标题条或强行换行；支持单图多专辑组织、内联创建/重命名/安全删除（删除专辑仅解除关联，保留全部原图与子图）、批量加入/移出专辑、与同篇/分类/搜索/灯箱一致的叠加筛选，以及按专辑导出 Markdown 清单与高清 PNG；安全渲染 `<sub>`/`<sup>`/`<i>`/`<b>` 学术标记且支持纯文本检索；点击卡片打开高清大图详情（优先无损区域批注 PNG 与按当前快照长边最高 2048 px 按需高清升级、支持筛选内 `←`/`→` 切换且在编辑/IME 期间屏蔽、适应窗口 / 多级缩放平移 / 90° 旋转、非破坏性子图框选裁剪生成独立高清 PNG 与自动编号、原图/PDF 双重回源、原图移除后子图仍可独立使用与 PNG 复制导出、可折叠信息抽屉、编辑分类备注与多专辑归属，关闭后保留原滚动位置与焦点）；支持在大图灯箱通过 `FigurePaletteBridge` 一键提取当前图表 OKLab 配色并携来源送入科研配色工作台，以及通过独立备份包导出含 SHA-256 清单的原图/子图/专辑并执行预检校验与同库无损合并恢复；
   - **科研证据工作区**：通过 `Ctrl+P` 输入 `> 科研工作区与证据矩阵`，按研究项目结构化录入文献自定义指标、数值、单位、物理页码来源、核心论点与审稿意见，支持跨图对照、保存筛选视图及 CSV / Markdown 导出，并可基于 Word 会话快照执行写作引用覆盖率自检；
   - 原创多维度 PDF 对照链路：支持工作区图表与 Supporting Information (SI) 按物理页码并排对照、右侧栏同条目多 PDF / 左右相邻标签页 / 锁定参考文档（`🔒`）实时对照，以及阅读器工具栏同条目多版本附件静默预挂载瞬切（保留原页码与缩放）。
4. **PDF 图表目录智能提取、页边双链批注与无损留白扩页（`src/domains/pdf-reader/` + `images`）**
   - **PDF 图表目录与可调提取参数**：在阅读器左侧原生侧栏并发预取识别全文 `Figure` / `Table` 题注（兼容双栏窄距、旋转图表、补充材料编号及无文字层嵌入图回退），可在「设置 → 科研图像」实时调节提取范围（全部 / 仅插图 / 仅表格）、缩略图长边（`240–1024 px`）、收藏与详情快照长边（`480–2048 px`）及自动裁剪 / 去白边 / 整页回退策略，点击精准定位并支持一键返回原阅读位置；
   - **页边批注与双向互链**：页边实时渲染可内联编辑的批注卡片与 SVG 引导线，输入 `[[` 即可触发模糊检索建立跨文献/群组库 `zotero://` 双向批注互链；配套全篇 **批注缩略图导航（Minimap）**、可跨标签钉图的 **悬浮图表卡片（Figure Pin）**、跨页标注合并与右侧留白 `.margin.pdf` 无损副本生成。
5. **逐页阅读热力图、虚拟滚动看板与跨文献批注对比矩阵（`src/domains/visual-notes/`）**
   - 高精度前台逐页阅读计时（空闲自动暂停、防系统休眠漂移），在主文库题名后无损叠加 16 分桶相对阅读热力条，扩展阅读状态、星级评价、阅读时长、标注分布、简记五大原生文库列（5,000 条级 O(1) LRU 缓存）；
   - 基于 Fenwick 树虚拟滚动的 PDF 封面瀑布流画廊与 7 维度拖拽看板，以及五档范围切换的 **集中笔记与跨文献批注对比矩阵**（单元格悬停回跳 PDF 原页 `↗`、带引文摘录复制 `❝`、按 Word 引用状态筛选并一键批量插引或导出 Markdown / CSV / HTML / Zotero Note）。
6. **多重窗口安全核验的 Word 双向协同与零污染原子缓存（`src/domains/word-cite/` + `bridgeflow-cache/`）**
   - 右侧栏独立 **Word 引文协同面板** 集成三列引用统计、分组「仅补插未引」、按条目类型判定的元数据缺失提醒，以及穿透回收站恢复原条目或从 Word 内嵌 CSL-JSON 重建并经 `dc:replaces` 自动重连的 **断链引文双路径自愈**；
   - **高安全边界 Windows 拖拽插引**：同时校验拖拽来源条目快照、Word 正文编辑区坐标、前台窗口句柄、进程与文档标题（多独立 Word 进程或目标不明时自动拦截防误插，并发互斥防重，中断回滚前二次核验临时域实现零残留）；
   - **全隔离持久化架构**：简记（含最近 30 版历史）、阅读热力、星级、工作区快照、反查历史与收藏色卡全部通过 `.tmp` 原子替换与 `.bak` 备份独立存放于 `bridgeflow-cache/`，支持带 SHA-256 校验的本地备份包导出与模块级选择恢复，绝不污染 Zotero 原生字段或导致 `prefs.js` 膨胀。

---

## 快速安装与上手

1. 本地测试请选取 `Zotero-BridgeFlow-4.0.3.xpi`。
2. 打开 Zotero，进入 **工具 (Tools) → 插件 (Plugins)**，点击右上角齿轮图标选择 **Install Plugin From File…** 并选取 `.xpi` 文件。
3. 安装后即可直接使用：
   - **`Ctrl+P` / `Cmd+P`**：呼出 Spotlight 全局快速查找与命令面板；
   - **顶部标签栏与左侧垂直侧栏**：管理阅读分组、固定/休眠标签、自动备案与会话快照；
   - **主工具栏图标组**：`▦ 画廊/看板`、`≣ 笔记/标注`、科研配色工作台、科研图像素材库与每日文件夹日历一键直达；
   - **右侧条目面板**：实时预览 CSL 引文、反向逆查引文、对照多份 PDF 附件并操作 Word 引用卡片；
   - **设置 → Zotero BridgeFlow**：在 10 个水平选项卡（总览 + 八大子系统 + 存储维护）中按需开关模块与微调外观行为。

---

## 功能开关

在 **设置 → Zotero BridgeFlow** 中：

- **总览页** 提供八大子系统的独立总开关（含 `⑧ 科研图像` `modules.images.enable`），任一模块停用后其对应页顶部显示恢复横幅。
- **科研图像页（第 9 选项卡）** 集中管理 PDF 图表目录快速检阅器（`visualNotes.figureInspector.enable`）、图表素材库（`workspace.research.figures`）、主窗口顶部工具栏图标（`workspace.research.figuresToolbarButton`）、同篇快速限定开关（`images.gallery.samePaperFilter`）、图卡大小调节与纯图浏览控件开关（`images.gallery.viewControls`）、非破坏性子图框选裁剪开关（`images.gallery.cropSubfigure`）、专题专辑开关（`images.gallery.albums`）、科研配色工作台联动开关（`images.gallery.paletteLink`，联动颜色采集模块）、独立备份与校验恢复开关（`images.gallery.assetBackup`）、一键打开素材库按钮及 6 项图片提取与处理参数（`images.extract.scope`、`thumbnailMaxSide`、`snapshotMaxSide`、`autoCrop`、`trimWhitespace`、`fallbackFullPage`）与一键恢复提取默认参数。科研图像完全独立于「阅读工作区」与「科研工作区」开关；停用科研图像或素材库会立即关闭已打开的素材库标签页与独立备份弹窗并隐藏顶部图标、工作区入口、Spotlight、PDF 区域批注右键与图表目录入口，完整保留已保存数据与原图缓存，重新启用后立即恢复；单独关闭同篇限定、视图控件、子图裁剪、专题专辑、配色联动或独立备份仅热停用对应功能，不删除收藏、已有子图、专辑、色卡、备份包与已记忆偏好；单独关闭主工具栏图标仅隐藏顶部按钮，保留侧栏入口与已开标签页。
- **工作区页** 可分别控制科研工作区、跨文献检索、筛选视图、CSV / Markdown 导出、续读、图表对照、写作检查、论点、审稿意见、简记历史、本机备份、快照预览和 `@` 搜索。关闭简记历史会停止后续记录，保留已有版本。更改科研工作区的选项会关闭已打开的科研面板，请先保存编辑。

画廊设置可关闭按文献着色。检阅页可控制批量反查、批量插引和匹配说明。Word 与每日文件夹页分别提供引用列范围切换、手动目录整理的开关。关闭功能不会清空已保存数据。

## 科研工作区与每日文件夹

在 Spotlight 输入 `> 科研工作区`，选择文献后可以录入自定义字段、数值、单位、来源、页码、论点与审稿意见，保存视图并导出 CSV。图表与 SI 对照按已保存的物理页码并排显示 PDF 页面。项目按记录的项目名组织。写作检查只读取 Zotero 的 Word 会话快照，章节由用户标记，覆盖率按整篇文档计算。画廊按条目显示浅色背景，颜色不代表状态。

- 输入 `> 图表素材库`（或点击主窗口顶部工具栏图片书签图标、PDF 阅读器「图表目录」顶部「图表素材库」按钮、区域批注右键「打开图表素材库」或「设置 → 科研图像」打开按钮）直达独立画廊标签页：支持同篇论文（含正文与 SI）自动归组与自然图序排列、阅读器缩略图右上角书签一键收藏/取消（不删除含科研字段的旧证据记录）、按全部/插图/表格与分类筛选、兼容化学式/上下标的多词检索、高清大图灯箱（`←`/`→` 切换、100% 缩放拖拽平移、可折叠信息抽屉）与一键「返回 PDF 位置」，并可在工作区启用时跳转「高级科研工作区」。
- 输入 `> 科研图像独立备份与恢复` 导出含 SHA-256 校验清单的科研图像目录包（原图、子图、专辑与缓存图像），或执行只读预检与同库无损合并恢复（拒绝路径穿越、损坏与跨文库导入，写入前保存 `.bak` 快照并在异常时自动回滚）。
- 输入 `> 全库批注` 检索当前库 PDF 批注和条目简记，或改选当前分类、选中文献。输入 `@` 分页查找打开的标签。
- 输入 `> 备份工作区` 导出带 SHA-256 的本地数据包。输入 `> 验证或恢复` 预览并选择模块，仅适用于原文库。恢复前另存副本，评级以本地已有数据优先。此包不包含 Zotero 文库、PDF、Word 文档或宿主设置。
- 输入 `> 简记历史` 查看所选文献最近 30 个历史版本。科研记录和历史保存于独立的 `reading/research-data.json`。
- 输入 `> 切换 Word 引用列范围` 可指定当前、单个或所有文档。批量反查仅允许唯一精确匹配经确认后插入。
- 每日文件夹使用 YYYY / YYYY-MM / YYYY-MM-DD 层级。浏览不会合并目录。输入 `> 检查与整理每日文件夹` 可预览并确认整理历史日期目录。整理会修改 Zotero 分类，请先备份文库。

## 功能模块

### 1. 阅读工作区与快速查找 (`workspace`)

- **双模标签工作区**：
  - **顶部水平分组标签栏**：支持滚轮横向滚动、`compact` / `auto` / `normal` 三态紧凑度、分组双击内联改名、色点可视化调色盘（含自定义 Hex）、拖拽成组与 `Compact Top Bar`；
  - **左侧可调宽垂直侧栏**：支持 `分组` / `集合` / `状态` 三视图切换、批量操作、拖拽排序、Word 引用序数徽标 `[N]` 与阅读进度条。
- **三态标签生命周期与自动工作区备案**：
  - 支持固定防误关、手动/空闲批量休眠释放内存与虚拟成员保留；
  - 原生标签普通右键保留 Zotero 和其他插件的菜单。启用水平分组和标签增强菜单后，用 **Alt + 右键** 打开 BridgeFlow 菜单；
  - 新建、改名或更新分组时默认在工作区会话中自动同步备案，右键 **「关闭组」** 可一键关闭分组及组内全部已开标签，同时保留工作区备案随时恢复；
  - 工作区中心（Hub）支持手动快照、分组模板、滚动自动快照、按期刊/会议快速归组、阅读统计摘要与 JSON 导入/导出。
- **Spotlight 全局检索与阅读计时**：
  - `Ctrl+P` / `Cmd+P` 默认按最近访问（MRU）展示已开阅读标签，支持 `@` 跨标签标注/简记直达跳转、`#` 标签/色别/分组筛选、`>recent` 最近关闭与 `>` 快捷命令；支持 `Ctrl+Enter` 直插 Word、`Alt+Enter` 速拷 CSL 引文与 `<mark>` 命中高亮；
  - 高精度前台阅读计时（3 分钟无操作空闲暂停、单跳 30 秒防休眠漂移），悬停标签展示精确阅读时长、当前页、峰值停留页、标注数与逐页热力条。

### 2. 阅读可视化、画廊看板与笔记中心 (`visual-notes`)

- **五大原生文库列与题名热力图**：
  - 在主列表按需启用 **阅读状态**、**评级**、**阅读时长**、**标注分布** 与 **简记** 五列，并在题名后叠加最多 16 分桶的相对阅读热力条（不修改 Zotero 原生题名字段）；全部列内置 5,000 条级 O(1) LRU 缓存与局部失效刷新；
  - **阅读状态**：基于 `/` 前缀彩色胶囊，支持不破坏多选的批量指派、键盘 `↑/↓/1–9` 快选与 6 色快捷色板新建；支持按文库纳入个人斜杠标签，默认不注册原生题名前彩色圆点，可在设置中按需开启并安全回撤；
  - **星级评价**：`1–5 ⭐` 连续悬停预览与批量打分，默认写入独立缓存 `item-ratings.json` 零污染文库，兼容读取或切换 `Extra` 字段与星标标签。
- **画廊视图与多维度拖拽看板 (`Gallery & Kanban`)**：
  - 采用原生 DOM 注入与 `ZoteroPane` 状态桥接，保留原生多选、键盘导航与右键 `#zotero-itemmenu` 菜单；
  - 内置 Fenwick 树虚拟滚动与离屏 PDF 首页封面磁盘缓存，支持瀑布流画廊与 7 维度拖拽看板（含 Word 引用状态分组与 `W[N]` 徽标，跨列批量改状态/评级），多选 2 张以上弹出悬浮批量操作条（成组打开 / 对比矩阵 / 批量插引），卡片最小宽度（140–440 px）与封面高度（0 自动，最高 360 px）即时生效。
- **集中笔记与标注管理中心 (`Notes & Annotations Hub`)**：
  - 支持在 **当前分类/视图**、**已选文献**、**已开阅读标签**、**Word 已引用** 与 **当前阅读分组** 五档范围间切换，默认在 Zotero 标签页打开，也可在设置中切换为独立窗口；
  - **标注汇总页** 支持忽略图表类标注、评注优先、语义颜色/关系类型筛选、内联编辑评注、带引文复制（`❝`）、一键插引与布尔检索（`&&` / `||`）高亮；**笔记与简记页** 同屏展示独立子笔记与条目简记并支持直接补写编辑，一键进入跨文献 **批注对比矩阵**（支持单元格悬停回跳 PDF `↗` 与带引文复制 `❝`、Word `[N]` 实时徽标与引用状态筛选，以及导出 Zotero Note / Markdown / CSV / HTML 或批量插入 Word）。

### 3. 侧栏引文预览与反查 (`inspector`)

- **CSL 实时引文预览**：在右侧条目面板实时渲染文内引用与参考文献列表，内置样式快捷下拉（跟随 QuickCopy / 最近 5 个样式 / 已安装样式）、`A−`/`A+` 字号步进与一键复制富文本/纯文本。
- **紧凑引文反向逆查**：识别手动粘贴文本中的作者、年份、期刊、卷期、页码、DOI、arXiv 与本地历史记录；支持多行参考批量反查（一键全选命中并批量插入 Word），未入库 DOI/arXiv 提供外部打开与复制降级；多条结果按每页 24 条分页展示并记住焦点。

### 4. Microsoft Word 引用追踪与标签治理 (`word-cite`)

- **Word 引用轻卡片**：在右侧栏呈现文档连接状态、三列紧凑统计（已引用文献 / 文内引用 / 待找回）、当前条目/当前分组一键插引、「仅补插未引」、一键进入分组对比矩阵、断链引文找回，以及按条目类型识别的元数据完整性提醒。 关闭“检阅与反查”后，Word 引用面板仍可独立使用。
- **引用序数列与 Word 插引**：在文献库展示原生 **引用** 列（默认仅顶层条目显示，可开启子条目优先并回退父条目；优先读取 Citeproc 真实序号并统计频次），支持 Windows 拖拽插入可编辑 Word 引文，并检查目标窗口与当前文档。拖放时核对前台窗口句柄、Word 进程与标题，存在多个可见的 Word 进程、同名文档或无法唯一确认目标时停止插入。先把 Word 光标放在插入位置，再拖文献到正文编辑区。按住 Alt 开始拖动可保留 Zotero 原有的文本拖放。带文件的附件拖放保留原生行为，引用时请拖动父条目。正在插入时，新请求会返回忙碌状态，不会排队写入。Windows 系统库会触发原生代码能力提示。反查仅处理主动粘贴的文本，复制操作使用剪贴板。
- **缺失/回收站引文找回**：支持通过 URI 穿透恢复回收站原条目（保留附件与批注），或依据 Word 内嵌 CSL-JSON 备份重建/查重复用并通过官方 `dc:replaces` 自动重连，支持多 Word 窗口防误刷守卫。
- **文集与标签自动治理**：自动维护置顶的 Word 关联临时文集，并按可配置前缀（默认 `/Citations`）通过串行队列同步已引用标签。

### 5. 每日文件夹 (`daily-folder`)

按文库管理日期归档、日历热力图和历史回填。自动建夹采用 `Daily Folder / YYYY / YYYY-MM / YYYY-MM-DD`，仅写入可编辑文库。

### 6. PDF 阅读 (`pdf-reader`)

- **侧栏 PDF 预览与多文档对照**：按页延迟渲染与远页 Canvas 内存回收，支持缩放、页码跳转、锁定当前对照文档（`🔒` 跨标签切换保持不变）、下拉任选已开阅读标签页对照、单条目多 PDF（正文 / SI）或左右相邻标签页快速对照，以及一键在文件管理器中定位 PDF 文件夹。
- 在“PDF 阅读”中可分别控制侧栏预览和文件定位。停用“检阅与反查”不影响这两个面板。工作区的“图表与 SI 对照”需要启用 PDF 阅读，可独立于侧栏预览使用。旧版的缩放、位置及显示设置沿用原值。
- **同条目多附件瞬切器**：当文献包含多个附件（正文 PDF、Supporting Information、译文、网页快照或 EPUB）时，在阅读器工具栏自动显示 `共 N 个版本`，静默预挂载目标视图并保留页码与缩放；支持停用工作区后独立运行，工作区启用时自动交接标签分组与固定状态。
- **PDF 页边批注、双向互链与科研读图工具**：
  - 在阅读器页边实时渲染并内联编辑批注卡片、一键复制带引文摘录（`❝`，`Shift+Click` 复制 Markdown 引用块）与 SVG 引导线；输入 `[[` 触发光标级模糊检索与键盘快选（`↑/↓/Tab/Enter`），快速建立跨文献/群组库 `zotero://` 双向批注互链；
  - 提供全篇 **批注缩略图导航 (Minimap)**（含实时视口滑块、点击跳页、同色序号 `i/N` 与右键同色循环跳转）、支持缩放（`−`/`+`/`Ctrl+滚轮`）与跨标签悬浮钉图（`⇪`）的 **悬浮图表卡片 (Figure Pin)**、跨页标注右键合并、选词弹窗自定义颜色精简（默认 5 色，支持 3/5/8 色自由勾选）以及无损生成右侧留白 `.margin.pdf` 副本。
  - **PDF 图表目录**（隶属「⑧ 科研图像」子系统，在「设置 → 科研图像」配置）位于阅读器左侧原生侧栏。缩略图随滚动生成，支持按编号、题注和页码筛选、点击跳转并返回阅读位置；开启「图表素材库」后，顶部提供直达独立画廊页面的「图表素材库」入口与计数徽标，每张缩略图右上角提供一键收藏/取消书签按钮。

### 7. 科研配色 (`color-studio`)

- **交互与感知空间细节**：单色精修直接显示“色值与色差”和“推荐配色”，全局调色也保留推荐配色。点击 RGB、HSL 或 OKLab 一行可复制该色值。旁边的柱图按色号显示与选中色的 OKLab 色差，柱越短越接近。色差按当前模拟视图计算，柱高按本组色差缩放。悬停或聚焦可查看精确 ΔE，点击柱子切换精修对象。右侧上方显示 OKLab 色相盘和明度图，下方显示错位光谱和聚类散点图。窗口内可用宽度不足 1200 像素且已有收藏时，初次打开会收起列表，点击“色库”可展开。点击色块、图例、光谱线或散点簇精修单色，可用左右方向键切换色块，或直接输入明度、色度和色相；单色精修超出 sRGB 色域时会降低色度以保留明度和色相，面板显示转换后的实际值。用精修栏顶部的切换按钮选择单色或全局调色，聚焦后可按左右方向键切换模式，原色模式可拖动圆点微调未锁定的颜色。OKLab 圆盘中角度表示色相、半径表示色度，右侧按色号显示明度与实际图底对比度；点击“最近色对”可交替选中最相近的两色。错位光谱与聚类散点图使用模拟数据，点击“查看原稿”可在原位对照；视觉模拟影响预览与当前视图诊断，复制色号（按显示顺序复制整组颜色）和导出代码使用精修后的实际颜色。切换色卡会保留本次工作台内的草稿和撤销记录，关闭前请点击“另存副本”。区分度评分为启发式指标，不能证明符合出版或无障碍标准。
- 工作台负责收藏、精修、图表校样和导出。关闭“PDF 插图配色参考”只移除阅读器取色入口，仍可打开工作台；主文献库工具栏入口按钮也可在设置中独立开关。提取图像和像素仅用于本地计算。
- 主动收藏和精修副本保存在 Zotero 数据目录的 `bridgeflow-cache/color-palette/` 下，沿用历史位置，不跟随反查目录设置。保存失败会保留原记录。达到 300 组后请先备份整理，新增不会挤掉旧收藏。
- 自动取色默认只在内存中复用。按需开启磁盘缓存后最多复用 60 篇，超过 30 天的结果不再使用。关闭后旧文件保留，需移除时在“存储维护”中单独清除取色缓存。编辑草稿只在当前工作台内保留。
- 工作台的“纯色号 JSON”只复制全部收藏的 HEX 色号。默认 PNG 不显示名称或论文题名，需标注时请选“含名称和题名”。设置中的完整备份和本机收藏是明文 JSON，包含名称、论文题名、页码和本地来源标识。仅在可信的同一文献库恢复链接，取消链接恢复仍可导入色卡。重复 ID 或来源会跳过。请妥善保管备份和目录访问权限。

### 8. 科研图像 (`images`)

- **独立子系统与多入口直达**：通过总览「⑧ 科研图像」（`modules.images.enable`）与独立「科研图像」设置页（第 9 选项卡）管理，完全独立于「阅读工作区」与「科研工作区」。支持通过主窗口顶部工具栏彩色图片书签按钮（`#zbf-tb-figure-library`，按固定槽位紧邻科研配色图标，不依赖选中文献或打开 PDF，重复点击激活已有标签）、PDF 阅读器左侧「PDF 图表目录」顶部入口、区域批注右键菜单、Spotlight `> 图表素材库` 与设置页按钮打开独立图表素材库标签页。
- **三端图标共源与样式自愈**：主窗口工具栏图标、Zotero 16px 标签页图标与素材库页头标题图标共用 `figure-library-icon.ts` 单一彩色矢量源，标签页样式严格限定在图表素材库 `data-item-type` 作用域并在升级后原地自愈。
- **同篇快速限定（含 SI）、自然图序与安全学术标题**：画廊采用行优先紧凑网格（无分组标题条或强行换行），默认按稳定 `(libraryID, parentItem)` 键将同篇论文的正文与 SI 图表紧邻排列，跨文库或不同条目同名论文绝不误合并；点击卡片上的论文来源题名即可一键限定同篇收藏（含 SI），通过顶栏下方同篇状态条「返回全部」或 `Esc` 精准恢复原筛选、滚动位置与卡片焦点；论文组按最近收藏时间倒序，组内按中英文图号自然序排列，且与筛选和详情灯箱切换顺序完全一致；文献标题与图注安全渲染 `<sub>`/`<sup>`/`<i>`/`<b>` 等白名单学术标记，防止原始标签泄漏与 XSS，搜索支持纯文本匹配。
- **图卡大小调节与纯图浏览**：顶栏提供小 / 中 / 大三档图卡尺寸调节（`images.gallery.cardSize`）与纯图浏览开关（`images.gallery.imageOnly`）并持久化记忆偏好；纯图模式下悬停或键盘聚焦仍可查看论文来源与快捷操作，并支持聚焦卡片快捷键（`P` 同篇 / `J` 定位 PDF / `C` 复制）。演进规划详见 [docs/research-image-roadmap.md](docs/research-image-roadmap.md)。
- **高清大图灯箱操作**：点击卡片打开详情灯箱，优先加载无损区域批注 PNG，PDF 书签在当前 `snapshotMaxSide` 更高时按需高清升级（调低参数保留既有更高清缓存）；支持筛选内按钮与 `←`/`→` 方向键切换（输入框编辑与 IME 组合期间自动屏蔽快捷键）、适应窗口 / 100% 原尺寸切换与 100% 模式下指针拖拽平移、可折叠右侧信息抽屉、编辑图号/分类/备注、一键「返回 PDF 位置」精准定位，`Esc` 关闭后恢复原滚动位置与触发卡片焦点。
- **图片提取与处理参数（设置 → 科研图像，实时生效）**：
  - `images.extract.scope`：图表目录提取范围（`all` 全部 / `figure` 仅插图 / `table` 仅表格，默认 `all`，切换直接复用索引缓存）；
  - `images.extract.thumbnailMaxSide`：侧栏缩略图长边（`240–1024 px`，默认 `440`）；
  - `images.extract.snapshotMaxSide`：收藏与详情快照长边（`480–2048 px`，高清 `2048`，默认 `880`）；
  - `images.extract.autoCrop`（默认开启）、`images.extract.trimWhitespace`（默认开启）与 `images.extract.fallbackFullPage`（默认开启）；提供「恢复图片提取默认参数」按钮，不改动原 PDF 与已保存缓存。
- **旧收藏兼容与缓存隔离**：沿用 `reading/figure-bookmarks.json`、`figure-images/` 与 `reading/research-data.json`（由 `ServiceContainer` 单实例共享），兼容展示既有含图号科研证据记录；取消书签不删除含科研证据字段的旧记录，停用模块或重置参数均保留已收藏数据与图片缓存。

---

## 跨领域联动 (`src/bridges/`)

| Bridge 模块 | 协同能力 |
|---|---|
| `CopyHistoryBridge` | 从标签页右键、CSL 预览面板或 Spotlight 复制引文后自动沉淀至本地反查历史库 |
| `CiteBadgeBridge` | 将 Word 正在引用的条目标识与序数实时投射到垂直侧栏与悬停预览卡片的 `[N]` 徽标 |
| `SpotlightLookupBridge` | 工作区与检阅同时开启时提供快速反查，不依赖 Word 的启停状态 |
| `SpotlightFusionBridge` | 通过 `Ctrl+P` `>` 命令一键归组当前 Word 正在引用的已开文献，或直接生成对比矩阵 |
| `VisualNotesBridge` | 将独立简记、阅读热力进度变更与 `Extra` 同步桥接至主文库列及条目信息面板 |

反查、简记与批注矩阵统一复用工作区打开接口，已开标签直接激活，工作区停用时自动回退原生阅读器。

---

## 独立持久化缓存 (`bridgeflow-cache/`)

插件持久化数据默认存放在 `<Zotero 数据目录>/bridgeflow-cache/`（支持自定义路径的模块可在「存储维护」指定目录，重启生效），均采用 `.tmp` 原子替换、`.bak.json` 备份与串行写入队列，彻底脱离 `prefs.js` 膨胀风险：

| 缓存路径 | 存放数据 | 隔离与维护策略 |
|---|---|---|
| `reading/brief-notes.json` | 条目简记与标签备注模式 | 落盘确认后生效；清空本地简记不影响已同步至 Zotero `Extra` 的副本 |
| `reading/reading-progress.json` | 累计阅读时长、逐页停留热力与最近阅读时间 | 独立落盘，多端合并同一页按 `Math.max` 安全融合 |
| `reading/figure-bookmarks.json` | 视觉图表素材库书签、分类、备注与锚点元数据 | 独立原子落盘，取消收藏不删除 `reading/research-data.json` 中的科研记录 |
| `figure-images/` | 图表素材库持久化的缩略图与高清截图缓存 | 按来源键哈希保存，取消收藏时自动清理无引用图片 |
| `ratings/item-ratings.json` | 文献星级评价（按 `libraryID:itemKey` 索引） | 默认零污染存储，支持独立导出与清空 |
| `workspace/workspace-snapshots.json` | 工作区分组、折叠/固定/休眠态、虚拟成员与快照 | 清空工作区仅重置此文件，不伤及阅读时长、简记与评级 |
| `citations/citation-history.json` | 引文复制与反向逆查历史 | 独立容量上限与保留天数 TTL 管理 |
| `citations/ignored-reminders.json` | Word 引用中已忽略的元数据提醒记录 | 与反查历史隔离保存 |
| `color-palette/saved-palettes.json` | 主动收藏和来源信息 | 单独备份，清理自动缓存不会删除收藏 |
| `color-palette/figure-cache.json` | 可选自动取色结果、附件与图号标识、筛选条件、时间 | 默认关闭，不写入原图、像素、题名或 PDF |
| `covers/` | 可再生的 PDF 首页缩略图缓存 | 自动淘汰过期文件，清理仅触及插件识别封面 |

---

## 架构、开发与验证

### 架构与技术栈

- **五层微内核边界**：`bootstrap.js` ➔ `src/kernel/` ➔ `src/services/` ➔ `src/domains/`（八大子域 `workspace`、`visual-notes`、`inspector`、`word-cite`、`daily-folder`、`pdf-reader`、`color-studio`、`images` 禁止直接横向导入）➔ `src/bridges/`；设置面板 `src/preferences.ts` + `src/prefs/` 仅依赖 `kernel` 与 `services`，中英文 Fluent（`en-US` ↔ `zh-CN`）键值严格对称。
- **工程工具链**：TypeScript `6.0.3`（`strict: true`、`tsc --noEmit`）、esbuild `0.28.2`（`minifyIdentifiers: false` 保留可读堆栈）、Valibot `1.5.0`。
- **本地开发命令**（需 Node.js `>= 22.14` 与 PowerShell）：

```bash
npm install
npm test        # 类型检查 + 22 项架构守卫 + 语法校验 + 单元测试 + 本机宿主契约检查
npm run build   # 编译产物 + 架构守卫 + 确定性打包 dist/Zotero-BridgeFlow-<version>.xpi
```

### 兼容范围与验证矩阵

| 维度 | 状态与说明 |
|---|---|
| **声明兼容范围** | `manifest.json` 与 `update.json` 声明 `Zotero 10.0` ~ `12.*`（基于 Gecko 140+ / 153+ 标准 ESM 与 Web Components） |
| **Zotero 10.0.11（Windows）** | **实测 PASS**：`npm test` 通过 `tsc --noEmit`、22 项架构守卫（含单文件 ≤ 360 行、全链路版本对齐与科研图像解耦守卫）、478 项 Node 单元测试及本机 `omni.ja` 6/6 宿主符号契约检查（Gecko `140.17.0`） |
| **Zotero 11 / 12** | **待真机补测**：已完成 API 前瞻静态守卫与兼容声明，尚无本地 Zotero 11 / 12 二进制环境实机验证 |
| **自动化能力边界** | 单元测试与宿主符号契约校验不等同于完整桌面 GUI E2E（如真实 Word COM 拖拽插引与复杂界面渲染交互仍建议结合桌面实测） |

---

## 安装包完整性校验 (`v4.0.3`)

- 文件名：`Zotero-BridgeFlow-4.0.3.xpi`（`656,087` 字节，19 个运行时文件，确定性构建）
- SHA-256：`333EC15EB065879A29FCCF5D1682F84DF8390A62DDA79B0308E46092C42318C7`
- SHA-512：`250DF97457E4A2C46D20DD27F001F4123E7DCA80BFBF9EA039DDF5BD368ACB766B3D8FB38EF2669844116E4BECA33EFF1EDEC862BD12832173DE58AA1F8A61F2`

---

## 开源协议与致谢

### 开源协议

- 本项目采用 **[GNU Affero General Public License v3.0 or later (AGPL-3.0-or-later)](LICENSE)** 协议开源。
- 本项目为独立维护的科研工作流整合插件，与 [Zotero](https://www.zotero.org/) 官方、Microsoft 官方及下方所有上游参考插件作者均无隶属关系。各上游项目与第三方组件的原始版权、署名及许可证义务继续归各自权利人所有。

### 整合来源（Zotero Flow 系列原独立插件）

| 原独立插件 | 仓库链接 | 对应子系统 | 协议 |
|---|---|---|---|
| **Zotero TabFlow** | [groele/Zotero-TabFlow](https://github.com/groele/Zotero-TabFlow) | 多标签阅读工作区、分组、固定/休眠与会话快照 | AGPL-3.0-or-later |
| **Zotero ViewFlow** | [groele/Zotero-ViewFlow](https://github.com/groele/Zotero-ViewFlow) | 条目侧栏 CSL 实时引文预览、紧凑引文反查与 PDF 对照 | Apache-2.0 |
| **Zotero CiteFlow** | [groele/Zotero-CiteFlow](https://github.com/groele/Zotero-CiteFlow) | Microsoft Word 引用频次列、文档分类与拖拽插引 | AGPL-3.0-only |

### 参考与致敬的上游开源插件

本项目在架构演进、功能设计与交互细节上深入参考或衍生自以下优秀的开源 Zotero 插件，谨向各位原作者与社区贡献者致谢：

| 参考插件 | 仓库链接 | 作者 | 主要参考特性 | 上游协议 |
|---|---|---|---|---|
| **ZoteroPreview** | [dcartertod/zotero-plugins](https://github.com/dcartertod/zotero-plugins) | David Carter | 条目侧栏实时 CSL 引文预览架构（ViewFlow 上游） | Apache-2.0 |
| **Easier Citation** | [MuiseDestiny/zotero-citation](https://github.com/MuiseDestiny/zotero-citation) | MuiseDestiny (Polygon) | Word 引用列、文档临时分类、快捷键与拖拽插引（CiteFlow 上游） | AGPL-3.0-or-later |
| **Tab Enhance** | [Rphone/zotero-tab-enhance](https://github.com/Rphone/zotero-tab-enhance) | Rphone | 垂直标签侧栏、三视图切换、持久化虚拟分组与右键增强 | AGPL-3.0 |
| **Tab Manager** | [Ueky2000/zotero-tab-manager](https://github.com/Ueky2000/zotero-tab-manager) | Ueky2000 | 行内水平分组、备注别名、久未查看建议关闭与快速搜索 | AGPL-3.0 |
| **Zotero Tab Manager** | [rg4sun/zotero-tab-manager](https://github.com/rg4sun/zotero-tab-manager) | rg4sun | Edge 风格水平彩色分组、拖动两标签叠放建组 | AGPL-3.0 |
| **Weavero** | [mjthoraval/Weavero](https://github.com/mjthoraval/Weavero) | Marie-Jean Thoraval | 固定标签、工作区会话保存恢复、批注链接与 Zotero 10+ 现代实践 | AGPL-3.0 |
| **Better Vertical Tabs** | [LightWindW/zotero-better-vertical-tabs](https://github.com/LightWindW/zotero-better-vertical-tabs) | LightWindW | 阅读器休眠释放内存、作者/刊名/阅读时间展示与悬停预览 | AGPL-3.0 |
| **Vertical Tab Groups** | [Daniel-Addae/zotero-vertical-tab-groups](https://github.com/Daniel-Addae/zotero-vertical-tab-groups) | Daniel-Addae | 文献集合与垂直标签共存视图 | MIT |
| **Group Tabs by Collection** | [ppavlidis/group-tabs-by-collection](https://github.com/ppavlidis/group-tabs-by-collection) | ppavlidis | 按所属文献集合自动归组及多集合归属规则 | 以原仓库为准 |
| **Tab Groups** | [shourovj/zotero-tab-groups](https://github.com/shourovj/zotero-tab-groups) | shourovj | 彩色标签分组与拖拽排序交互 | AGPL-3.0 |
| **GroupTag** | [Ares960826/zotero-grouptag](https://github.com/Ares960826/zotero-grouptag) | Ares960826 | Chrome 风格分组视觉与底色指示条 | 以原仓库为准 |
| **Spotlight** | [Royshare/zotero-spotlight](https://github.com/Royshare/zotero-spotlight) | Royshare | `Ctrl+P` 全局快速查找与命令面板体验 | 以原仓库为准 |
| **Daily Folder for Zotero** | [b3000kcn/daily-folder-for-zotero](https://github.com/b3000kcn/daily-folder-for-zotero) | b3000kcn | 按日期层级自动归档、工具栏日历弹窗与历史回填工作流 | MIT |

### 生态与工程工具致谢

感谢 [Zotero](https://github.com/zotero/zotero) 核心开发团队与 CSL 引用样式社区，以及 [TypeScript](https://github.com/microsoft/TypeScript)、[esbuild](https://github.com/evanw/esbuild)、[Valibot](https://github.com/fabian-hiller/valibot) 与 [zotero-types](https://github.com/windingwind/zotero-types) 等开源工具链维护者。
