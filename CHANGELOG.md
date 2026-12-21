## v3.3.7 - 2026-12-21

- 侧栏 PDF 附件菜单打开时固定位置和行高，勾号标记当前附件，点击后切换。

## v3.3.6 - 2026-12-21

- 修复侧栏 PDF 预览切换附件时下拉选择框抖动、反复重排以及难以分辨当前选中项的问题：按签名复用 `<option>` 节点不再在切换时清空重建，独立固定单行附件选择器避免 flex 换行跳动，切换加载期间保留视口高度防止滚动条闪烁，并将主视图标记由前置 `●` 改为后缀 `[主视图]` 以免与原生选中圆点冲突。

## v3.3.5 - 2026-12-21

- 退出时等待引用文集清理和标签写入结束，避免数据库提前关闭。
- Word 回滚重试前重新校验临时域，刷新时核对目标会话，取消已关闭窗口的待写入请求。
- 引用标签改名保留手工标签，分开记录暂不可写的旧标签，修复保存失败后的归属记录。
- 隔离异常会话和文集，同步前台稿件时避免相似标题误匹配。

## v3.3.4 - 2026-12-21

- 加固多文档引用编号同步、后台读取与开关切换、孤立引文信息更新和 Word 命令清理。

## v3.3.3 - 2026-12-21

- Word 拖拽引用成功后立即刷新引用列，避免等待其他文档的后台读取。

## v3.3.1 - 2026-12-21

- **修复「管理样式」窗口被文档首选项压住的问题**：文档首选项提到 Word 之上后立即取消 TOPMOST，只保留普通前台层级；DOM 焦点轮询在对话框获得焦点后或 4 秒后停止，不再反复抢回焦点，子窗口可正常操作。

## v3.3.0 - 2026-12-20

- **Word 引用模块稳健性加固**：
  - 文档首选项置顶与焦点恢复补丁改为在 runWordCommand 通过忙碌检查后才挂载，避免 Zotero 正在执行其他集成命令时误改其弹窗或误取消其流程。
  - 关闭文档首选项后若系统暂无前台窗口，不再直接放弃，而是安全地把焦点切回原 Word 窗口，减少首次插引被误取消。

## v3.2.9 - 2026-12-20

- **根因修复：置顶补丁挂载时机错误**：Zotero 在 `Integration.getSession()` 中、早于 `Interface.addEditCitation` 调用 `setDocPrefs` 弹出「文档首选项」，旧版补丁装在命令内部而从未生效。新增 `doc-prefs-focus.ts`，在 `execCommand` 前挂载 `displayDialog` 置顶补丁与 `Session.prototype.setDocPrefs` 焦点恢复补丁，命令结束后全部撤销。
- **彻底修复首次拖拽插引「文档首选项」窗口在慢加载或后台线程锁下仍沉底的问题**：
  - 修复 Gecko `js-ctypes` 中 `SetWindowPos` 的 `hWndInsertAfter` 参数类型（由 `intptr_t` 不可用/拒收普通数值 `-1` 改为 `ctypes.voidptr_t(-1)` 标准 `HWND_TOPMOST` 指针）。
  - 针对 `integrationDocPrefs.xhtml` 同步加载 4 份脚本与 3 份 `.ftl` 语言包耗时常超过 `300ms` 的实际情况，将新窗口监控从短时 `300ms` 改为持续 `25ms` 轮询（最长 `12s`），直到窗口真正变为可见并进入前台。
  - 新增 Win32 `AttachThreadInput` 跨进程前台线程输入挂载 + `ShowWindow(SW_SHOW)` + `SetWindowPos(HWND_TOPMOST)` + `BringWindowToTop` + `SetForegroundWindow` 组合提权，突破 Word 占用前台锁时 Windows 对后台进程弹窗的 Z 序压制。

## v3.2.8 - 2026-12-20

- **修复新建 Word 文档首次拖拽插入引文失败、样式选择弹窗沉底及延迟更新模式插引校验问题**：
  - 针对 Gecko 140 在 Windows 上忽略 `alwaysRaised` 的平台限制，在 `NativeWordWindows` 新增 `watchAndRaiseProcessDialog`，通过 Win32 `SetWindowPos(HWND_TOPMOST)` + `BringWindowToTop` + `SetForegroundWindow` 将首次插引弹出的「文档首选项 / 选择参考文献格式」窗口强制置顶于 Word 之上。
  - 在程序化插引期间抑制 `session.progressBar` 异步重弹抢夺焦点，并在 `session.setDocPrefs` 完成后通过 `reactivateDroppedWordTarget` 等待弹窗句柄销毁、刷新拖放计时并多次安全重试恢复同一 Word 目标窗口前台焦点。
  - 插入新引文前预检 `_doc.canInsertField` 避免误报 `uncertain-write`，并修复关闭「自动更新引文」（`delayCitationUpdates`）后第 2 条起引文 `fieldIndex === -1` 校验误拒的问题。

## v3.2.7 - 2026-12-20

- 配色库顶部常显四种色觉模式及两种排序选项。窄窗口中标题与操作分行显示。

## v3.2.6 - 2026-12-20

- 配色库校样图随窗口可用高度调整，底部检查栏与精修面板对齐。

## v3.2.5 - 2026-12-20

- 配色库将单色数值与色差柱图并排显示。点击 RGB、HSL 或 OKLab 行可复制色值。默认标注最近色，悬停或聚焦其他色柱可读取精确 ΔE，点击切换精修对象。

## v3.2.4 - 2026-12-20

- 配色库在同一面板展示 OKLab 色相盘、明度图和两张校样图。移除色差矩阵和视图切换按钮，保留最近色对和最低图底对比度检查。
- 色相盘和明度图的绘图区高度为 156–182 像素，两张校样为 164–216 像素。切换调色模式时图表高度保持不变。
- 单色精修常显 RGB、HSL、OKLab 和推荐配色。横向显示与选中色的色差，标出最近色，滑动调色时同步更新。全局调色下也可直接选择推荐配色。
- 错位光谱最多显示 6 条，聚类散点保留最多 8 组。悬停或聚焦第 7、8 色的图例只高亮对应散点簇。

