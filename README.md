# <img src="assets/bridgeflow.svg" width="36" alt="桥引图标"> Zotero BridgeFlow（桥引）

在 Zotero 里对照正文和补充材料，把高亮存成可回查的证据，再从 Word 引文回到论文原页和批注。

**[下载稳定版 XPI](https://github.com/groele/Zotero-BridgeFlow/releases/download/v6.0.0/Zotero-BridgeFlow-6.0.0.xpi)** · [安装与校验](#installation) · [中文速查](README.zh-CN.md) · [English](README.en.md) · [反馈问题](https://github.com/groele/Zotero-BridgeFlow/issues)

<a id="quick-start"></a>

## 快速上手

| 我现在要做什么 | 从这里开始 |
| --- | --- |
| 找回昨天读过的几篇论文 | [标签与会话](#workspace) · [画廊、看板与简记](#gallery) · [每日文件夹](#daily) |
| 对照正文和补充材料，定位 Fig. S2 | [切换或并排看 PDF](#pdf) · [按图号找原页](#figures) |
| 找到一条参考文献对应的 PDF | [复制与反查](#lookup) · [从稿件回到批注](#overview) |
| 比较不同论文报告的同一物理量 | [把批注存为证据](#evidence) · [按数值和单位检索](#units) |
| 修回前查漏引或换引 | [主文、SI 与回复信](#compare) · [同一稿件的两个版本](#versions) |
| 从论文收藏子图并试配色 | [图表素材库](#figures) · [科研配色工作台](#palette) |

第一次试用，选一篇有本地 PDF 的论文，在右侧 **BridgeFlow 引文预览** 点 **复制参考文献**，粘贴到 **BridgeFlow 引文反查**。确认命中的题名和作者，再打开原文。整个过程无需连接 Word。

<a id="installation"></a>

## 安装与校验

1. 下载上方的 `Zotero-BridgeFlow-6.0.0.xpi`，保留 `.xpi` 扩展名。
2. 在 Zotero 中打开 **工具 → 插件**，点击齿轮，选择 **从文件安装插件**，打开已下载的文件。
3. 打开 **设置 → Zotero BridgeFlow → 总览 → 功能模块**。如果也安装了 TabFlow、ViewFlow 或 CiteFlow，建议先停用功能重叠的独立插件，避免重复入口。

**正式版 [6.0.0](https://github.com/groele/Zotero-BridgeFlow/releases/tag/v6.0.0)** · [最新发布](https://github.com/groele/Zotero-BridgeFlow/releases/latest) · [升级与验证记录](docs/releases/v6.0.0.md) · [变更日志](CHANGELOG.md)

清单声明支持 Zotero `10.0` 至 `12.*`。正式版 6.0.0 的宿主验证使用 Windows、Zotero 11.0 和 Word 16，采用隔离配置和模拟稿件。Word 协同面向 Windows 和 macOS，需要 Microsoft Word 与 Zotero 的 Word 集成。Linux 上不启用该联动。**拖入 Word 正文插引仅支持 Windows**。

<details>
<summary>核对正式版安装包 · v6.0.0</summary>

`Zotero-BridgeFlow-6.0.0.xpi` · 758,299 字节 · 19 个运行时文件

```text
SHA-256  5538972257A4D6D00582D9513ABB374CD0ACFFD5143BD73265B73B2EC6435913
SHA-512  5F07AAE2C8BDA583FCD33D906BDC79643E8E0C82737B768E60103127341197EB7DE1735FE35D5D03262DD4D1F9688B5FE0120171FFA43F3E56E4116A4CE6E5AB
```

PowerShell · `Get-FileHash ./Zotero-BridgeFlow-6.0.0.xpi -Algorithm SHA256`

macOS · `shasum -a 256 Zotero-BridgeFlow-6.0.0.xpi`

Linux · `sha256sum Zotero-BridgeFlow-6.0.0.xpi`

</details>

> **只想试读时，先检查写入设置。** 简记默认可同步到可编辑条目的 `Extra`。Word 引用标签默认开启，可能写入 `/Citations`。需要保留原条目时，先查看[数据与备份](#storage)。

<a id="workspace"></a>

## 阅读工作区与快速查找

用水平标签管理当前任务，用垂直侧栏整理多个分组。固定常读论文，为暂时不用的阅读器选择休眠。准备切换项目时保存工作区快照，回来时恢复标签布局。快照记录工作区状态，PDF 文件需另外保留。

按 **Ctrl+P**（macOS 用 **Cmd+P**）打开快速查找。先输入下面的前缀，再按回车选择结果。

| 输入或操作 | 用途 |
| --- | --- |
| `>` 或 `>recent` | 查找已启用的命令，或找回最近关闭的标签 |
| `@` 加关键词 | 搜索当前窗口已打开阅读标签的批注与简记，回到相应位置 |
| `? 1.55 eV` 或 `??` | 查项目证据，或切换项目。输入 `> 项目证据` 重开本窗口上次检索 |
| `> Word` | 查看当前稿件可用的分组、批注矩阵等命令 |
| `/` 或 `//` | 在 Zotero 11 查找文库页，或比较两个已加载文库页的交集与差集 |
| Alt + 右键单击标签 | 启用水平分组和增强菜单后打开 BridgeFlow 菜单，普通右键保留原菜单 |

<a id="gallery"></a>

### 画廊、看板与简记

选中一个文献分类，打开快速查找，输入 `> 画廊`，选择 **切换文献画廊 / 多维看板视图**。按封面浏览，选择「星级优先」或「阅读时长」排序。切到看板可按状态或星级分组。**在状态看板跨列拖动会更改 Zotero 条目标签**。

![文献画廊示例，按论文封面、阅读状态和星级浏览模拟文献](docs/screenshots/gallery-zh-CN.png)

第二张卡片上的 `p.6/10` 表示读到了第 6 页，简记里写着下次要核对两条峰的归属。可以在文库「简记」列点编辑按钮，写下下一步。

**查整个分类的笔记**，输入 `> 笔记`，选择 **打开当前分类集中笔记与标注管理中心**，可一起筛选 PDF 批注、子笔记与简记。只查当前窗口已打开的论文时用 `@`。

**封面选错了？** 把指针移到封面上，点 **换封面** 选择图表。卡片上的回退箭头可恢复默认。手选记录按文库和附件保存在本机，清空缩略图缓存后仍保留。

<details>
<summary>本地封面、图文摘要和联网补全</summary>

在 **可视化与简记 → 画廊封面与图文摘要（TOC）** 选择来源。自动优选会先检查 PDF 的前两页和末两页，再找前六页的编号插图，最后回退到首页。只选「TOC 摘要图」时，缺少摘要图就直接用首页。本地 HTML 快照中的明确标注也可用。图表提取限本地 PDF，最大 80 MiB，手选图表索引覆盖前 200 页。

**联网默认关闭。** 启用 Europe PMC 后，通常为屏幕内缺少本地摘要图的条目按 DOI 查询开放全文。可另选优先在线来源或允许查询出版社公开页面。无法验证 DOI、来源或摘要图标记时，沿用本地封面。手选图始终优先。

关闭「自动补全屏幕内的卡片」后，可用卡片上的 **TOC** 查询单篇，或用 **补全 TOC** 处理当前筛选结果，再点一次停止。此功能可能发送 DOI、文章或图片地址，不发送 PDF、笔记或登录凭据。

</details>

<a id="pdf"></a>

### 在正文与补充材料之间切换

| 需要 | 操作 |
| --- | --- |
| 切换附件 | 选中有多个附件的论文，在右侧 **PDF 文件** 点文件名。先看清正文和补充材料（SI）的文件名 |
| 并排核对 | 在 **BridgeFlow PDF 预览** 选择同条目附件或相邻阅读标签作为对照，分别核对图号、页码和样品条件 |
| 把文件交给其他程序 | **复制文件** 可供粘贴到文件夹。点 **…** 可打开 PDF、复制文件名或本地路径。按 Esc 收起 |
| 把批注放到页边 | 在 **PDF 阅读 → PDF 阅读器页边批注与视觉辅助** 启用批注卡片，可选左、右或两侧。双侧模式下每条只显示一次 |

<a id="lookup"></a>

## 从参考文献找回原文

**复制到幻灯片或回复信。** 选中条目，在 **BridgeFlow 引文预览** 选择 **复制参考文献** 或 **复制正文引用**。默认跟随 Zotero 的快速复制样式。复制结果为格式化文本。需要 Word 能更新的引文域时，使用[插引操作](#word)。

**从已有文献表反查。** 把参考文献粘贴到 **BridgeFlow 引文反查**。默认自动查当前文库和本机历史。唯一精确命中可能直接定位，历史或近似匹配请先核对 DOI、题名和作者。若论文已打开，可优先切回已有标签。

批量反查时每行放一条完整引文，至少两行且每行不少于 8 个字符。**选中全部命中** 只汇总经本库复核的唯一精确结果，并去掉重复项。**批量插入 Word** 还需确认。未命中时可手动打开 DOI 或 arXiv 页面，不会自动导入新条目。

<a id="核心原创功能"></a>
<a id="evidence"></a>

## 从 PDF 批注存到项目

1. 在 PDF 中右键一条已保存的高亮或下划线，选 **存为证据**，输入本库已有或新的项目名。
2. 同一窗口和文库会记住项目。下次选择 **存到 · 项目名**，或点 **切换项目并保存**。页边批注卡片上的 **＋** 也可存证，按住 Shift 点击可换项目。
3. 在快速查找输入 `> 科研工作区`，打开 **科研工作区与证据矩阵**。核对「原文快照」，把个人判断写进「我的解读」。原批注变化时可以对照新旧文字，选择更新后还需点 **保存证据**。

同一项目重复保存同一批注会打开已有记录。写入失败时可在当前窗口重试或放弃草稿。**请在关闭窗口或停用存证前处理未保存的草稿**，否则草稿会被清除。

<a id="units"></a>

### 按数值和单位找证据

例如，一篇论文报告 `1550 meV`，另一篇写 `1.55 eV`。先在 **采集与检索 → 新增记录** 填写项目、数值、单位和来源。若要定位原页，选好附件，按 PDF 文件顺序填写页码，封面算第 1 页。

在证据矩阵输入 `ReS2 1.55 eV`，或在快速查找输入 `? 1.55 eV` 并选项目。等值单位检索默认开启，搜索已记录的数值和摘录。在快速查找结果中按回车可定位，**Alt+Enter** 可复制经核对的带引文原文。

![证据矩阵示例，ReS2 1.55 eV 找到两条记录，原始单位、文件名、图号和页码保留](docs/screenshots/evidence-zh-CN.png)

示例的 3 条记录中，室温的 `1550 meV`（PL.pdf，第 4 页）和低温的 `1.55 eV`（Layers.pdf，第 6 页）都命中，`1.56 eV` 不匹配。单位相同也不能证明对应同一物理过程。比较前请回到原页，核对样品、温度、图号和实验条件。

<details>
<summary>导出给合作者时，哪些信息会带出去？</summary>

- **证据矩阵 → 导出 CSV / 导出 Markdown** 只导出当前筛选结果。默认省略个人解读、研究记录和无法可靠拆分的历史混合摘录。分享前检查「包含我的解读、研究记录及历史混合摘录」是否符合预期。
- **论点证据 / 审稿意见 → 生成 Markdown 汇总** 会按论点或意见汇总当前项目里填写了对应字段的记录，范围不受矩阵筛选限制。

</details>

<a id="word"></a>

## 在 Word 中插引与核对

在 Word 中打开目标稿件，确认 Zotero 引文可以正常更新。回到 Zotero，选中论文，在右侧 **Word 引文协同面板** 核对稿件名。多个同名文档同时打开时，先确认活动窗口。

| 操作 | 影响 |
| --- | --- |
| 引文概览 → **重新读取** | 只读对应 Word 稿件的引文域，保留当前筛选和滚动位置 |
| **立即同步 Word 状态** | 请求重新同步会话。稿件刚切换或状态滞后时，先核对当前会话 |
| 侧栏 **刷新** | 请求 Word 刷新引文与编号，可能改变稿件显示内容 |
| **插入 Word** 或拖入正文 | 在目标文档插入引文。在 Windows 上先放好光标，再拖动 Zotero 父条目。按住 Alt 开始拖动可保留原生文本拖放 |
| **断链引文找回** | 可能恢复回收站中的条目和子项、关联或新建文库条目。目标稿件在前台时还可能刷新 Word。操作前请另存副本 |

<a id="overview"></a>

### 看清稿件的引用分布

打开 **Word 引文协同面板 → 引文概览**，点期刊，再点年份。两个条件会同时应用到明细表。切换「按篇数」和「按引用次数」，再点 **复制统计表** 带走结果。

![演示稿件中选中 Physical Review B 和 2024 年，明细列出四篇论文及各自引用次数](docs/screenshots/overview.png)

演示稿件共引 40 篇、41 次。筛选后剩 4 篇、5 次，其中 1 篇出现了两次。**篇数**按不同论文计算，**次数**会重复计入同一篇论文。

<a id="cited"></a>

### 从已引文献回到批注

在快速查找输入 `> Word`，选 **为当前 Word 已引文献生成批注对比矩阵**。点批注来源回到 PDF 原页。选择 **将当前 Word 引用文献归入工作区分组** 时，只整理已打开的阅读标签，不会批量加载其他论文。

<a id="compare"></a>

## 核对主文与回复信

修回时，回复信里写了“已补充引用”，怎么确认主文确实补上了？

1. 在 Word 打开主文、回复信和需要核对的 SI，确认各文档已同步。
2. 进入 **科研工作区与证据矩阵 → 稿件核对**，确认项目并指定主文，按需选择补充材料和回复信。
3. 把必须写入主文的论文勾为 **应入主文**，点 **仅看待处理**。标记按项目保存。核对只比较所选文档中可识别的 Zotero 引文，不改写 Word。

![稿件核对示例，两篇文献仅在回复信出现，第一篇勾选了应入主文](docs/screenshots/manuscripts.png)

图中第一行和最后一行都只在回复信出现。仅第一行被标记为「应入主文」，因此只提醒这一篇。断链、延迟更新或多个条目共用 DOI 时，请回到原稿核实。

<a id="versions"></a>

### 对照同一稿件的引用版本

**两版都是 5 篇、8 处引用，文献就没变吗？** 引用总数可能掩盖了换引和次数变化。对照前先在 **设置 → Zotero BridgeFlow → Word 引用 → Word 侧栏与引文概览** 勾选 **启用引用版本对照**。默认关闭，停用后保留已存记录。

1. 展开 **Word 引文协同面板 → 引用版本对照**。核对稿件名，点 **保存同步版** 记录最近同步清单，或点 **核对 Word 后保存**。后者先只读检查引文域，逐条核对条目和次数，一致才保存。两者都不修改 Word。
2. 在同一稿件的两个修订节点分别保存并命名。选较早记录为 **基准版**，较晚记录为 **对照版**，点 **对照两版**。只改编号、顺序或样式不会算增删。
3. 如需核对项目指定的文献，另开 **优先提示从主文移除的指定文献**，对照后选择项目。该选项默认关闭，依赖工作区、科研工作区与稿件核对。

<p align="center"><img src="docs/screenshots/word-versions-zh-CN.png" width="508" alt="模拟稿件两版均为五篇八处，核对发现一篇移除、一篇新增、一篇引用次数增加"></p>

示例里有一篇从 2 次变为 0 次，另一篇从 0 次变为 1 次，还有一篇从 1 次变为 2 次。点 **应入主文** 可集中核对被移除的指定文献和需要人工确认的换引。

<details>
<summary>什么情况下不能据此判定漏引？</summary>

- 不同 Word 会话或不同稿件名不能直接对照。同名副本请人工区分。版本记录不保存完整路径，能取得原路径时只在内存中比对。
- 同步中、延迟更新或断链时先处理问题。空对照版需先确认同步状态，不能据此判断全部文献被移除。
- 空对照版、反向对照或未选项目均不判定项目遗漏。同一 DOI 对应不同条目、同一条目的 DOI 改变时，先核对两侧标识。
- 标记改变后需重新对照。两版都没有的论文，以及何时提出“应入主文”的要求，无法从两次版本记录判断。请回到[稿件核对](#compare)。

</details>

<a id="figures"></a>

## 从正文和补充材料收藏子图

在快速查找选 **正文与 SI 图号跳转**，输入 `Fig. S2`。先查已打开的同篇 PDF，确认后可继续查同一父条目下尚未打开的本地附件。多个候选时按文件名和页码选择。需要返回时，在目标标签中选 **返回图表跳转前位置**。

额外检索每次最多检查 8 份本地 PDF，每份最多 80 MiB，只查前 200 页。不会自动下载或对扫描件做 OCR。附件已替换、原文件缺失或只能回到页级位置时，先核对来源。

1. 打开 PDF 左侧 **图表目录**，点缩略图上的书签收藏整图。正文和 SI 可按父条目一起浏览，跨论文比较可放入同一专辑。
2. 在 **图表素材库** 打开大图，按 **X**。拖动四角或四边调整选区，拖动内部移动，按住 Shift 拖动可重选。
3. 按 **Enter** 保存独立 PNG，按 **Esc** 退出。原始 PDF 和整图都会保留。移出专辑也会保留素材库中的图片。

<p align="center"><img src="docs/screenshots/crop.png" width="662" alt="裁剪示例，四面板光谱图中已框选左上角的 Fig. 2a"></p>

<a id="palette"></a>

### 用光谱和散点图试配色

同时启用 **科研图像** 和 **颜色采集**，从素材库大图提取代表色，进入 **科研配色工作台**。在 OKLab 色相盘上调整颜色，用错位光谱、散点图、灰度和色觉模拟检查相邻曲线能否区分。

![科研配色工作台显示同一组颜色在模拟光谱和散点图中的效果](docs/screenshots/palette.png)

光谱校样最多预览前 6 色，散点图和导出保留整组颜色。可复制 HEX 色号、另存副本，或导出 JSON 和 PNG 色卡。图中数据仅用于检查配色。

<a id="daily"></a>

## 每日文件夹

点工具栏日历查看某天的归档。默认不会自动归档新增条目，也不会因点击日期就创建空分类。先试一篇，再决定是否在 **每日文件夹** 中启用自动归档或执行历史回填。快速查找中的「跳转到今日文件夹」会主动补建缺失的分类。

归档会在可写文库中建立真实的 Zotero 分类并加入条目，例如 `Daily Folder / 2026 / 2026-12 / 2026-12-27`。它不会为每一天复制一份 PDF。只读文库和订阅源不能写入。

<a id="modules"></a>

## 整合来源与八个模块

BridgeFlow 整合了 [TabFlow](https://github.com/groele/Zotero-TabFlow) 的标签管理、[ViewFlow](https://github.com/groele/Zotero-ViewFlow) 的检阅与反查、[CiteFlow](https://github.com/groele/Zotero-CiteFlow) 的 Word 引用追踪。八个模块可分别启停，联动入口会随相关模块开关变化。

| 模块 | 常用入口 |
| --- | --- |
| [工作区](src/domains/workspace/) | [标签、会话与快速查找](#workspace)、[项目证据](#evidence) |
| [可视化与简记](src/domains/visual-notes/) | [画廊与看板](#gallery)、阅读热图、星级、分类笔记中心、批注矩阵 |
| [检阅与反查](src/domains/inspector/) | [CSL 预览、复制和反查](#lookup) |
| [Word 引用](src/domains/word-cite/) | [插引和稿件统计](#word)、[修订版对照](#versions) |
| [每日文件夹](src/domains/daily-folder/) | [日历、日期分类和历史回填](#daily) |
| [PDF 阅读](src/domains/pdf-reader/) | [附件切换与对照](#pdf)、页边批注、批注互链、留白副本 |
| [颜色采集](src/domains/color-studio/) | [颜色采集、配色校样与导出](#palette) |
| [科研图像](src/domains/images/) | [图表目录、素材库、专辑与子图](#figures)、项目图册 |

<details>
<summary>查看三个原有插件的功能如何衔接</summary>

![按稿件归组已打开的论文，从引文反查切回阅读标签，再按已引清单查看批注](docs/module-map.svg)

</details>

<a id="storage"></a>

## 运行机制与数据保护

**插件数据、Zotero 文库、Word 稿件分别保存。** 在 **设置 → Zotero BridgeFlow → 存储维护** 查看工作目录与备份位置。默认工作目录为 Zotero 数据目录下的 `bridgeflow-cache/`。

| 内容 | 保存位置与影响 |
| --- | --- |
| 简记与评级 | 默认开启「将标签备注同步为条目简记（写入 Extra 字段）」。编辑简记可写入 `Extra`。工作区数据源不可用时也可能回退到该字段。清空本地简记不会清除已同步的文字。星级默认保存在本地，也可设置为写入 `Extra` 或星标标签 |
| 阅读状态 | 改变状态或在状态看板跨列拖动卡片，会替换 Zotero 条目的状态标签。关闭标签颜色同步仍会写入状态标签 |
| Word 引用与关键词 | 引用列显示状态。默认在当前稿件已引条目上维护 `/Citations`。可在「Word 引用 → 引用标签与维护操作」关闭。手动添加关键词也会改动条目 |
| 引文复制历史 | 默认最多 2,000 条，保留 90 天。备份时可选包含此历史，默认不包含 |
| 稿件引用版本 | 单独保存在 `citations/word-versions.json`。最多 128 版，每版最多 10,000 条，合计最多 50,000 条，并受文件长度限制。**常规快照不包含这个文件** |
| 图表与图片 | 常规快照含图表书签。原图、子图和专辑请用图表素材库独立备份。只有专辑清单无法恢复图片 |

**换电脑前**，单独备份 Zotero 文库及附件、Word 文档、BridgeFlow 数据快照和图表素材库。需要保留修订记录时，关闭 Zotero 后另存版本档案。版本文件含稿件名、会话标识、版本名、时间、条目标识、题名、DOI 与次数。删除一版不会改写文库或 Word，旧备份中仍可能有副本。

<details>
<summary>自动备份、恢复与旧版兼容</summary>

- 默认每 24 小时检查一次，内容变化时写入，保留最近 11 份自动快照。手动和恢复前副本不自动清理。Windows 默认使用 `D:\Zotero Flow\BridgeFlow`。没有 D 盘时回退到当前用户的本地目录，以设置显示为准。备份为本地明文。
- 快照包括已保存的工作区、阅读进度、简记、科研记录、评级、图表书签、批注链接、忽略的提醒和色卡。不包含 PDF、封面或其他插件的数据。超过 32 MiB 的工作区备份采用分段校验，单文件上限 128 MiB，需用 4.5.6 或更新版本恢复。
- 选中当前配置的快照，验证 SHA-256 和数据格式后确认。下次启动先保护现有数据，再恢复清单内文件。失败时尝试回滚。多模块逐项恢复时，已完成的步骤不会整体回滚。换备份目录不会自动搬迁旧文件。
- 同一文件的写入按顺序处理。遇到外部修改、读写失败或只读保护，先留存文件再检查权限与目录。不同进程共用目录没有独占锁。

</details>

<a id="recovery"></a>

### 研究记录兼容与恢复

首次写入新格式前，插件在 `reading` 目录保留 `research-data.before-capture.json`。再次迁移遇到不同快照时另存带时间戳的副本。无法验证的格式进入只读保护。恢复时同项目、同批注的快照冲突会保留本机记录并报告冲突。

回退前先关闭 Zotero，另存整个 `reading` 目录，再将所需的迁移前快照复制为 `research-data.json`。旧快照缺少升级后新增的记录，请保留新版文件。

<a id="faq"></a>

## 常见问题

| 现象 | 先检查哪里 |
| --- | --- |
| 快速查找缺少 Word 批注矩阵 | 确认稿件有可识别引文，启用工作区、Word 引用、可视化与简记、批注矩阵及快速查找中的 Word 操作，再搜 `> Word` |
| 换了一篇论文，著录提醒还在 | 上方卡片随选中条目变化，下方可能检查整篇稿件。点提醒中的题名定位。在线首发缺卷页时检查「严格定稿模式」。可按字段忽略并从「已忽略」恢复 |
| 两版引用数相同，还要检查吗 | [查看对照示例](#versions)。移除一篇再新增一篇，总数可能不变 |
| 明明在 PDF 里看过，却搜不到数值 | 检索只查项目记录。先[保存证据](#evidence)，再核对项目、单位和等值检索开关 |
| 画廊只显示首页 | 检查本地 PDF、摘要图标记和封面来源，必要时[手选封面](#gallery)。联网补全默认关闭 |
| 恢复后找不到图或稿件版本 | 核对[备份范围](#storage)，另查图表素材库备份和版本档案 |

<a id="development"></a>

## 开发与验证

源码版本 **6.0.2** · [变更日志](CHANGELOG.md) · [正式版验证范围](docs/releases/v6.0.0.md) · [提交问题](https://github.com/groele/Zotero-BridgeFlow/issues)

[内核](src/kernel/)、[共享服务](src/services/)、[业务模块](src/domains/) 和[跨模块联动](src/bridges/) 通过命令、端口和事件协作。启停模块时先断开依赖，退出时等待排队的写入完成。

本次文档修订基于正式版 6.0.0 的插件功能。

<details>
<summary>构建、测试与源码对应的安装包</summary>

需要 Node.js 22.14 或更高版本、PowerShell 7 和本机 Zotero。宿主契约检查读取 Zotero 的 `omni.ja`，完整的 Word 操作和各平台界面还需分别实测。

```powershell
npm ci
npm test
npm run build
pwsh -NoProfile -File scripts/build.ps1 -VerifyOnly
```

### 本地构建校验 (`v6.0.2`)

以下校验值仅对应本地候选包。安装正式版请使用[页面上方的链接](#installation)。

`Zotero-BridgeFlow-6.0.2.xpi` · 758,299 字节 · 19 个运行时文件

```text
SHA-256  62165B9762AD80FDF2C8040A466AE96ADF13BEBEDA7FF4C4AC20C5CC7A191265
SHA-512  1D93214B087B1FE481BB06FD81AD94EB434E0D32B062EA8927DA3B4873B69A3774476BAB9F74C921B9CC35A6E5F4866BC074ECADBB51675A1613475CF7CE550E
```

</details>

<a id="license"></a>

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
