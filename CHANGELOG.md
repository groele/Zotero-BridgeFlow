## 6.1.6

- 共享网络注册信息不兼容时使用独立的限流队列，保留并发上限，不覆盖其他插件的状态。
- 及时释放被服务端限流的排队请求，区分公共请求和带凭据的请求。
- 插件退出后忽略迟到的限流通知，避免错误移除其他客户端。

## 6.1.5

- 切换到阅读器或其他标签页时，停止画廊中尚未完成的条目选择，避免后台改动文库选中项。
- 在异步构建菜单后重新检查标签页、卡片和文库选择。无法确认目标时取消菜单操作。
- 增加标签切换、卡片失效及菜单等待期间选择变化的回归测试。

## 6.1.4

- 修复 Zotero 条目树重绘时，画廊高亮已更新、文库仍选中原条目的问题。打开画廊和点选后均以文库实际选中项为准。
- 快速连续点选只保留最新待处理选择。关闭画廊或切换文库时取消等待，选中失败时阻止打开错误条目的菜单。
- 新增隔离文库测试，覆盖首次打开、重绘期间点选、连续点击和关闭取消。

## 6.1.3

- 阅读计时与切换标签时直接核对当前附件，避免重复读取全部条目。修复文库停留时间误计入新打开论文的问题。
- 阅读器休眠、替换或关闭时释放旧文档监听。附件改名或变更父条目后刷新对照选项。
- 长 PDF 关闭时只回收已参与渲染的页面。收起预览时取消排队的加载。
- Word 引用只在文档首选项对话框内辅助聚焦，获得焦点或退出时停止轮询。

## 6.1.2 · 正式版

- 修复新配置首次预览时未等待引文样式初始化的问题。
- 提供归档队列完成通知，保存分类时保留修改时间，并在写入事务内复核编辑状态与权限。
- 创建归档目录时跳过逐级自动选中，避免大库批量导入时反复切换视图。
- 后台归档遇到编辑冲突时在事务外限次重试，不再用模态确认框阻塞自动处理。

## 6.1.1 · 2026-12-29

- 归档前重新验证组库来源与目标分类，取消后释放挂起的封面读取位。
- 共享调度器隔离失效回调并优先清理过期的限流记录。
- Word 刷新在进入会话前核对目标文稿，避免错误会话触发文档属性写入。下载收尾遇到窗口销毁时仍正常结算。

## 6.1.0 · 正式版

- 图文网络请求共享 Flow 网络额度。后台任务与封面队列增加容量保护，防止长时间高优先级提交阻塞早期任务。

## 6.0.5 · 正式版

- 关窗后取消批量打开，画廊封面按调用者退出。同一条目的归档等待前一次保存或回滚。
- 更正开发锁文件中 lie 的版本，使其与 jszip 依赖范围和既有完整性校验值一致。

## 6.0.4 - 2026-12-28

- 画廊与看板连续缩小搜索范围时，跳过上次已经排除且未变更的条目。标题、作者、期刊等字段已经命中时，省去该条目的简记读取。
- 更改集合、编辑简记、切换检索词或回删后重新检查候选。条目在本地修改而同步版本未变时，按修改时间更新卡片。

## 6.0.3 - 2026-12-27

本次整合 6.0.1 的开发改动和 6.0.2 的图文指南。使用 6.0.0 的用户可以直接升级，原有设置和数据目录沿用。

- 设置页按变更项更新，保留其他输入框中的草稿。快速连续切换下拉菜单时保存最后一次选择，关闭页面时解除监听。
- PDF 对照只打开指定附件，快速切换或关闭后丢弃过期结果。相邻标签换成另一篇论文时，已锁定的预览保留原文档，不会把新标签标为对照目标。切换附件时按文件恢复页码，首次打开的附件从首页开始。滚动和缩放只检查正在绘制或已绘制的页面，避免逐页遍历长文档。
- Word 稿件检查跳过无关的文库通知，保留对引用条目及其父条目变更的响应。切稿后停止过期的归档读取，无法确定原文件状态时停止写入。
- 清空简记前等待正文和修订历史写入。失败时保留内存内容并尝试恢复已写入的数据，避免覆盖清空期间的新编辑。恢复前逐一核对主文件与备份，保留其他写入者的更改。
- 修订中英文指南和中文速查，补充附件切换示例。构建时核对三个下载入口、正式包校验值和设置页双语版本标识。

## 文档修订 6.0.2 - 2026-12-27

本次仅更新文档和配图。插件与自动更新仍为 6.0.0。

- 重写中英文使用指南，增加中文速查。按阅读、证据整理、稿件核对和图表使用场景说明操作入口，新增六张中英文示例截图。
- 补充本地数据、联网条件、简记同步和各类备份的范围说明。

## 6.0.0 - 2026-12-27

本次发布整合 5.0.0 之后的开发版本。PDF 页边批注支持左侧、右侧和双侧。可从高亮采集项目证据，在快速查找中检索，并按需跳转到补充材料。Word 引用版本对照默认关闭，可在设置中开启。