## v3.2.3 - 2026-12-19

- 配色库顶部改为独立圆角色块，常规高度 82 像素，随窗口高度调整至 76 或 86 像素。保留原始色值，在相邻色块之间增加留白。色带下方的评分和操作栏融入工作区背景。

## v3.2.2 - 2026-12-19

- 科研配色库顶部色带改为两行紧凑布局，默认 HEX 色带高度为 64 像素，低窗口为 60 像素。色号常显，占比和明度与序号同行，操作按钮在悬停或键盘聚焦时显示。

## v3.2.1 - 2026-12-19

- 科研配色库默认显示图表校样。切换至“色彩分析”可检查 OKLab 色盘、明度、对比度和色差矩阵，保留原稿对照和图底设置。
- 色带集中显示色号，选中、悬停或聚焦时显示占比与明度。精修栏可按需展开详细色值、色差及推荐配色。
- 色觉模拟和排序改为下拉选择。窄窗口已有收藏时默认收起列表，点击“色库”可重新展开。

## v3.2.0 - 2026-12-19

- **科研配色库**保留现有分栏和两侧留白。收藏操作移到副标题行，长论文名可悬停查看。色带仅在选中、悬停或聚焦时显示单色复制按钮，触屏保留常显。
- **单色精修**调整滑杆与各组间距，放大变体色样，色差读数改为三列。
- **色差矩阵**支持鼠标悬停和键盘聚焦时高亮对应行列，方便核对色号。

## v3.1.8 - 2026-12-19

- **安全与防 DoS 加固**：修复 Word 文档名解析在 `decodeURIComponent` 后可触发的指数级 ReDoS（改为归一化+线性正则）；为 PDF 留白生成增加 80MB 输入上限、16MB 单流与 64MB 累计 `FlateDecode` 解压上限、500 `/ObjStm` 上限及单次 `indexOf` 扫描，并保留 `/Info` 与 `/ID`；为标注矩阵与科研工作台 CSV 导出补齐公式注入防护，修复 Markdown 管道符与换行转义；移除剪贴板服务的弱正则 HTML 剥离回退。
- **Word 引用学术安全与 Win32 鲁棒性**：移除 `addField(true)` 非幂等重试并在调用前预置 `writeAttempted = true`，收窄瞬时 COM 忙判定并隔离单元素 `equals()` 异常；修复 `GetAncestor` ctypes 空指针真值回退缺陷并在激活前复核 `isWinWordWindow`；`hasMetaMismatch()` 复用 `normalizeDoi()`、归一化标题与作者/年份核验并隔离单子条目恢复异常；`runFieldSearch` 改为分块 `Promise.allSettled`；修复 `drag-cite-controller` 6 秒超时永久禁用窗口与吞掉 `uncertain-write` 警告；标签治理在停用或重命名时保留只读/未加载条目归属。
- **持久化、迁移与全链路鲁棒性**：修复 `runHarvestAndCleanExtraRemarks` 在 `syncRemarkToExtra` 为真时反删刚迁入简记的严重隐患并保留冲突 Extra；修复 `AnnotationLinkIndex.persistNow()` 未加载完成即覆写空索引及 `dispose()` 漏刷；清空 `briefNoteEntries` 时同步清理替代键匹配条目；`ItemRatingsDiskCache.mergeBackup` 保护并发写入；`backup-center` 增加 32MB 导入上限并暂存科研修订状态；`cache-hygiene` 补全 `color-palette` 与遗漏 `.tmp` 清理；修复 `daily-reconcile` 真实 ISO 周校验与跨年周目标父年份；修复 `reader-tab-deck` 已销毁激活、`pdf-preview-section` 锁状态清理、`fitOklabToSrgb` NaN 防护、`color-palette-extract` 全白图回退、`annotation-matrix-modal` 清理泄漏、`pref-service`/`preferences.ts`/`plugin-kernel` 异常隔离与 `bindOpenReaderDocs` 无限轮询。

## v3.1.7 - 2026-12-19

- 修复若干生命周期清理、并发与边界缺陷：
  - **每日文件夹**：`backfillDailyCollectionsByDateAdded` 在只读群组库或 RSS 订阅源中直接跳过，不再触发失败重试弹窗；`isDailyLibraryWritable` 拒绝非正数 `libraryID`；`parseItemAddedDate` 按本地午夜解析纯日期字符串（`YYYY-MM-DD`），避免负时区偏移一天。
  - **封面工作队列**：`createGalleryWorkQueue` 在 `scrollIdle.destroy()` 时中止等待循环并收敛挂起任务，不再继续执行排队任务。
  - **CSL 预览与批量反查**：`CslPreviewSection.unregister()` 递增 `generation` 阻止在途异步结果回写 DOM；`executeBatchLookup` 将最佳匹配按钮置于次选候选按钮之前并补充 `type="button"`。
  - **工作区与侧栏**：`WorkspaceWindowUI.bindOpenReaderDocs` 对 250ms 重试定时器去重并在 `destroy()` 清理；`bindSidebarSplitter` 在侧栏销毁后中止拖拽监听并避免写入 `0px` 宽度。
  - **配色库视觉精修与色域保真**：对齐 MetaFlow 期刊投稿分析面板设计语言，增大外边距留白（`padding: 20px max(32px, calc((100% - 1520px) / 2)) 24px`）、面板内边距与图表网格间距以降低视觉密度；`oklabToSwatch` 改用恒定色相二分色域裁剪，消除高色度色相偏移。
  - **Word 引用、工作区与持久化加固**：修复 `delayCitationUpdates` 下 `fieldIndex === -1` 校验误拒、Win32 标题大小写敏感、迁移脚本先删 Extra 后落盘风险、折叠态清空锁定 PDF 预览、分组备份覆盖全量快照、父条目打开后残留虚拟成员、`undoCloseTab` 回退不可达及 `UnifiedPrefService` 写入失败缓存回滚等逻辑缺陷。
  - **简记弹窗、跨库互链与标注矩阵**：`remark-column-popover` 改用实际挂载父节点监听点击外部自动保存并在 `finalizeAndClose` 断开 `MutationObserver`；`margin-link-picker` 为跨文献互链记录目标附件的 `libraryID` 以生成正确的 `zotero://open-pdf` 群组链接；`VisualNotesDomainModule` 在窗口卸载与模块停用时关闭已打开的标注对比矩阵弹窗以释放总线订阅。

