<div align="center">

# Zotero BridgeFlow（桥引）

**在 Zotero 里读论文、对照实验数据、核对 Word 引文**

[下载安装](#快速上手) · [原创功能](#核心原创功能) · [模块整合](#整合来源与八个模块) · [常见问题](#常见问题) · [更新日志](CHANGELOG.md)

</div>

BridgeFlow 把 **TabFlow 的标签管理、ViewFlow 的引文检阅、CiteFlow 的 Word 引用追踪** 整合进一个插件。你可以按稿件归组论文、对照批注。整理图表和实验记录无需打开 Word。

![三个模块如何协作。BridgeFlow 可以按 Word 稿件归组已打开的论文，从引文反查切回原文，也可以按已引清单打开批注对比矩阵。](docs/module-map.svg)

**看图**　[查漏引](#核对主文与回复信) · [看分布](#看清稿件的引用分布) · [找数据](#按数值和单位找证据) · [裁子图](#从正文和补充材料收藏子图) · [试配色](#用光谱和散点图试配色)

## 快速上手

1. 在 [最新正式版的 Assets](https://github.com/groele/Zotero-BridgeFlow/releases/latest) 下载以 `.xpi` 结尾的安装包。在 Zotero 打开 **工具 → 插件 → 齿轮菜单 → 从文件安装插件**，选择该文件。
2. 在 **设置 → Zotero BridgeFlow → 总览 → 功能模块** 中选择需要的功能。安装一个 BridgeFlow 即可。若还在用 TabFlow、ViewFlow 或 CiteFlow，建议先停用对应的独立插件，避免出现重复入口。
3. 按 `Ctrl+P`（macOS 用 `Cmd+P`）打开快速查找。输入 `>` 查看可用命令，选择「科研工作区与证据矩阵」即可开始整理资料。

**试一次引文反查**　选一篇有 PDF 的文献，在右侧的引文预览里复制参考文献，粘贴到「引文反查」。核对题名和作者后打开匹配结果。如果论文已打开，启用「反查命中时优先切换到已打开的标签页」可回到原标签。

> 声明兼容 Zotero `10.0` 至 `12.*`。Word 协同需要 Microsoft Word 和 Zotero 的 Word 集成。拖拽插引限 Windows。

## 核心原创功能

### 核对主文与回复信

修回论文时，你在回复信里说「已补充引用」，主文里真的补上了吗？

在 Word 中打开主文、补充材料（SI）和回复信，刷新 Zotero 引文。在快速查找输入 `> 科研工作区`，进入 **科研工作区与证据矩阵 → 稿件核对**。确认项目名，指定主文，再按需选择另外两份文档。

![稿件核对界面。第一行和最后一行的文献都只在回复信中出现，仅第一行被标记为待补入主文。](docs/screenshots/manuscripts.png)

*图 1 · 演示项目中，第一行和最后一行都只在回复信里引用了 1 次。只有第一行勾选了「应入主文」，所以只提醒这一篇。*

「应入主文」按项目保存。点「仅看待处理」集中核查漏引。对照结果来自所选文档的 Zotero 引文记录，遇到延迟更新、断链或同一 DOI 对应多个条目时，需要人工核实。核对过程不会改写 Word 文档。

### 对照同一稿件的引用版本

在 **设置 → Zotero BridgeFlow → Word 引用 → Word 侧栏与引文概览** 勾选 **启用引用版本对照**，然后展开 Word 侧栏的「引用版本对照」。此功能默认关闭，关闭后会保留已保存版本。

1. 在 Word 更新引文，在侧栏确认稿件名和篇数。「保存同步版」会记录 Zotero 最近一次同步的引用。「核对 Word 后保存」会先只读检查 Word 的引文域，逐条对比条目和次数，一致才保存。两种操作均不改写 Word。
2. 在两次修订时分别命名并保存，例如 R1、R2。选择基准版和对照版，核实属于同一稿件，点击「对照两版」。可筛选新增、移除、次数变化和待核对记录。仅调整样式、引文编号或顺序不会计为增删。原先多次引用的文献完全消失时会提示核对换引。若对照版引用数为零，面板会先提示核实同步情况，避免直接把整版列为移除。
3. 不同 Word 会话或不同稿件名不能对照。只读核对时若可取得原文件路径，会在内存中比对。历史记录不保存完整路径，同名同会话副本仍需人工区分。断链、同步中或延迟更新时请先处理再记录。相同 DOI 对应不同文库条目、同一条目的 DOI 改变时，核对两侧标识后再判断。

**按项目核对修订中的遗漏。** 在工作区的稿件核对中把文献标为「应入主文」，再在「启用引用版本对照」下勾选「优先提示从主文移除的指定文献」。此选项默认关闭，依赖工作区、研究工作台与稿件核对。以较早的主文记录为基准，点击「对照两版」后手动选择对应项目。移除的指定文献排在前面，同一 DOI 换条目等情况单列待核对。可点「应入主文」只看这两类。项目切换不会更改文献或稿件，标记修改后请重新对照。

该提醒只对照所选的两次记录，无法判断文献何时被要求加入。两版都没有的文献可在工作区稿件核对中检查。回复信中未被标记的引用不会触发提醒。空对照版、反向对照或未选项目均不判定修订遗漏。

版本按需保存在指定数据目录的 `citations/word-versions.json`，包含稿件显示名、会话标识、版本名、时间和条目标识、题名、DOI、次数。最多保留 128 版，单版最多 10,000 条，各版合计最多 50,000 条，另有文件长度限制。可选中对照版后手动移除，操作不影响 Word 和文库条目。上一份本地备份可能仍保留已移除记录。

当活动稿件包含至少 250 篇文献时，侧栏会分批检查著录信息。计数完成前会显示检查进度。超过 12 条的提醒可翻页或直接输入页码。切换稿件后，先前的检查结果不会覆盖新稿件。

### 看清稿件的引用分布

在 Zotero 选中一篇文献，打开右侧 **Word 引文协同面板 → 引文概览**。每份稿件有自己的标签页。点击期刊，再点年份，明细表会同时应用两个条件。切换「按篇数」和「按引用次数」，就能看出哪些论文被反复引用。

![引文概览按引用次数统计，选中 Physical Review B 和 2024 年后，明细列出四篇论文及各自的引用次数。](docs/screenshots/overview.png)

*图 2 · Zotero 中的演示稿件共引用 40 篇文献、41 次。筛选 Physical Review B 和 2024 年后，剩下 4 篇、5 次。第一篇出现了两次。*

- **概览页的「重新读取」** 只读对应 Word 稿件的引文域，保留本页筛选和滚动位置。打开的文档不匹配时会提示切换，避免把另一篇稿件的统计带进来。
- **侧栏的「刷新」** 更新引用同步状态。要把筛选后的明细带进报告，回到概览页点「复制统计表」。

### 从已引文献回到批注

要复核一段讨论的文献依据，打开快速查找，输入 `> Word`，选择「为当前 Word 已引文献生成批注对比矩阵」。这会把核对范围限定在本稿已引用的文献。点批注来源，可以回到对应的 PDF 页面。

若想把这些论文放到一起读，选择「将当前 Word 引用文献归入工作区分组」。这条命令只整理已经打开的阅读标签，未打开的论文不会被批量加载。

### 从 PDF 批注存到项目

右键一条已保存的文字高亮或下划线，选 **存为证据**。首次输入本库已有项目名，也可输入新名称。之后在同一个窗口和文库中，菜单会直接显示目标项目。要改存其他项目，选「切换项目并保存」。开启页边批注后，也可以点卡片上的 **＋**，按住 Shift 点击可换项目。

- 写入成功后可查看或撤销。对同一项目重复保存同一批注会打开已有记录。写入失败的草稿可在当前窗口逐条重试或放弃。重试旧项目的草稿不会切换当前保存目标。关闭窗口或停用存证会清除未写入的草稿。
- 「原文快照」保留保存时的高亮文字，「我的解读」可单独修改。原批注变化时，可以在编辑页对照当前文本，选择更新后还需点「保存证据」。原 PDF 无法核对时不会跳到同名文件。
- 在 **设置 → Zotero BridgeFlow → 工作区 → 科研工作区与证据矩阵** 中可以单独关闭存证和项目快搜。已保存记录会保留。旁注的左侧、右侧或两侧显示仍在「PDF 阅读」中设置。

### 按数值和单位找证据

同一个峰位，一篇论文写 `1550 meV`，另一篇写 `1.55 eV`。开启等值单位检索后，按 **Ctrl+P**（macOS 用 **Cmd+P**），输入 `? 1.55 eV`，选择项目并按回车。结果会保留原单位、文件名和页码。再按回车定位，或用 **Alt+Enter** 复制已核对的带引文原文。输入 `??` 切换项目，输入 `> 项目证据` 回到本窗口上次的检索。此入口只搜索项目记录。

1. 在文库选中文献，打开 **科研工作区与证据矩阵 → 采集与检索 → 新增记录**。填入项目名、数值、单位和来源。若要回到原页，选好 PDF 附件，按文件实际顺序填写页码，封面算第 1 页。
2. 在「证据矩阵」输入 `ReS2 1.55 eV`，按回车。启用等值单位检索后，一次输入一个带单位的数值，可匹配数值栏或摘录中的等值数据。
3. 点「定位」复核原文。相同峰位可能来自不同样品和温度，比较前请核对测量条件。

![证据矩阵用 ReS2 1.55 eV 筛选出两条记录。其中一条以 meV 记录，另一条以 eV 记录，旁边保留采集条件、图号和页码。](docs/screenshots/evidence.png)

*图 3 · 演示项目有 3 条记录。检索命中室温的 1550 meV 和低温的 1.55 eV，排除了 1.56 eV。示例数值仅用于演示检索。*

- 要给合作者发数据表，在「证据矩阵」点「导出 CSV」或「导出 Markdown」，保留当前筛选结果。默认省略个人解读、研究记录和无法可靠拆分的旧版混合摘录。要导出这些内容，先勾选「包含我的解读、研究记录及历史混合摘录」。
- 要整理审稿回复，先在记录中填写论点或审稿意见，再到「论点证据」或「审稿意见」点「生成 Markdown 汇总」。汇总会按论点或意见归纳当前项目中填写了对应字段的记录，不受矩阵筛选限制。

### 从正文和补充材料收藏子图

打开 PDF 左侧的「图表目录」，点缩略图上的书签图标收藏整图，再从「图表素材库」点开大图。

同一 Zotero 父条目下的正文和 SI 图表可以放在一起浏览。需要跨论文比较时，把图加入同一专辑。一张图可以归入多本专辑，移出专辑后仍保留在素材库中。

<p align="center">
  <img src="docs/screenshots/crop.png" width="662" alt="四面板光谱图中，左上角 a 面板已被选中。裁剪框有四个角和四条边的拖动手柄，下方可重置、取消或保存子图。" />
</p>

*图 4 · 在素材库的大图中选出 Fig. 2a。保存后得到独立 PNG，整图和原始 PDF 都会保留。*

按 `X` 进入裁剪，拖四角或四边调整范围，拖框内移动选区。按住 `Shift` 拖动可重新框选。`Enter` 保存，`Esc` 退出。想核对上下文时，从大图返回 PDF 原页。按 **Ctrl+P**，选「正文与 SI 图号跳转」并输入 `Fig. S2`。已打开的同篇 PDF 没有命中时，可确认继续检查同一父条目下未打开的本地 PDF。存在多个候选时按文件与页码选择，在实际打开的目标标签中，用「返回图表跳转前位置」回到原标签与页内位置。若只能定位到原页，会提示位置变化。原附件被替换或文件缺失时，先核对来源再定位。

额外检索只读本地文件，每次最多 8 份，每份最多 80 MiB，检查前 200 页。不会自动下载，也不会对扫描件做 OCR。可在 **设置 → Zotero BridgeFlow → 科研图像 → 阅读器图表目录与补充材料** 中关闭未打开附件的检索。

### 研究记录兼容与恢复

首次写入新格式记录前，插件会在本地缓存的 `reading` 目录保留 `research-data.before-capture.json`。再次从旧版迁移时，如果旧快照不同，会另存带时间戳的副本。无法验证的格式会进入只读保护。恢复项目备份遇到同一项目、同一批注的不同快照时保留本机记录，报告冲突数量。

需要退回旧版时，请先关闭 Zotero，另存整个 `reading` 目录，再将相应的迁移前快照复制为 `research-data.json`。旧版快照不含升级后新增的记录。请保留新版文件，以便日后恢复。

### 用光谱和散点图试配色

从素材库大图提取代表色，带着来源进入 **科研配色工作台**。在 OKLab 色相盘上调整单色或整组颜色，再用错位光谱和聚类散点图检查相邻颜色。切换灰度或色觉模拟，可以提前发现投影和打印时难以分辨的曲线。

![科研配色工作台展示来源色卡、OKLab 色相盘、图底对比度，以及同一组颜色在错位光谱和聚类散点图中的效果。](docs/screenshots/palette.png)

*图 5 · 光谱校样最多预览前 6 色，散点图和导出保留整组颜色。两幅校样使用模拟数据，展示配色效果。*

确认配色后，可复制 HEX 色号、另存副本，或导出 JSON 和 PNG 色卡。取色联动需要同时启用「科研图像」和「颜色采集」。

## 整合来源与八个模块

**三个来源，八个可独立开关的模块。** 下表列出整合时保留的能力。BridgeFlow 在此基础上开发了跨稿件核对、带单位的证据检索，以及从图表收藏到配色校样的工作流程。

| 整合来源 | 保留的核心能力 | 在 BridgeFlow 中如何联动 |
| --- | --- | --- |
| [Zotero TabFlow](https://github.com/groele/Zotero-TabFlow) | 水平与垂直标签、分组、固定、休眠、会话快照 | 把当前 Word 已引用且已打开的论文归入工作区分组，在标签上显示引用序号 |
| [Zotero ViewFlow](https://github.com/groele/Zotero-ViewFlow) | CSL 引文预览、复制、反查、多 PDF 对照 | 从快速查找发起反查，命中后回到已有的阅读标签 |
| [Zotero CiteFlow](https://github.com/groele/Zotero-CiteFlow) | Word 引用列、文档分类、拖拽插引 | 用同一份稿件的已引条目打开笔记中心、批注矩阵或引文概览 |

**模块可以分别启停。** 例如，只想做图时可以关闭阅读工作区，仍从主工具栏打开图表素材库。只需 Word 引文面板时，可以关闭「检阅与反查」。联动入口随所需模块的启停而变化。

| 设置中的模块 | 主要入口与功能 |
| --- | --- |
| ① [阅读工作区](src/domains/workspace/) | 标签分组、快照、快速查找、科研工作区与证据矩阵 |
| ② [可视化与简记](src/domains/visual-notes/) | 文库题名阅读热力图、星级、简记、封面画廊、看板、批注对比矩阵 |
| ③ [检阅与反查](src/domains/inspector/) | 右侧栏预览参考文献和文内引文、批量反查、PDF 对照 |
| ④ [Word 引用](src/domains/word-cite/) | 引用列、插引、引用版本对照、引文概览、著录提醒、断链引文找回 |
| ⑤ [每日文件夹](src/domains/daily-folder/) | 工具栏日历、按日期归档与历史回填，例如 `Daily Folder / 2026 / 2026-12 / 2026-12-23` |
| ⑥ [PDF 阅读](src/domains/pdf-reader/) | 页边批注、批注互链、留白副本、正文与 SI 图号跳转 |
| ⑦ [颜色采集](src/domains/color-studio/) | 论文取色、OKLab 调色、色觉模拟、图表校样与色卡导出 |
| ⑧ [科研图像](src/domains/images/) | PDF 图表目录、素材库、子图裁剪、专题专辑、项目图册与独立备份 |

## 常见问题

<details>
<summary><strong>快速查找里看不到 Word 已引文献的批注矩阵，先检查哪里？</strong></summary>

先确认当前 Word 稿件已有可识别的 Zotero 引文，并刷新引文。再到设置中确认「阅读工作区」「Word 引用」「可视化与简记」都已启用。勾选「启用分组与 Spotlight 文献对比矩阵」，在「模块间联动」打开「在快速查找的命令中提供 Word 操作」，重新搜索 `> Word`。

</details>

<details>
<summary><strong>换了一篇文献，为什么下方还提示同一篇需要补全？</strong></summary>

浅紫卡片显示当前选中的文献，下方提醒检查当前稿件引用的所有文献。展开提醒，点击需要处理的题名定位条目。若是已有有效 DOI、尚无卷号和页码的期刊论文，可检查是否开启了「严格定稿模式」。只想暂时跳过某一字段时，可按字段忽略，以后从「已忽略」恢复。

</details>

<details>
<summary><strong>为什么输入相同数值却没找到记录？</strong></summary>

确认当前项目、数值与单位，并在工作区设置中启用「证据矩阵按等值单位检索数值和摘录」。检索范围是已录入的证据记录。若只有 PDF 或批注，先到「采集与检索」录入记录。`1.55 eV` 可以匹配 `1550 meV`，不会自动放宽为一段数值范围。

</details>

<details>
<summary><strong>快速查找、标签菜单和 Word 拖拽</strong></summary>

| 操作 | 用途 |
| --- | --- |
| `Ctrl+P` / `Cmd+P` 后输入 `@` | 搜索批注和简记，跳到相关位置 |
| 输入 `>` 或 `>recent` | 查找命令，或找回最近关闭的标签 |
| 输入 `/` 或 `//` | 在 Zotero 11 查找文库页，或对比两个已加载文库页的交集与差集 |
| `Alt` + 右键单击标签 | 启用水平分组和增强菜单后打开 BridgeFlow 菜单，普通右键保留原菜单 |

Windows 上使用拖拽插引时，先在 Word 放好光标，再把 Zotero 父条目拖入正文编辑区。若多个 Word 进程或同名稿件导致目标不明确，插件会停止插入。按住 `Alt` 开始拖动可保留原有的文本拖放行为。

</details>

<details>
<summary><strong>本地数据、备份与恢复</strong></summary>

插件默认在 Zotero 数据目录的 `bridgeflow-cache/` 下分别保存简记、阅读进度、工作区快照、引文历史、科研记录和色卡。手动添加关键词会写入 Zotero 条目。启用简记同步后，简记也会写入 `Extra` 字段。

- **数据存储与备份** 在「存储维护」中单独选择备份根目录。Windows 默认保存到 `D:\Zotero Flow\BridgeFlow\backups\<配置标识>\snapshots`，首次找不到 D 盘时使用当前用户的本地目录。原工作目录不变。副本为本地明文，请限制目录访问权限。
- **备份范围** 包含已保存的工作区、简记、阅读进度、评级、科研记录、图表书签、标注链接、忽略提醒和色卡，可额外包含引用历史。默认每 24 小时检查一次，内容有变化时写入，默认保留最近 11 份自动快照。手动和恢复前副本不自动清理。PDF、图表原图、封面及其他插件的数据不在范围内。
- **校验与恢复** 选择当前目录和当前配置中的一份快照，验证 SHA-256 与业务格式后确认。下次启动会保护已有数据，再恢复清单内文件。失败时尝试回滚。更改目录不会搬迁或删除旧快照，可切回原路径访问。
- **工作区备份** 支持导入旧版文件。大于 32 MiB 的备份使用分段校验，单文件上限 128 MiB，需用 4.5.6 或更新版本恢复。
- **图表素材库** 有独立备份入口。迁移时请一并备份原图、子图和专辑。仅导出专辑清单无法恢复图片。
- **恢复前** 请保留一份独立副本。多个模块逐个恢复，某一步失败时，已完成的模块不会整体回滚。

</details>

## 运行机制与数据保护

- 八个模块共用启动、窗口挂载和卸载流程。同一轮设置变更合并处理，启动期间的新变更会再次检查。禁用模块时先断开依赖它的跨模块功能，再释放窗口与模块资源。
- Word 读取期间发现切换稿件或会话无效时，不会把不完整数据当成空稿。真实空稿需要连续两次完整读取确认。已提交的引文仍走即时更新流程。
- 多个窗口同时操作同一缓存时按文件排队。原文件已被其他实例更改、无法读取或备份没有写入成功时，拒绝使用旧记录覆盖。此时请保留现有文件，核实目录权限和文件状态后重新加载。不同进程共享目录不提供独占锁。
- 插件停用时等待已排队的缓存、研究记录和引用治理写入。沿用原有扩展标识、偏好项和数据目录，升级不需要清空历史数据。

## 开发与验证

在「可视化与简记」中展开「画廊封面与图文摘要（TOC）」。四项可直接点选。选择「TOC 摘要图」时，缺少 TOC 会直接显示首页。默认优先识别 PDF 前两页和末两页的 TOC 图文摘要，再尝试前六页的编号插图，最后回退到首页。也可直接从首幅图或 PDF 首页开始。将鼠标移到画廊或看板封面，点击「换封面」选择图表，手选后可点卡片上的回退箭头恢复默认。选择按文库和附件保存在本机，关闭手选后仍会保留。图表提取需要本地 PDF（最大 80 MiB），手选沿用采集器前 200 页的编号图表索引。

**TOC 来源**　「自动优选」和「TOC 摘要图」支持读取本地 HTML 快照中明确标注的内嵌图。联网默认关闭。启用「用 DOI 联网补全 TOC（Europe PMC）」后，默认只为可见且缺少本地 TOC 的条目查询 Europe PMC，核对 DOI 和开放全文的图文摘要标记后，从 PMC 开放数据下载图片。也可勾选「优先使用在线 TOC」或允许尝试出版社公开页面。出版社解析要求受支持的 HTTPS 地址、匹配的 DOI 与明确的图文摘要标记。访问受限、重定向或无法验证时保留本地封面。手选图始终优先。

**按需使用**　关闭「自动补全屏幕内的卡片」，通过卡片的 TOC 按钮重新查询单篇，或点「补全 TOC」处理当前筛选结果，再点一次停止。联网会向对应服务发送 DOI 或论文及图片地址，不发送 PDF、笔记或登录凭据。缩略图可选保存在本机封面缓存中，清空缓存保留手选记录。

源码版本 **6.0.0** · [本版升级说明](docs/releases/v6.0.0.md) · 声明兼容 Zotero `10.0` 至 `12.*` · [变更记录](CHANGELOG.md) · [许可证](LICENSE)

在「设置 → Zotero BridgeFlow → PDF 阅读 → PDF 阅读器页边批注与视觉辅助」中启用批注卡片，在「批注显示位置」选择仅左侧、仅右侧或左右两侧。双侧模式按标记位置分配，每条只显示一次。开启手写区避让的加宽副本优先使用左侧。

在右侧「PDF 文件」面板中，点击文件名切换附件，使用「复制文件」将文件粘贴到其他文件夹。点击「…」可打开当前 PDF、复制文件名或复制本地路径。按 Esc 收起更多操作，也可以在设置中关闭此入口。

源码按 [内核](src/kernel/)、[共享服务](src/services/)、[业务模块](src/domains/) 和 [跨模块联动](src/bridges/) 组织。八个业务模块通过端口、命令和事件交换数据。[引文复制历史](src/bridges/copy-history-bridge.ts)、[引用徽标](src/bridges/cite-badge-bridge.ts)、[快速反查](src/bridges/spotlight-lookup-bridge.ts)、[Word 快捷操作](src/bridges/spotlight-fusion-bridge.ts)、[简记与阅读进度](src/bridges/visual-notes-bridge.ts) 和 [图表取色](src/bridges/figure-palette-bridge.ts) 各有独立实现。

<details>
<summary><strong>本地构建与安装包校验</strong></summary>

需要 Node.js 22.14 或更新版本和 PowerShell 7。完整测试中的宿主契约检查需要本机安装 Zotero。

```powershell
npm ci
npm test
npm run build
pwsh -NoProfile -File scripts/build.ps1 -VerifyOnly
```

宿主契约检查会读取本机 Zotero 的 `omni.ja`。它能核对插件依赖的宿主接口，完整的 Word 操作和不同平台的界面仍需分别实测。

### 安装包完整性校验 (`v6.0.0`)

以下校验值只适用于同版本构建。正式发布的版本和安装包请以 [GitHub Releases](https://github.com/groele/Zotero-BridgeFlow/releases) 为准。

- 文件名：`Zotero-BridgeFlow-6.0.0.xpi`（`758,299` 字节，19 个运行时文件）
- SHA-256：`5538972257A4D6D00582D9513ABB374CD0ACFFD5143BD73265B73B2EC6435913`
- SHA-512：`5F07AAE2C8BDA583FCD33D906BDC79643E8E0C82737B768E60103127341197EB7DE1735FE35D5D03262DD4D1F9688B5FE0120171FFA43F3E56E4116A4CE6E5AB`

</details>

## 开源协议与致谢

Zotero BridgeFlow 采用 [AGPL-3.0-or-later](LICENSE) 许可，独立维护，与 Zotero、Microsoft 及以下项目没有官方隶属关系。整合来源中，TabFlow 采用 AGPL-3.0-or-later，ViewFlow 采用 Apache-2.0，CiteFlow 采用 AGPL-3.0-only。各项目保留原有版权、署名及许可要求。

<details>
<summary><strong>上游插件、作者与参考特性</strong></summary>

以下项目为 BridgeFlow 及其整合模块提供了设计参考或实现基础，感谢各位作者和社区贡献者。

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

</details>

感谢 [Zotero](https://github.com/zotero/zotero) 核心开发团队与 CSL 引用样式社区，以及 [TypeScript](https://github.com/microsoft/TypeScript)、[esbuild](https://github.com/evanw/esbuild)、[Valibot](https://github.com/fabian-hiller/valibot) 与 [zotero-types](https://github.com/windingwind/zotero-types) 等开源工具链维护者。