- 当 Word 正反索引矛盾或读取时稿件已关闭，保留最近一次可靠状态。延迟插入仍按实际字段处理。
- 修复复制历史清空失败后重试可能覆盖新记录或恢复已清空记录的问题。只合并未保存的复制记录。
- 允许独立配置补充材料搜索，停用或切换相关选项时终止旧查询。修复偏好读取失败后默认值长期生效的问题。

- 清空工作区布局或阅读进度时等待实际写回。设置页导出 JSON 后回读核对，写入失败或内容截断时提示失败。
- 将八个模块、跨模块连接和窗口挂载统一交由内核管理，合并突发同步，支持启动失败回滚和重复卸载。旧订阅不能撤销新注册，冻结的宿主方法不会打断其他补丁恢复。
- 为每个侧栏容器独立安排位置更新，清理旧窗口的滚动重试和观察器。宿主拒绝一次排序后仍可恢复。
- Word 轮询先完成会话读取再核对当前文档集合。无效引文索引、超时和旧任务不能作为空稿清理的依据，保留新插引即时刷新。
- 工作区缓存与引文存档共享路径级读写队列。核实读入的原件、恢复副本及写回内容，插件退出时等待在途保存。沿用历史数据格式和偏好键。

## 5.4.0 - 2026-12-27（开发版）

- 引用版本对照新增可选的项目核对。在较早的主文记录中已引用、较新记录中消失的「应入主文」文献可置顶筛选。条目标识冲突单列待核对，项目标记保存成功后生效。
- 只读核对加强同名异路径检查、无效字段识别与大稿件中断处理，避免超时、切稿或字段截断后继续保存。只有宿主提供可靠路径时才进行路径比对。
- 归档写入前复查取消信号、原文件与恢复副本，写完回读。项目提醒关闭后保留原有版本和标记。减少万条版本对照时重复解析 DOI 和创建临时集合。

## 5.3.0 - 2026-12-26（开发版）

- 在「Word 引用」设置中增加独立的「引用版本对照」开关，默认关闭。手动保存同一稿件的引用记录后可以比较任意两版，关闭开关保留本地记录。
- 区分文献新增、移除、次数变化与待核对的条目标识。仅调整样式或序号不计入变更，断链、延迟更新和会话不一致时停止相应操作。

- 大稿件分批检查著录信息，提醒列表一次绘制 12 条。复用未变的会话记录，切换稿件或关闭功能时终止旧任务。只读核对时加强文档身份、字段完整性和超时保护。

## 5.2.1 - 2026-12-26（开发版）

- 从补充材料返回时优先恢复正文原标签和页内阅读位置，按实际打开的目标标签记录返回点。原文件已发生变化时停止自动定位。
- 修复存证过程中切换项目、进入只读状态以及失败重试的边界问题。

## 5.2.0 - 2026-12-26（开发版）

- 单条高亮和下划线可存到项目中，原文与个人解读分开保存。支持撤销本次采集、对照更新原文和返回原页。
- 首次迁移保留旧版研究数据副本，同项目同批注恢复冲突时保留本机记录。矩阵导出默认省略个人解读与旧版混合摘录。
- 快速查找增加项目证据检索，保留原文的单位和摘录出处。
- 正文与 SI 图号跳转可按需检查同一条目下尚未打开的本地 PDF。三项新功能均有独立设置。

## 5.1.0 - 2026-12-26（开发版）

- PDF 页边批注可选仅左侧、仅右侧或左右两侧。原右侧设置自动保留，加宽副本继续遵守手写区避让。

## 5.0.0 - 2026-12-26

- PDF 文件面板新增打开 PDF、复制文件名和复制路径，更多操作可在设置中关闭。
- 修复附件列表加载期间错过预览选择的问题，合并并发附件读取。保留现有设置、数据格式及扩展 ID。

## 4.10.0 - 2026-12-26

- 侧栏 PDF 文件面板合并附件选择与文件名显示，支持打开文件夹及直接复制当前附件文件。

## 4.9.2 - 2026-12-26

- 合并原生引文预览与右侧旁注改进，避免在切换条目时重复写入按钮状态、提示和无障碍标签。
- 保留按钮交互状态与多窗口独立刷新。

## 4.9.1 - 2026-12-26

- 减少切换条目时 Word 引用面板的重复文字写入，合并同期侧栏排序检查。

## 4.9.0 - 2026-12-26

- 在原生 PDF 引文弹窗内按条目匹配本库，保留原始链接及独立链接预览。
- 旁注设置新增可选的 PDF 靠左、右侧集中显示模式，默认保持原布局。

## 4.8.4 - 2026-12-26

- 备份按本地时间和类型命名，清单与数据同层保存。兼容旧目录，继续校验配置归属和文件完整性。

## 4.8.3 - 2026-12-26

- 备份列表按实际创建时间排列同秒快照，拒绝目录与时间不一致的记录。增加备份目录隔离与换机提示。