## v3.1.6 - 2026-12-18

- 为「配色库」（`bridgeflow-palette-library`）与「文献笔记与标注中心」（`bridgeflow-hub`）Zotero 标签页配置专属彩色矢量图标，替换系统默认空白文档图标。

## v3.1.5 - 2026-12-17

- 移除 PDF 阅读器划词/批注弹窗（`.selection-popup`）中注入的「引文」按钮，避免其出现在批注编辑弹窗底部影响界面布局；保留阅读器内引文链接悬停预览卡片功能。

## v3.1.4 - 2026-12-16

- 修复 Windows 拖放时 Word 尚未切到前台就被拒绝的问题。仅在 Zotero 仍在前台时向已核验的落点窗口请求一次激活，短暂等待系统交接，写入前继续核验目标。
- 按前台切换、目标变化、重复标题、进程冲突、超时和窗口读取失败分别提示，避免将单窗口失败误报为多个 Word 进程。

## v3.1.3 - 2026-12-15

- 在 `README.md` 新增并突出「核心原创功能」章节，系统梳理五层微内核跨七域协同桥、OKLab 感知空间科研配色工作台、结构化科研证据采集与 SI 对照、PDF 图表目录与页边双链批注、逐页阅读热力与跨文献批注对比矩阵、多重窗口安全核验的 Word 拖拽插引及独立原子缓存体系，并同步正式版发布文档。

## v3.1.2 - 2026-12-15

- 修复侧栏 PDF 预览抢占右侧栏的问题：常规区块模式下点击侧栏 PDF 图标仅展开并滚动至预览区块，不再自动进入全高独占布局；全高沉浸偏好仅在主动点击打开时生效，面板挂载或排序重建时不再覆盖已退出的状态。
- 切换到任意其他侧栏区块、定位/折叠按钮、右键菜单固定、键盘导航、引文反查跳转或按 Esc 时立即退出全高独占布局，并在宿主平滑滚动期间延后区块重排以免打断跳转。

## v3.1.1 - 2026-12-15

- 在批量读取文献前阻止重复插引。只接收来源和文献列表一致的拖放，保留附件的文件拖放。核对 Word 正文编辑区、窗口句柄、进程和标题。准备期间文献失效或功能关闭会停止插入。按住 Alt 开始拖动可临时使用 Zotero 原生拖放。
- 优先用已缓存的目标域定位引文，保留逐域校验作为回退。一次窗口扫描内复用同进程的校验结果，合并成功插引后的重复刷新。
- 发现光标移入已有域时停止新建，回滚前再次核对临时域状态。写入结果不确定时请先检查文档。

## v3.1.0 - 2026-12-15

- 改善 Windows Word 拖拽插引的忙碌、域冲突及连接失败反馈。窗口标题截断和窗口列表不完整时停止自动匹配，系统接口不可用时短暂退避。

## v3.0.9 - 2026-12-15

- 恢复 Windows 拖拽插入 Word 引文与前台窗口识别，隔离多窗口拖拽状态并清理过期目标。

## v3.0.8 - 2026-12-15

- 原生标签普通右键交给 Zotero。水平分组开启时用 Alt + 右键调用增强菜单，弹窗失败时保留原事件。画廊在宿主选中项与卡片一致后调用条目菜单。
- 标准包移除 Windows DLL 加载与窗口探测，停用拖放插引。请使用插入引文按钮。多文档操作若无法确认目标就会停止。
- 引文反查改为用户主动粘贴，不再直接读取系统剪贴板。保留用户触发的复制功能。

## v3.0.7 - 2026-12-14

- 提速 PDF 图表目录：四页并发预取并在检出首图时即时渲染列表，避免等待全文扫描与页码标签就绪；纯整页扫描版 PDF 自动提前终止算子探测。
- 提升图表与表格识别准确度：修复双栏 12pt 窄栏距同行串行漏检、90° 旋转横排图表拆字漏检、章节连字符编号（如 `图 1-1`、`表 3-1`）被误合并，以及表格标题吞入首行表头的问题；支持 PDF.js 子集字体样式线索识别无标点表题，兼容补充材料重编号、跨页顶栏图注回溯上一页大图，以及文字层缺失或编码损坏时的嵌入图回退提取，同时拦截正文中跨行折行的子图引用与数量统计词。

## v3.0.6 - 2026-12-14

- 修复点击 PDF 图表目录或取色面板中的图号后，阅读器只显示图注、图像被裁到上方的问题。按缩略图识别出的图表区域定位，保留阅读缩放与返回位置。

## v3.0.5 - 2026-12-14

- 修复 3.0.4 开启页边批注后可能导致 PDF 阅读器的图表目录、取色入口同时消失的问题。隔离各入口的挂载异常，侧栏收起、重开或切换文档时重新核对按钮归属。

## v3.0.4 - 2026-12-14

- 修复 Zotero 限制按钮高度时明度色点、折线和底部数据行错位的问题。所有标记共享绘图区坐标，保留点击、键盘和拖动操作。
- 修复已打开 PDF、重启页边批注功能或重绘工具栏时可能缺失显隐按钮的问题。重复挂载保持单个按钮，关闭功能时清理入口。

## v3.0.3 - 2026-12-14

- 修正「单色精修」色号挤压文字的问题。色号与标签分开显示，切换全局调色时两个按钮的位置保持稳定，支持键盘方向键切换与焦点恢复。
- 优化 OKLab 色相盘的重叠色点标注。明度图按色号对齐明度与实际图底对比，去除背景柱和固定参考线。色差矩阵支持悬停、键盘联动和交替选色，双色方案省略重复矩阵。
- 支持在原色模式拖动圆点精调色相、色度和明度，按 Esc 取消或完成后撤销。提供最近色对和最低图底对比检查，保护锁定色及只读校样。

## v3.0.0 - 2026-12-14

- 大版本里程碑（Major）：七大独立子系统边界全面收口。将侧栏 PDF 预览、附件对照、文件定位与阅读器多版本附件切换完整整合入 PDF 阅读子系统（停用检阅与工作区时均可独立运行）；新增颜色采集主工具栏入口开关（`figureStudio.showToolbarButton`）；补齐运行时与设置页跨模块联动开关，并修复折行标签拉伸与 40px 复选框对齐。

## v2.9.1 - 2026-12-14

- 将侧栏 PDF 预览、附件对照、文件定位与阅读器多版本附件切换移入 PDF 阅读。保留原有设置和面板标识，停用工作区时仍可独立切换同条目附件版本。
- 图表与 SI 对照通过 PDF 阅读获取页面。停用 PDF 阅读时结束当前对照并返回证据矩阵，重新启用后可直接打开对照。
- 完善 PDF 阅读与跨模块联动开关：修复阅读器右键菜单页边批注与加宽留白开关互相误控、`rememberLastPdf` 未随父开关联动、PDF 预览初始展开模式与相邻对照关闭清理，以及设置页中相邻对照、跨模块联动和颜色采集主工具栏按钮开关；修正设置页折行标签拉伸与复选框对齐。

## v2.9.0 - 2026-12-14

- 配色工作台移除主区域黑框，减轻图表网格、明度辅助线和滑块轮廓。快速查找中的引文反查独立于 Word 开关。

- 七个子系统按注册信息独立响应启停。Word 侧栏及提醒归入 Word 引用，PDF 取色开关与配色工作台分离。
- 区分本地收藏与可再生成的自动取色缓存。自动缓存默认仅在内存中复用，允许选择本地保存，缓存和收藏分别维护。
- 收藏写入确认后再更新界面。导入校验色值、跳过冲突，达到容量上限不再丢弃旧收藏。分享纯色号与完整备份分开。PNG 默认不含色卡名称和论文题名，可另选含来源版本。

## v2.8.0 - 2026-12-13

- 配色工作台在当前标签页内分别保留各色卡的草稿和撤销记录，另存副本后选中新的收藏。
- 工具栏支持一键复制整组色号，导出与另存分开。精修栏可直接输入参数，支持点击光谱和散点选色及方向键切换。
- 最近色对、背景对比度显示对应色样，校样图例并入标题栏。

## v2.7.1 - 2026-12-13

- 推荐配色移入精修栏，OKLab 感知空间位于校样上方。成图预览只保留错位光谱和聚类散点图。支持原稿原位对照、模拟视觉下的最近色对及图底对比检查、交互式 OKLab 色度与明度检查。
- 修复滑块拖动中断和部分操作无法撤销的问题，统一八色校样、图例和诊断范围。
- 调整标签工作区、画廊与笔记、阅读器、引用预览与 Word 面板、日历和设置页的主题与键盘焦点样式。

## v2.6.0 - 2026-12-13

### Added
- **Independent Subsystem ⑦ Color Studio (`modules.colorStudio.enable`)**: Extract scientific figure palettes in the PDF reader sidebar using OKLab perceptual clustering or chroma-weighted saliency with anti-aliased edge noise suppression, and launch the native Zotero tab **Scientific Palette Studio & Cross-Paper Library** from the main toolbar (`color-palette/saved-palettes.json`).
- **Precision Palette Studio & 2×2 Publication Proofing Lab**: Unified seamless spectrum strip with progressive-disclosure monochrome vector SVG tools, single-swatch copy feedback, source-PDF page jump, OKLab L/C/H gradient single-color precision inspector with pairwise ΔE collision matrix and 5 scientific variants, 7 perceptual refinement algorithms respecting locked colors, pixel-exact responsive 2×2 scientific chart proofing (multi-curve decay kinetics, multi-group error bars, PCA confidence ellipses, 2D scalar field heatmap with colorbar), High-DPI PNG card copy, and multi-language code export (`Python / Matplotlib`, `Seaborn`, `R / ggplot2`, `MATLAB`, `LaTeX xcolor`, `SVG`).
- **Independent Subsystem ⑥ PDF Reader (`modules.pdfReader.enable`)**: Elevate PDF reader enhancements (lazy figure/table inspector, sibling attachment version switcher, citation hover preview, floating figure/equation pin, annotation merge & semantic color labels, margin comment cards, bidirectional annotation links, right-edge minimap, and widened-margin `*.margin.pdf` copies) into a dedicated hot-togglable subsystem, sharing `src/services/pdf-figures/` across domains without cross-domain coupling.

### Improved
- **Seven-Subsystem Normalization & 9-Tab Preferences**: Align all runtime controllers, 9 horizontal settings tabs, dependency cascades, and symmetric `zh-CN` / `en-US` Fluent bundles with their canonical owning subsystems, and add isolated JSON backup export and cache reset governance for saved color palettes under System Maintenance.

## v2.4.0 - 2026-12-13

- Add a research workspace, evidence capture, PDF comparison, library annotation search and document-scoped citation audits.
- Add individual feature switches, soft per-item gallery colors, note revisions and verified local backup bundles.
- Keep calendar browsing read-only, resolve legacy folders and require confirmation for batch citation insertion.
- Bound concurrent background work and invalidate annotation caches on item changes.

## v2.0.0 - 2026-12-10