## 4.8.1 - 2026-12-26

- 统一备份位置、自动备份和恢复操作。校验通过后方可恢复，保留已有工作目录。

## 4.8.0

- 新增独立的本机备份目录、定时检查、按变化创建快照与手动备份。自动快照按保留份数整理，手动及恢复前副本单独保留。
- 可在存储维护中校验并安排恢复，启动时先备份当前数据，按文件验证并在异常时回滚。图像文件继续使用素材库的独立备份。

## 4.7.5

- Pair module switches with descriptions and direct settings links. Group related preferences into expandable sections and explain unavailable connections.
- Preserve existing preference keys and defaults. Keep keyboard navigation and module recovery available.

## 4.7.4

- Mount the gallery in the active library tab and align author, year and journal details below the title.
- Reuse virtual spacers during scrolling and retain focused cards across gaps.
- Navigate citation charts with arrow keys and Home/End. Undo filters with Escape or clear both at once.

## 4.7.3

- Keep the current graphical abstract visible until its replacement loads.
- Recognize coordinated panel labels with Chinese punctuation and conjunctions in PDF captions.
- Separate ambiguous journal abbreviations from full titles in Word citation statistics.

## 4.7.2

- Ignore delayed load and error events from replaced gallery covers so the current image retains its fallback and retry.
- Exclude punctuated Table of Contents headings from graphical abstract detection.

## 4.7.1

- Keep the trailing caption of a framed figure out of the next thumbnail on the same page.
- Recognize numbered figure captions beginning with coordinated panel labels such as “(a) and (c)”. Keep references in running text out of the index and omit panel markers from sidebar summaries.

## 4.7.0

- Add local snapshot and opt-in online graphical abstracts with DOI verification, offline thumbnail caching, manual refresh and cancellable gallery backfill.

## 4.6.2

- Show all four cover preferences at once, preview the fallback order and restore a manual cover directly on the card.
- Prioritize TOC previews, stop scanning on a usable match, and reuse the selected preview immediately.

## 4.6.1

- Add a dedicated TOC graphic option that falls back directly to the PDF first page.

## 4.6.0