### Fixed & Improved
- **Preferences Fluent & Responsive Layout**: Add `.label` attributes to XUL `<button native="true">` FTL keys (`zbf-btn-export-workspace`, `zbf-btn-enable-mod`) in both `zh-CN` and `en-US`, allow `.zbf-tabs` to wrap cleanly on narrow Settings panes, collapse `.zbf-field-grid-2` / `.zbf-field-grid-3` below `560px`, wrap Daily Folder backfill buttons inside `.zbf-actions`, and catch async handler rejections in `bindActionBtn`.
- **Workspace, Spotlight & Attachment Switcher**: Bind Spotlight keyboard navigation/Escape on `panelEl` and outside-click dismissal across open reader documents, resolve parent item remarks in Spotlight search and `@` annotation search, clean up vertical sidebar splitter drag on `window` `blur`, preserve hidden checked tabs when filtering the vertical sidebar, isolate horizontal group heading click timers per group and guard inline rename against detached `blur` commits, force-refresh sibling attachments after switching, close attachment menu on tab close, guard `unmountAll()` against dead reader documents, retry binding newly opened reader iframes, and skip closed windows during maintenance sleep.
- **Visual Notes & Daily Folder**: Scope Notes Hub `Escape` close to the Hub shell while preserving inline editor `Escape` cancel, abort in-flight citation preview lookups on mouseout/outside dismiss, guard `FigurePinManager.toggleCrossTab` when `originDoc.defaultView` is `null`, pin `libraryID` across async `backfillDailyCollectionsByDateAdded`, and clamp `date-context-menu` against actual rendered bounds.

## v1.9.10 - 2026-12-10

### Fixed
- **Settings Maintenance Layout**: Stack `.zbf-maint-row` vertically and enable `flex-wrap: wrap` on `.zbf-maint-btns` in `settings.css`, preventing multi-button rows (such as Brief Notes with 5 actions) from crushing the title/description column into 1-character vertical lines or clipping buttons off-screen.

## v1.9.9 - 2026-12-09

### Fixed
- **Daily Folder Fixed Hierarchy & Lossless Reconciliation**: Lock the Daily Folder hierarchy to the single canonical 4-level ISO tree (`Daily Folder / YYYY / YYYY-MM / YYYY-MM-DD`), remove the `hierarchyMode` and `dateFormat` split options from Preferences, and add `reconcileDailyFolderTree()` to automatically and losslessly migrate misplaced `year-day` / `year-week-day` folders and duplicate same-parent siblings into the canonical `YYYY / YYYY-MM / YYYY-MM-DD` path before calendar scanning or jumping, fixing clicks on dates like `1` jumping to an empty duplicate folder.

## v1.9.8 - 2026-12-09

### Improved
- **Daily Folder Calendar Popup UI**: Shorten bottom bridge action labels to prevent ellipsis truncation (`今日工作区` / `今日批注矩阵`) with full tooltips, count only non-empty days in the monthly summary (`本月归档 X 天`), style empty daily folders with a subtle dashed border (`data-empty="true"`), remove redundant dots under count badges, increase cell height to `34px`, replace solid triangle arrows with crisp SVG chevrons, enhance popup border/shadow elevation, and read selected item count from the window-scoped `ZoteroPane`.

## v1.9.7 - 2026-12-09

### Fixed
- **Daily Folder**: Deduplicate concurrent `ensureCollection` calls with an in-flight lock, guard against read-only/feed/cross-library filing, prefer window-scoped `ZoteroPane` over `getActiveZoteroPane()`, process `autoFileNewItems` buckets sequentially with error logging, add `rescanSeq` staleness protection and popup repositioning in `calendar-popup.ts`, isolate keyboard shortcuts from input fields, and fix bridge-button text ellipsis overflow.
- **Citation Lookup & Batch Lookup**: Clear stale `data-l10n-id`/`data-l10n-args` before rendering batch progress/results, add in-flight lock and status feedback to batch Word insertion, catch batch lookup errors in `CitationLookupSectionController` and invoke all active cleanups on `unregister()`, stop `Zotero.Search` 0-hit prefilters from falling back to full-library `Zotero.Items.getAll()`, and target the visible item-pane lookup input in `openCitationLookupInWindow`.
- **Reader Citation Preview, Minimap & Figures**: Clean up active resize listeners on `CitationPreviewCard.hide()` and window `blur`, tolerate malformed percent-encoding in DOI URLs, dismiss citation preview on `Escape`/outside clicks from `chromeDoc` with iframe-relative fallback positioning, unwrap Xray `PDFViewerApplication.pagesCount` in `ReaderMinimapController`, guard `FigurePinManager.toggleCrossTab` when the origin reader window is closed, and prevent double-click sidebar close races in `FigureInspectorController`.
- **Gallery & Word Reminders UI**: Allow `.zbf-gal-sel-bar` to wrap cleanly inside narrow panes, guard Gallery "Open as Group" with an in-flight lock and `Promise.allSettled`, and add `flex: 1 1 0` on `.zbf-wc-rem-src` so reminder action buttons stay aligned on the right.

## v1.9.6 - 2026-12-09

### Fixed
- **Citation Lookup UI & Search**: Replace value-bearing `zbf-lookup-clear` with attribute-only `zbf-lookup-clear-icon` on the `✕` clear button to eliminate vertical text overflow, and replace the invalid Zotero 10 `date` `contains` search condition with `quicksearch-titleCreatorYear`.

## v1.9.5 - 2026-12-09

### Removed
- Remove the blue `⊞ 文献对比矩阵` quick button from the Notes & Annotations Hub header.

## v1.9.4 - 2026-12-09

### Removed
- Revert the inline CSL style switcher bar from the Citation Preview item pane section.

## v1.9.3 - 2026-12-08

### Improved
- Add batch citation lookup, external DOI/arXiv quick actions on lookup misses, Gallery multi-select floating action bar, and Reader citation hover/selection preview card.

## v1.9.2 - 2026-12-07

### Improved
- Redesign the Daily Folder toolbar icon and calendar popup UI to match BridgeFlow's editorial duotone design language: `20x20` indigo/teal/amber (`#635BD9` / `#169A99` / `#FABB56`) filled calendar icon matching the Gallery and Notes Hub icons, `318px` popup with entrance animation, harmonized indigo-to-teal 4-level activity heatmap, and gradient primary action button.

## v1.9.1 - 2026-12-07

### Fixed
- Fix `DailyFolderDomainModule` lifecycle method names (`onMainWindowLoad` / `onMainWindowUnload`) and add `modules.dailyFolder.enable` to `PluginKernel` watched keys so the Daily Folder calendar toolbar icon, `Alt+D` shortcut, and `#zotero-itemmenu` action mount and hot-toggle properly in Zotero 10–12.

## v1.9.0 - 2026-12-07

### Added
- Integrate `daily-folder-for-zotero` as a fifth independent subsystem (`src/domains/daily-folder/`): toolbar calendar icon (`Alt+D` shortcut), `#zotero-itemmenu` right-click "File to Today's Daily Folder" action, optional auto-filing of newly added regular items via `UnifiedNotifierHub`, Spotlight commands (`> Open Daily Folder Calendar`, `> Go to Today's Folder`, `> File Selected Items to Today's Folder`, `> Backfill Last 30 Days`, `> Copy Today's Reading Digest`), adaptive light/dark month & year calendar popup with 4-level activity heatmap, monthly summary stats, and date-cell context menu linking to Workspace tab-group reading (`WorkspacePort`), Annotation Matrix (`VisualNotesPort`), and Markdown daily digest export, 3 selectable hierarchy modes (`year-month-day`, `year-week-day`, `year-day`), 7/30/90-day `dateAdded` backfill tools, custom root collection name & date format tokens, and bilingual Fluent (`zh-CN` / `en-US`) preferences tab.

## v1.8.5 - 2026-12-07

### Improved
- Fix horizontal overflow in the Collection Notes & Annotations Hub and polish card typography: enforce `min-width: 0` and `overflow: hidden` on the Zotero tab container and Hub shell, allow card headers to wrap cleanly without clipping action buttons, apply `word-break` and `overflow-wrap: anywhere` to titles, quotes, comments, and brief notes, refine masonry column breakpoints (`1180px` / `1720px`) with thin scrollbars, and style the matrix trigger, checkboxes, and action pills.

## v1.8.4 - 2026-12-07

### Improved
- Enhance scientific paper figure & table matching accuracy and throughput: isolate single-column figures across the two-column gutter, bridge wider multi-panel subplot gaps with axis labels while guarding vertically unaligned stacked figures, support side-caption and below-caption figure layouts with multi-line `bottomY` tracking, prevent booktabs table data rows from being misclassified as prose barriers, raise dense vector page operator limits to 1.2M ops / 5,000 graphics with adjacent micro-box coalescing, and add `Appendix` / `Supplemental` caption variant prefixes (`Fig. A1`, `Supplemental Table S3`).

### Removed
- Remove the PDF reader dark-mode figure inversion protection toggle (`ReaderFigureDarkProtectController`) and its preference/command entries.

## v1.8.3 - 2026-12-07

### Improved
- Recognize captions that were previously missed: space-delimited styles (Figure 1 Title, 图 2 标题) when the label uses bold or a distinct font, Chinese captions with no punctuation, and `Supplementary` / `Supporting` / `Extended Data` figures. Reject Chinese inline mentions such as `图3显示了…`. Skip pages that contain no caption keywords before line grouping.

## v1.8.2 - 2026-12-07

### Improved
- Enhance PDF figure & table recognition accuracy and rendering speed: preserve intra-word kerning splits (`"Fig" + "ure 1."`), support Elsevier/IEEE/APA two-line standalone headers (`Table 1` / `TABLE II` followed by a title line), scan PDF pages in parallel 4-page batches with a shared `WeakMap` page-text cache to avoid duplicate `getTextContent()` worker calls, skip invisible PDF clipping paths (`OPS.endPath`), rescue embedded Form XObject bounding boxes and fine-stroke vector clusters, and auto-trim rendered canvas whitespace at pixel level while rejecting blank ghost crops.

## v1.8.1 - 2026-12-07

### Improved
- Upgrade PDF figure & table detection and image cropping accuracy: reject inline body-text mentions (such as `Fig. 1(a–c) shows...`, `Table 1 summarizes...`, and mid-paragraph wrapped references), select the highest-confidence caption candidate across the document instead of first-seen deduplication, support all PDF.js image/mask XObject operators and dense vector pages up to 450k ops, merge multi-panel subplots across axis-label gaps while respecting prose/caption barriers, enclose outer `(a)` panel letters and axis titles, and crop below-caption tables.

## v1.8.0 - 2026-12-07

### Improved
- Redesign the reader sidebar figure catalog for compact, high-density scanning: condense the top search/filter header into two slim rows, expand cropped figure thumbnails to full card width at natural aspect ratio without fixed-height vertical dead space, prevent caption ascenders from slicing into the bottom of cropped images, place figure label and concise page badge on a single horizontal row, and display a single-line lead caption summary with the full caption on hover tooltip.

## v1.7.9 - 2026-12-07

### Added
- Show the PDF figure catalog in the native reader sidebar. Render visible figure thumbnails from nearby PDF graphics, and show a labeled page preview when a crop cannot be determined.

## v1.7.8 - 2026-12-07

### Improved
- Make the PDF figure index easier to scan and search with result counts, keyboard navigation, page labels, and an expanded caption for the active result. Restore the original PDF scroll position when returning from a figure or table.

## v1.7.7 - 2026-12-07

### Fixed
- Use a window-backed AbortController for the PDF figure index and citation hover preview in Zotero plugin scopes. Cancel figure scans when the panel closes and target the current toolbar button after a rerender.

## v1.7.6 - 2026-12-07

### Fixed
- **Bootstrap-Scope `Components.utils` Fallback (`getCu`)**: Added `getCu()` in `host-queries.ts` (`g.Cu ?? g.Components?.utils`) so `ensureXrayDocument`, `cloneIntoWindow`, and `awaitCrossCompartment` work reliably even in AddonManager bootstrap scopes where `Cu` is not exposed on `globalThis`.

## v1.7.5 - 2026-12-07

### Fixed
- **ACS/IEEE 18pt 2-Column Gutter Split**: Lowered the column-gutter split threshold in `groupPageLines` (`figure-index-extract.ts`) from `45` to `14` so narrow 2-column gutters (`16..24 pt`) cleanly separate left-column body text from right-column captions.
- **Cross-Compartment `Promise` Unwaiving (`awaitCrossCompartment`)**: Added `awaitCrossCompartment` in `host-queries.ts` (`Cu.unwaiveXrays` / `Cu.exportFunction`) for awaiting content-compartment `pdfDoc.getPage`, `getTextContent`, and `getDestination` promises safely in Gecko 140.