- Choose a PDF figure or table for gallery and board covers. Restore automatic TOC-first, first-figure or first-page covers (#2).

## 4.5.8

- Illustrate how the integrated modules work together, add a reproducible evidence search example, and clarify CSV and Markdown export paths.

## 4.5.7

- Rewrite the Chinese README with illustrated manuscript checks, citation filtering, subfigure cropping and palette workflows. Document the eight modules, their origins and cross-module behavior.

## 4.5.6

- Process complete citation batches, respect reader budgets, and distinguish unresolved Word sessions.
- Reuse manuscript checks, yield during annotation search, and support larger verified workspace backups.

## 4.5.5

- Open subfigure cropping with a ready-to-adjust selection, draggable corners and edges, and a separate reset and save bar. Preserve the source image.

## 4.5.4

- Respect the strict finalization preference for DOI-bearing papers without volume and page data, even when cited in Word. Identify manuscript reminders separately from the current selection.

## 4.5.3

- Distinguish the selected reference from the blue and green Word actions with a soft lavender card in light and dark themes.

- Refresh citation statistics directly from the matching Word manuscript without rewriting fields. Retain the selected measure, valid filters, expanded rows and scroll position. Keep the last results if reading fails.

## 4.5.2

- Open the Word citation overview in a native Zotero tab per manuscript. Keep filters when revisiting the tab or locating a reference in the library.
- Group manuscript totals, journal shares and publication years above a compact, scrollable reference list, with matching filter colors in light and dark themes.

## 4.5.1

- Give the citation overview a full-width row immediately below Insert and Refresh. Keep it available when the document switcher is hidden.

## 4.5.0

- Explore cited journals and publication years in the active Word document. Cross-filter linked references, switch to occurrence counts, locate records and copy the filtered journal-by-year totals.

## 4.4.0

- Compare manuscript, supplement and reply citations, flag explicitly required references, and filter project evidence using equivalent units.
- Separate selected and cited counts. Mute and restore individual metadata issues without suppressing new ones.

## 4.3.3

- Word 引文面板只在插入、刷新按钮上使用浅蓝和薄荷绿底色，保留中性边框。悬停与按下时底色略加深，禁用时退回中性底色。

## 4.3.2

- Word 引文面板与元数据操作共用相同的卡片间距、圆角与操作行高。移除彩色外框、侧线和整块着色。连接与异常状态通过图标、数字和文字区分。
- 插入与刷新维持 3∶1。插入按钮采用图标、动作和位置提示，窄栏保留刷新图标及辅助说明。关键词输入与引用次数保留，插入区域继续隐藏序号。

## 4.3.1

- Word 引文面板恢复紧凑布局。选中文献卡片用珊瑚色侧线标识，引用次数回到标题上方。关键词和阅读入口同排，窄栏可换行。
- 插入与刷新仍按 3∶1 排列，改为单行小图标。选中文献和插入按钮继续隐藏编号。

## 4.3.0

- Word 引文面板统一卡片、图标、边缘与双列按钮布局。插入与刷新宽度保持 3∶1。窄侧栏保留刷新图标、悬停说明和辅助标签。当前文档与统计数字采用分层强调色。移除插入区的编号，突出题名和出处。
- 侧栏可添加 Zotero 手动关键词标签，支持多词去重、中文输入法、只读保护和独立开关。
- 新增双文库页检索结果对比。在快速查找输入 // 选取对照页，按需计算差集和交集，在新页选中结果。
- 单独开关控制对比功能。保持两页原有筛选和选择，不写入文献或分类。

## 4.1.0

- Find library tabs across Zotero 11 windows by title or query with / in Spotlight. Pin the active library tab using native commands. Recognize secondary and unloaded library tabs and pinned readers.

## 4.0.7 · 图表卡片一键直接取消收藏

- 将图表素材库卡片右上角「取消收藏」图标改为单击直接移除，无需二次确认。

## 4.0.6 · 图表卡片悬停快捷取消收藏

- 在图表素材库每张收藏卡片右上角的悬停操作条新增快捷移除按钮（`✕`），采用两步内联确认（首击变为红色「确认移除」并在 3 秒后自动复位，再次点击立即取消收藏），无需点进大图灯箱即可快速清理误藏图表。

## 4.0.5 · 色彩采集与图片采集算法优化

- 色彩采集改为二维均匀网格采样（48k 采样预算与 480px 采样边长），扩大聚类前候选池（72 → 180）并新增 OKLab 感知色差多样性筛选，减少多子图热力图/光谱中相近色扎堆、遗漏细曲线主色的问题。
- 图片采集在高清摘录档（≥ 880px）改用无损 PNG 编码以消除曲线与标注文字的 JPEG 振铃伪影；增强图框种子去噪、坐标轴与子图标签捕捉范围，并将留白裁切安全边距改为随分辨率自适应（6–18px）。

## 4.0.4 · 重绘 PDF 图表摘录收藏图标

- 重新设计 PDF 左侧「图表目录」缩略图右上角的收藏摘录按钮：采用磨砂圆角方形底座与「科学图框 + 蓝色加号」矢量图标，已收藏态切换为与图表素材库品牌一致的靛蓝渐变底座配暖琥珀对勾徽标。

## 4.0.3 · 大图灯箱科研配色模块移至右下方

- 将图表素材库大图灯箱中的「提取配色」按钮与提取后的色卡面板整合为右侧信息栏底部的独立「科研配色」卡片（3 列色块网格 + 进入科研配色/收藏/复制色号操作区），减少顶部工具栏拥挤并释放中央看图区空间。

## 4.0.2 · 存储维护补全图表素材库条目

- 在「设置 → 存储维护」中补全图表素材库与图片缓存条目（`reading/figure-bookmarks.json · figure-images/`），提供直达「备份与恢复」与「健康检查」入口，并同步更新共享缓存根目录说明文案。

## 4.0.1 · 按论文分组视图布局优化

- 图表素材库「按论文分组」改为与瀑布流一致的全宽多列响应式网格，移除居中窄框与单列大图堆叠，保留轻量化可折叠论文标题栏、组内自然图序、小/中/大三档卡片密度及纯图模式联动。

## 4.0.0 · 项目图册与科研阅读

- 选择专辑后查看项目图册的论文数、图片数及来源清单。来源待核仅检查条目、附件关联和页码，不判断论文结论。导出整本专辑不受当前筛选影响，默认不含个人备注。批量操作可导出选中图表的离线 HTML。
- 按论文分组时组内单列。超过 80 张时每页 60 张，灯箱和全选保留整个筛选范围。可在科研图像设置中关闭。
- 在 PDF 中通过快速查找调用「正文与 SI 图号跳转」，输入 Fig. S2 等图号。只搜索同篇已打开 PDF，多个结果由用户选择。可用返回命令回到原页。
- 通过快速查找运行收藏健康检查，核实本库来源与缓存，按需导出报告。支持与旧专辑及子图共用已有数据。

## v3.12.0 - 2026-12-22

- **科研图像与科研配色工作台联动（`FigurePaletteBridge` + `images.gallery.paletteLink`）**：
  - 新增跨领域桥接模块 `src/bridges/figure-palette-bridge.ts` 并接入 `BridgeFlowApp`，严格通过 `kernel.ports` 窄契约打通图表素材库与科研配色工作台，零跨子域直接导入。
  - 在高清大图灯箱内一键对当前图表执行本地离线 OKLab 配色提取，支持直接载入科研配色工作台、携带文献题名/图号/页码来源溯源，以及收藏与复用色卡；在「设置 → 科研图像」提供 `images.gallery.paletteLink` 独立双语开关（受 `modules.colorStudio.enable` 联动约束），支持运行期热停用与恢复。
- **科研图像独立备份、完整性校验与同库无损恢复（`images.gallery.assetBackup`）**：
  - 新增科研图像独立备份服务与双语弹窗界面（支持 Spotlight 命令 `> 科研图像独立备份与恢复`），导出包含 `manifest.json`、逐文件 SHA-256 校验清单、原图、子图、专辑与缓存图像的自包含目录包。
  - 恢复前执行只读预检校验，严格拦截路径穿越、文件篡改损坏与跨文库导入；写入前自动保存 `.bak` 快照，采用同库无损合并策略优先保留本地记录，异常时自动回滚零残留；在「设置 → 科研图像」提供 `images.gallery.assetBackup` 独立双语开关，支持运行期热停用并自动关闭活动弹窗。
- **范围收敛与设置回归**：
  - 遵循用户明确范围边界，仅保留配色联动与独立校验备份双线能力，不引入「多图对比」、「固定图片对比」或「曲线数字化」功能与设置项；同步更新双语设置项、主从联动与科研图像演进路线图。

## v3.11.0 - 2026-12-22

- **科研图像专题专辑（单图多专辑、创建/重命名/删除与批量管理）**：
  - 向后兼容扩展 `reading/figure-bookmarks.json`（保持 `version: 1`，新增可选顶层 `albums` 与书签可选 `albumIds`），旧版缓存零迁移直接可读；全部专辑创建、重命名、删除、单图多专辑归属及批量加入/移出复用 `FigureBookmarksStore` 串行写盘队列，写盘失败自动原子回滚。
  - 图表素材库新增轻量化专辑筛选条，支持内联创建、重命名与二步确认删除（仅解除专辑关联，完整保留所有原图、子图及缓存图片文件）；卡片展示可点击筛选的专辑徽标，大图灯箱信息侧栏支持单图勾选归属多个专辑及快速新建并加入，批量操作栏支持对选中图表一键批量加入或移出目标专辑。
- **筛选一致性、按专辑导出与独立热启停**：
  - 专辑筛选与同篇限定（含进入前状态保存与返回恢复）、分类筛选、插图/表格筛选、多词检索（含专辑名匹配）及灯箱 `←`/`→` 切换完全一致；活动专辑提供一键按专辑导出 Markdown 综述清单（含专辑标题与归属元数据）及按序批量下载高清 PNG。
  - 在「设置 → 科研图像」新增 `images.gallery.albums` 独立双语开关（独立于阅读工作区），关闭后立即热停用并清除活动专辑筛选、隐藏专辑条、卡片徽标、批量专辑控件与灯箱专辑选择器，完整保留本地专辑数据，重新启用即恢复；同步更新科研图像演进路线图进度。

## v3.10.0 - 2026-12-22

- **大图灯箱非破坏性子图框选裁剪与高分辨率导出**：
  - 在高清大图灯箱新增「裁剪子图」模式（支持按钮与 `X` 快捷键），可在原图上拖拽归一化选框，支持 8 方向手柄微调、自由 / `1:1` / `4:3` / `16:9` 纵横比锁定、实时像素尺寸预览与自动子图号建议（如 `Fig. 2` ➔ `Fig. 2a` / `Fig. 2b`）。
  - 完整支持适应窗口、任意缩放平移与 `0° / 90° / 180° / 270°` 旋转态的精确双向坐标映射；裁切前若原图仍为低清预览则自动按需升级高清原图，再通过离线 Canvas 按目标旋转方向无损输出独立 PNG 存入 `figure-images/`，零修改原图与原缓存文件。
- **子图独立收藏、原图/PDF 双重回源与删除安全**：
  - 裁剪后的子图作为独立收藏卡片自动归入同篇论文并按自然图序紧跟原图排列，支持独立编辑图号/分类/备注、独立复制 PNG 到剪贴板、独立下载 PNG 及批量导出，且绝不被整图 PDF 快照或未裁剪区域批注缓存覆盖。
  - 灯箱内提供一键「查看原图」与「返回 PDF 位置」双重回源；取消裁剪或 `Esc` 退出零落盘，写盘异常自动回滚并清理临时 PNG；删除子图不影响原图，移除原图后子图保留自身独立 PNG 文件，继续完整支持浏览、编辑、复制/导出 PNG 及返回原 PDF 位置。
- **科研图像子图裁剪独立设置与热启停**：
  - 在「设置 → 科研图像」新增 `images.gallery.cropSubfigure` 独立双语开关（独立于工作区模块），关闭后即时退出活动裁剪状态并隐藏入口，已裁剪子图不受影响；同步更新科研图像演进路线图进度与后续实机验收计划。

## v3.9.0 - 2026-12-22

- **图表素材库点击论文来源快速限定同篇收藏（含 SI）**：
  - 点击图库卡片上的论文来源题名即可按规范 `(libraryID, parentItem)` 键快速聚焦该论文全部正文与 SI 附件收藏，跨文库相同 key 与不同条目的同名论文严格隔离绝不混合（同步修复按论文分组视图的规范分组键）。
  - 顶栏下方新增清晰的同篇限定状态条与「返回全部」按钮（支持 `Esc` 快捷键退出），退出后完整恢复进入前的搜索词、类型/分类筛选、滚动位置与触发卡片焦点；灯箱切换与缩略图胶片条严格遵循当前同篇及次级筛选列表。
- **图卡大小调节、纯图浏览模式与偏好记忆**：
  - 图库顶栏新增小 / 中 / 大三档图卡尺寸切换（`images.gallery.cardSize`）与「纯图」浏览模式开关（`images.gallery.imageOnly`），偏好同时持久化至 Zotero 首选项与本地存储。
  - 纯图浏览下卡片默认仅呈现高清图像，鼠标悬停或键盘聚焦（Tab / 方向键）时浮现高对比度来源信息层与快捷操作按钮，并支持聚焦卡片直接按 `P`（同篇限定）、`J`（定位 PDF）、`C`（复制图片）操作。
- **科研图像独立设置开关、热停用与系统演进路线图**：
  - 在「设置 → 科研图像」新增 `images.gallery.samePaperFilter` 与 `images.gallery.viewControls` 独立双语开关，完全独立于工作区模块，关闭后即时热停用并恢复标准默认视图，保留已收藏图库、原图缓存与记忆偏好；保持 PDF 侧栏与区域批注轻量一键收藏流程不变。
  - 新增科研图像系统规划文档 [docs/research-image-roadmap.md](docs/research-image-roadmap.md)，按科研流程、价值、难度、风险与验收标准规划同篇限定、裁剪子图、专题专辑、配色联动与本地校验备份路线。

## v3.8.0 - 2026-12-22

- **重绘「收录图片 / 图表素材库」矢量图标与界面审美全面精修**：
  - 重新设计主工具栏、Zotero 标签页与素材库页头三端共享的彩色图片书签图标（`figure-library-icon.ts`），采用宝石蓝靛紫渐变画框、内玻璃描边与暖琥珀书签缎带，在 16px 小尺寸下同样清晰锐利；同步精修 PDF 侧栏缩略图收藏书签图标比例（`figure-thumbnail-list.ts`）。
  - 全面提升画廊与灯箱视觉质感（`figure-gallery-styles.ts`）：优化浅暗双主题表面色与双层柔和阴影、14px 圆角卡片、悬停微缩放与轻抬动效、毛玻璃顶栏与 280px 宽信息侧栏、页码胶囊徽标与输入框柔和聚焦光晕，并清理未使用的对比模式冗余样式。
- **科研读图效率增强与工作流补全**：
  - **90° 顺时针旋转读图**：灯箱缩放组新增旋转按钮并支持 `R` 键快捷键（`0° / 90° / 180° / 270°`，按 `0` 或切换图片自动复位），便于直接阅读 PDF 与 SI 中的横向宽表与侧置插图。
  - **高频分类快捷筛选条**：画廊顶栏下方新增可横向滚动的分类胶囊条，展示各分类实时数量并与下拉筛选器双向联动。
  - **批量下载高清 PNG**：批量操作栏新增「下载 PNG」按钮，按序逐张导出选中图表的高清 PNG 文件。
  - **高清加载指示、快捷保存与视图偏好记忆**：灯箱顶部新增极细高清加载进度条与「高清原图」徽标，侧栏输入框支持 `Ctrl/Cmd+Enter` 快捷保存，自动记住上次使用的画廊布局、排序方式与灯箱画布底色。

## v3.7.0 - 2026-12-21

- **移除冗余入口并重构图表素材库顶栏与视图组织**：
  - 移除图表素材库顶栏与大图详情灯箱中无效的「高级科研工作区」按钮，界面更聚焦清爽。
  - 将画廊顶栏抽离至独立模块（`figure-gallery-topbar.ts`），搜索框新增前置放大镜图标与一键清空按钮；新增「按论文与图序 / 最近收藏 / 按分类」排序切换、「瀑布流 / 统一 4:3 画框 / 按论文折叠分组」三种视图切换，以及空筛选状态的「重置筛选」按钮。
  - 新增批量选择模式与底部悬浮批量操作栏，支持全选、批量修改分类、批量移除与一键导出 Markdown 图表综述清单（`figure-gallery-export.ts`）。
- **新增多入口高清图片复制、PNG 导出与图注复制**：
  - 新增双通道 PNG 剪贴板写入（`figure-gallery-clipboard.ts`），优先调用浏览器 `ClipboardItem` 接口并在 Gecko 环境中无缝回退至原生 XPCOM 剪贴板。
  - 大图灯箱工具栏新增「复制图片」（支持 `Ctrl/Cmd+C`）与「下载 PNG」按钮，画廊卡片悬停区新增「复制」快捷按钮，信息侧栏备注区新增「复制图注」一键复制图号、文献出处与备注。
- **优化左右切换、多级缩放与读图灯箱审美体验**：
  - 灯箱左右两侧新增悬浮大号切换箭头（悬停提示上一张/下一张图号），底部新增横向缩略图胶片条支持直达跳转，顶部页码升级为分段按钮组，键盘新增 `PageUp` / `PageDown` / `Home` / `End` 切换与相邻高清图低优先级预加载。
  - 新增 50%–400% 多级缩放（`−` / `+` 按钮、`Ctrl/Cmd + 滚轮`、`+`/`-`/`0` 快捷键）、浅灰/纯白/深色三档画布底色切换、分辨率像素徽标、未保存修改圆点提醒、极简快捷键提示条与 Tab 焦点闭环。
  - 统一 17 枚 1.8px 线宽 SVG 图标（`figure-gallery-icons.ts`）与 CSS 设计令牌（`figure-gallery-styles.ts`），新增骨架屏加载动画与切换淡入过渡。

## v3.6.0 - 2026-12-21

- **独立第 8 子系统「科研图像（`images`）」与全链路解耦**：
  - 新增 `ImagesDomainModule`（`src/domains/images/`）与总开关 `modules.images.enable`（默认开启），并接入总览模块清单、独立「科研图像」设置页（第 9 选项卡）与 `images` 领域端口；停用「阅读工作区」或关闭「科研工作区」后，仍可独立使用主窗口顶部工具栏图标、PDF 侧栏图表目录与一键收藏、区域批注右键收藏及图表素材库独立标签页。
  - `FigureBookmarksStore` 与 `ResearchStore` 下沉至 `ServiceContainer` 统一持有，沿用原持久化路径（`reading/figure-bookmarks.json`、`figure-images/`、`reading/research-data.json`），零双实例冲突；保留既有含图号科研证据记录的兼容展示与删除保护，停用模块或重置参数均完整保留原图与本地收藏。
- **科研图像设置迁移与图片提取处理参数（实时热更新）**：
  - 将原分散在工作区与 PDF 阅读页的 `visualNotes.figureInspector.enable`、`workspace.research.figures`、`workspace.research.figuresToolbarButton` 统一迁入「科研图像」标签页（保留原偏好键平滑兼容旧配置），新增「打开图表素材库」直达按钮与完整主从依赖联动。
  - 新增 6 项图片提取与处理参数及「恢复图片提取默认参数」按钮：`images.extract.scope`（全部 / 仅插图 / 仅表格，复用全量索引缓存免重复扫页）、`images.extract.thumbnailMaxSide`（侧栏缩略图长边 `240–1024 px`，默认 `440`）、`images.extract.snapshotMaxSide`（收藏与详情快照长边 `480–2048 px`，高清 `2048`，默认 `880`）、`images.extract.autoCrop`（自动识别裁剪图表主体）、`images.extract.trimWhitespace`（自动裁去四周白边）与 `images.extract.fallbackFullPage`（裁剪失败或空白时回退整页）。
  - 修改提取与画质参数即时刷新已打开的 PDF 图表目录缩略图（同步清理旧缩略图缓存）并作用于新收藏与详情按需高清升级；调低快照长边时保留已缓存更高清图片，区域批注优先保留无损原图 PNG。
- **图表素材库同篇自动归组、自然图序与安全学术标题渲染**：
  - 画廊默认按稳定 `(libraryID, parentItem)` 键自动将同篇论文（含正文 PDF 与 SI 附件）紧邻排列，跨文库或不同条目的同名论文绝不误合并；论文组按最近收藏时间倒序，组内按中英文图号自然序（正文图 → Scheme/Chart/Plate → 正文表 → Extended Data → Supplementary/SI/附图/附表 → 无编号按页码升序）排列，采用行优先紧凑网格（无分组标题条或强行换行），网格、筛选与详情灯箱切换顺序完全一致。
  - 安全渲染标题与图注中的白名单学术行内标记（`<sub>`/`<sup>`/`<i>`/`<b>`），杜绝原始标签泄漏与 XSS，搜索支持纯文本匹配（如 `MoS2` 匹配 `MoS<sub>2</sub>`）。
- **主工具栏入口、三端图标共源与高清大图详情浏览整合**：
  - 完整整合主窗口顶部工具栏独立图片书签按钮（`#zbf-tb-figure-library`，紧邻科研配色图标、重复点击激活已有标签）、主工具栏 / Zotero 16px 标签页 / 页头三端共享单一彩色矢量源与升级自愈样式，以及大图详情灯箱（无损 PNG 与高清升级、筛选内 `←`/`→` 切换与输入/IME 屏蔽、适应窗口 / 100% 原尺寸拖拽平移、可折叠信息抽屉、编辑备注、精准返回 PDF 原位与 `Esc` 恢复滚动位置和焦点）。

## v3.5.2 - 2026-12-21

- **图表素材库三端图标共源与标签图标升级自愈**：
  - 将主窗口顶部工具栏图标、Zotero 标签页图标与图表素材库页头标题图标统一至单一彩色图片书签矢量源（`figure-library-icon.ts`），并为图表素材库标签页限定 16px 作用域样式且在切换或重开标签页时保持一致。
  - 修复 `src/services/custom-tab-icon.ts` 在同名旧 `<style>` 已存在时直接返回导致升级后残留旧图标的问题：改为检测样式内容变化时原地刷新，同内容跳过写入，且不影响其他标签页图标样式。
- **图表素材库高清大图浏览、缩放拖拽与键盘导航**：
  - 大图详情弹层新增按当前筛选列表切换上一张/下一张（支持按钮与 `←` / `→` 方向键），在文本框编辑或 IME 输入组合期间自动屏蔽快捷键，`Esc` 关闭后精准恢复原瀑布流滚动位置与触发卡片焦点。
  - 支持「适应窗口 / 100% 原尺寸」缩放切换与 100% 模式下指针拖拽平移、高清原图优先加载（优先无损区域批注 PNG，低分辨率缓存自动调用 PDF 高清截图升级）以及可折叠右侧信息抽屉。

## v3.5.1 - 2026-12-21

- **主窗口顶部工具栏新增独立图表素材库入口**：
  - 在 Zotero 主窗口顶部主工具栏（`#zotero-items-toolbar`）现有彩色插件图标组内、紧邻科研配色图标新增独立彩色矢量图片书签图标（`#zbf-tb-figure-library`），统一协调主工具栏槽位顺序，冷启动、热切换与多窗口均保持稳定无重复。
  - 提供中英文双语 Tooltip 与无障碍标签（`title` / `aria-label`），点击直达已有视觉图表素材库标签页，重复点击直接激活既有标签且不依赖选中文献或已打开 PDF，同时保留 PDF 阅读器侧栏图表目录入口。
  - 新增设置项 `workspace.research.figuresToolbarButton`（工作区设置页独立双语复选框），与工作区模块开关、科研工作区开关及图表素材库开关实时联动；单独关闭仅隐藏顶部图标而不关闭已开素材库标签页。

## v3.5.0 - 2026-12-21

- **视觉图表素材库升级（瀑布流独立页面、PDF 一键收藏与原位跳转）**：
  - **PDF 阅读器一键收藏与取消**：在阅读器左侧「PDF 图表目录」每张图表缩略图右上角新增书签收藏图标，点击即可将插图/表格收藏至独立图表素材库并持久化高清预览图，再次点击可取消收藏；区域批注（`image` / `ink`）右键菜单同步支持「收藏到图表素材库 / 取消图表收藏」与「打开图表素材库」。
  - **独立瀑布流图表素材库页面**：点击「PDF 图表目录」顶部「图表素材库」入口、Spotlight 命令 `> 图表素材库` 或科研工作区内跳转按钮，均直达独立 Zotero 标签页瀑布流画廊（支持按全部/插图/表格、分类/未分类与关键词实时筛选，滚动懒加载本地图片缓存与 PDF 截图回退）。
  - **卡片详情与原文精确定位**：点击任意卡片弹出视觉详情模态框，支持适应窗口 / 100% 原尺寸切换、编辑图号/分类/备注、一键「返回 PDF 位置」（精准定位至原批注或图表锚点页），并可直达「高级科研工作区」进行证据矩阵、跨图对照与导出。
  - **独立存储与科研记录保护**：图表书签与图片缓存独立存放于 `reading/figure-bookmarks.json` 与 `figure-images/`，并兼容展示既有含图号的科研证据记录；取消收藏仅移除书签本身，含科研证据字段的记录受保护不被误删。
  - **设置联动与热启停**：设置页「工作区」中的 `workspace.research.figures` 开关统一控制所有素材库入口与页面，停用时立即隐藏入口并关闭已开素材库标签页，同时完整保留本地收藏数据。

## v3.4.0 - 2026-12-21

- **科研图表库与工作区/批注/PDF 深度整合**：
  - 在科研工作区新增独立「科研图表库」视图与 Spotlight 命令 `> 科研图表库`，支持从所选文献与当前分类一键采集未收藏的 PDF 区域批注（`image` / `ink`）、自动提取图号建议并去重收藏，同时复用 `reading/research-data.json` 与证据矩阵、论点及审稿模块互通。
  - 支持分类筛选（含「未分类」与项目分类联想）、多关键词检索、图表解读与关键指标录入、缓存缩略图预览与 PDF 原文/批注精准定位、多选跨图双页对照（同步展示缩略图、解读与 PDF 页面渲染）以及 CSV（防公式注入）与按分类汇总的 Markdown 导出。
  - 在 PDF 阅读器区域批注右键菜单新增「收藏到科研图表库」，在阅读器左侧「PDF 图表目录」新增「+ 图表库」快捷入口，通过 `WorkspacePort` 跨领域解耦通信。
  - 设置页「工作区」新增独立双语开关 `workspace.research.figures`，停用时立即关闭面板并隐藏所有入口，同时完整保留已保存图表数据，重新启用后免重启恢复。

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