## v1.7.4 - 2026-12-07

### Fixed
- **Xray / `wrappedJSObject` Compartment Safety for Figure Inspector & Citation Preview**:
  - Added `ensureXrayDocument` (`Cu.unwaiveXrays`), `unwrapXray`, and `cloneIntoWindow` (`Cu.cloneInto`) in `host-queries.ts` so `click` listeners and `FigureInspectorPanel` mount on Xray-wrapped `chromeDoc` rather than Xray-waived `event.doc` (`wrappedJSObject`).
  - Unwrapped `primaryWin.wrappedJSObject.PDFViewerApplication.pdfDocument` (and `getPage` / `getTextContent`) across `ReaderFigureInspectorController`, `figure-index-extract.ts`, `ReaderCitationPreviewController`, and `citation-preview-extract.ts`.
  - Mounted `FigureInspectorPanel` directly in `chromeDoc` (`top: 44px; left: 8px;`) with immediate loading feedback, 4s `pdfDocument` readiness polling, click-outside dismissal, and visible error reporting.
- **2-Column PDF Caption Extraction**: Updated `groupPageLines` in `figure-index-extract.ts` to split horizontally separated columns (`gap > 22`) and expanded `CAPTION_RE` for `Scheme`, `Chart`, and Nature/APS delimiters (`|`, `.`, `:`).

## v1.7.3 - 2026-12-07

### Fixed
- **Gecko 140 Cross-Compartment `MutationObserver` & Sidebar Tablist Relocation**: Replaced unprivileged `chromeDoc.defaultView.MutationObserver` with privileged `resolveReaderOwnerWindow(reader)?.MutationObserver || globalThis.MutationObserver` (wrapped in `try/catch`) across `ReaderFigureInspectorController`, `ReaderFigureDarkProtectController`, and `ReaderCitationPreviewController`, preventing XrayWrapper `Permission denied` errors during Zotero 10 reader attachment. Also wired `event.doc`, `role="tab"`, `#sidebarToggle` re-check, and relocation into `.start[role="tablist"]` when the sidebar mounts after `renderToolbar`.

## v1.7.2 - 2026-12-07

### Fixed
- **Citation Preview Late-Iframe Re-Attachment**: Added `renderToolbar` listener and bounded retry in `ReaderCitationPreviewController` so newly opened PDF tabs always bind hover citation preview and the `.selection-popup` `Cite` button even when `primaryDoc` initializes after `chromeDoc`.
- **Out-of-Order PDF.js Caption Grouping**: Updated `groupPageLines` in `figure-index-extract.ts` to merge same-Y text items across interleaved `getTextContent()` outputs and sort lines top-to-bottom.

## v1.7.1 - 2026-12-07

### Fixed
- **Reader Toolbar & Sidebar Icon Mounting Timing**: Fixed a Zotero 10 initialization race where `renderToolbar` and `scanPendingReaders` ran before `_internalReader._primaryView._iframeWindow` (`primaryDoc`) was ready, causing `ReaderFigureInspectorController` and `ReaderFigureDarkProtectController` to skip mounting their icons. Both controllers now mount directly on `chromeDoc` immediately and bind `primaryDoc` lazily.

## v1.7.0 - 2026-12-07

### Added & Improved
- **PDF Reader Dark-Mode Figure Protection**: Automatically detects dark/inverted reader themes (`data-color-scheme="dark"`, `.dark`, or `invert(...)` filters) and un-inverts embedded PDF figures, SVG image layers, and pinned figure cards, with a one-click `🌓` toolbar toggle and zero overhead when disabled.
- **PDF Figures & Tables Quick Inspector**: Added a lazy, on-demand `Figs` / `图表` toolbar button in the PDF reader that extracts `Figure` / `Table` captions cooperatively with a bounded 32-attachment LRU cache, filter/search controls, and a `← Back` button to return to the user's reading scroll position.
- **Collection-Based Tab Grouping in Workspace Hub**: Added a one-click `Group by Collection` / `按集合分组` action directly in the Workspace & Session Snapshots Hub.

### Verification
`npm test` passed with `tsc --noEmit`, 21 architecture guards, 264 Node unit tests, and 6/6 Zotero 10.0.10 host contract checks.

## v1.6.4 - 2026-12-07

### Added & Improved
- **Quick Copy PDF (`copyPdfAttachment`)**: Added one-click copying of the original PDF file (`application/x-moz-file`) to the OS clipboard from reader tab context menus (`Copy PDF File` / `复制 PDF 文件`) and Spotlight (`> Copy active or selected PDF file`), complete with a multi-attachment chooser dialog when an item has multiple PDFs (e.g., Main Paper vs. Supplementary Information).
- **PDF Reader Citation Preview & Local Reference Linker**: Added an interactive, resizable (`260..560px` × `120..420px`) floating citation preview card in the PDF reader triggered by hovering internal reference/DOI/arXiv links (filtering out figure/table/section links) or clicking the `Cite` / `引文` button in `.selection-popup`. Automatically extracts target reference entries from PDF.js destinations, queries `InspectorPort.lookupCitation` to detect local Zotero library matches, and provides one-click `Open PDF`, `Show in Library`, and `Copy Citation` actions.

### Verification
`npm test` passed with `tsc --noEmit`, 21 architecture guards, 261 Node unit tests, and 6/6 Zotero 10.0.10 host contract checks.

## v1.6.2 - 2026-12-06

### Added & Improved
- **Portable Multi-Anchor Brief-Note Ledger (`brief-notes.json`)**: Brief notes now carry canonical cross-device anchors (`u:<itemKey>` / `g<groupID>:<itemKey>`, normalized `DOI`, `Title+Year`, and `updatedAt` timestamps), preventing SQLite `itemID` cross-contamination across machines, supporting Last-Write-Wins merges, and automatically inheriting predecessor notes across Zotero `dc:replaces` duplicate merges.
- **Lossless Multiline Fidelity & `Extra` Codec**: Expanded brief-note capacity to 1,000 characters with preserved `\n` line breaks across Info Pane, Notes Hub, and Quick Popover; added a single-line lossless `⏎` codec for Zotero `Extra` that preserves LaTeX (`\nabla`, `\nu`), Windows paths, and neighboring `Extra` lines.
- **Academic Semantic Micro-Tags & Inline Column Quick-Popover**: Added plain-text semantic `[标签]` micro-pills (`[创新]`/`[方法]`/`[数据]`/`[局限]`/`[对比]`/`[待办]` + custom tags), upgraded the main item-tree `简记` column with rich cell rendering, multi-line `+N` badge, and an inline Quick-Edit Popover (`✎` / double-click) with 6 one-click tag chips, 30-entry session undo, and storage mode indicator.
- **Real-Time Typing Sync & Focus Safety**: Added IME-safe 80 ms live `input` sync and targeted row-level `refreshItemTreeRows` redraw, deferring SQLite `saveTx()` until blur/switch/shutdown (avoiding `info-box._forceRenderAll()` focus theft) with full `Escape` rollback, 60 s `.bak.json` rotation throttling, and standalone `VisualNotes` access even when `Workspace` is disabled.
- **Storage Maintenance Migration Tools**: Added Brief-Notes JSON Import plus one-click "Extract & Clean Extra" (switch to 100% zero-pollution local cache) and "Sync All to Extra" actions in Settings.
- **Streamlined Notes & Annotations Hub Layout**: Removed redundant bottom synthesis/note-export buttons and promoted the primary "⊞ Matrix View" entry directly into the top scope header bar, maximizing vertical reading viewport space.

## v1.6.0 - 2026-12-06

### Added
- **Margin `[[` Wiki-Link Picker 2.0**: Cursor-aware query extraction, live multi-token fuzzy filtering, keyboard navigation (`↑`/`↓`/`Tab` relation cycle/`Enter`/`Esc`), and mid-comment safe replacement.
- **Unified Quote + In-Text Citation Copy (`❝`)**: Copies formatted quote/comment with auto-merged CSL in-text citation and page label (normal rich/plain text or `Shift+Click` Markdown blockquote) across margin cards, Notes Hub, and Annotation Matrix.
- **Minimap Viewport Indicator & Click-to-Scrub**: Live scroll-synced viewport thumb, click-anywhere page jump, color-semantic rank (`i/N`), and right-click same-color annotation cycling.
- **Hub & Matrix × Word Synergy**: Matrix cell hover jump-to-PDF (`↗`) & quote-with-citation (`❝`), live Word `[N]` badges & cited/uncited row filtering, Hub `Word Cited` & `Active Group` scopes, inline annotation comment editing, relation-type filtering (`Supports`/`Contradicts`/`Explains`), and one-click Cite in Word.
- **Word Panel Uncited Group Insert & Group Matrix**: Dedicated "Insert Uncited Only" action and one-click group Annotation Matrix button in the Word Cite inspector card.
- **Spotlight 2.0**: `@` cross-tab annotation/brief-note search with direct PDF page jump, `#` tag/status/color filtering, MRU default ordering for rapid two-paper switching, `Ctrl+Enter` (Word insert) & `Alt+Enter` (CSL copy) secondary actions, and `<mark>` match highlighting.
- **PDF Side Preview Lock & Open-Tab Picker**: Lock current preview PDF across main tab switches (`🔒`) and compare against any open reader tab from a compact selector.
- **Figure Pin Zoom & Cross-Tab Floating Mode**: `−`/`+` and `Ctrl+Wheel` zoom controls plus one-click cross-tab floating mount (`⇪`) to keep figures/tables visible while reading other papers.
- **CSL Preview Inline Style Switcher**: Compact style dropdown (Follow QuickCopy, recent 5 styles, installed styles) and `A−`/`A+` font stepper directly inside the CSL Preview pane.
- **Reverse Lookup 2.0**: Multi-line batch reference lookup (with one-click Select Matched & Batch Insert to Word) and external DOI/arXiv launch/copy fallback when a reference is not yet in the library.
- **Gallery/Kanban × Word & Multi-Select Bar**: `Word Cited` Kanban grouping, card `W[N]` citation badges, and floating multi-select batch bar (Open as Group, Comparison Matrix, Insert to Word).

### Changed
- Completed full `zh-CN` ↔ `en-US` runtime localization across Workspace Hub, Tab Context Menu, Vertical Sidebar, Annotation Matrix, and PDF Compare controls, and expanded Architecture Guard #20 to prevent future regressions.
- Added workspace reading insights summary strip in Workspace Hub.

### Verification
`npm test` passed with 245 Node tests, 21 architecture guards (all files ≤ 360 lines, zero new `as any`), and 6/6 Zotero 10.0.10 host contract checks.

## v1.5.1 - 2026-12-05

- Paginate citation lookup results and restore the focused candidate when returning to the list.
- Attach main windows once after a domain completes startup and clean up partially started domains.
- Keep registered reading statuses available across collections and invalidate status cache entries by item ID.

## v1.5.0 - 2026-12-04

### Added
- Add DOI reverse lookup to Word citation insertion with a completion receipt.
- Adopt custom reading-status tags per library and track native color ownership.

### Changed
- Bound and cancel batched reverse-lookup work for large libraries.
- Route PDF, notes, and annotation-matrix item opening through shared workspace behavior.
- Show stable, accessible Spotlight results and handle rapid Enter input.

### Fixed
- Preserve user-owned Zotero tag colors when disabling native status colors.
- Wait for rating, reminder, and citation-history storage results and report failures.
- Keep gallery callbacks and Word-dependent preferences within their active lifecycle and platform.

### Compatibility
Backward compatible; existing citation history and reading-status tags remain readable.

### Verification
`npm test` passed with 219 Node tests, 21 architecture guards, and 6 Zotero 10.0.8 host contract checks. A Zotero 10.0.8 and Word 16.0 round-trip verified a saved and reopened native CSL citation field.
