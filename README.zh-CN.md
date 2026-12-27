# Zotero BridgeFlow 中文速查

**[下载正式版 6.0.0](https://github.com/groele/Zotero-BridgeFlow/releases/download/v6.0.0/Zotero-BridgeFlow-6.0.0.xpi)** · [安装与校验](README.md#installation) · [完整图文指南](README.md) · [English](README.en.md)

在 Zotero 选择 **工具 → 插件 → 齿轮 → 从文件安装插件**，打开下载的 `.xpi`。到 **设置 → Zotero BridgeFlow → 总览** 确认所需模块已开启。

> 先试一篇有 PDF 的条目。右侧「BridgeFlow 引文预览」复制参考文献，再粘贴到「BridgeFlow 引文反查」，核对题名和作者，打开匹配的论文。

<a id="find"></a>

## 快速查找

按 **Ctrl+P**，macOS 用 **Cmd+P**。选择结果时按回车。

| 输入 | 用途 |
| --- | --- |
| `>` 或 `>recent` | [找命令或最近关闭的标签](README.md#workspace) |
| `> 画廊` | [按封面找论文，切换看板](README.md#gallery) |
| `@` 加关键词 | [查当前窗口已打开论文的批注与简记](README.md#workspace) |
| `> 科研工作区` | [打开项目和证据矩阵](README.md#evidence) |
| `? 1.55 eV` 或 `??` | [查已录入的等值数据或切换项目](README.md#units) |
| `> Word` | [将已打开的被引论文归组，或对照批注](README.md#cited) |

<a id="read"></a>

## 阅读与存证

- **同篇切换附件** 右侧 [PDF 文件](README.md#pdf) 点文件名。并排核对时，在「BridgeFlow PDF 预览」选对照附件。
- **查补充材料** 在快速查找选 [正文与 SI 图号跳转](README.md#figures)，输入 `Fig. S2`。未打开的同篇本地 PDF 需确认后才检查。
- **保留证据** 右键已保存的高亮或下划线，选 [存为证据](README.md#evidence)。把个人判断写到「我的解读」，复核时点「定位」回原页。
- **收藏子图** 从「图表目录」收藏整图，在 [图表素材库](README.md#figures) 打开大图，按 X 裁剪、Enter 保存、Esc 退出。配色见[科研配色工作台](README.md#palette)。
- **按天找论文** 打开工具栏日历，查看[每日文件夹](README.md#daily)。自动归档新增条目默认关闭。

<a id="cite"></a>

## 写作与修回

| 目的 | 选这个操作 |
| --- | --- |
| 幻灯片或邮件 | [复制参考文献或正文引用](README.md#lookup)，得到格式化文本 |
| Word 可更新引文 | [插入 Word](README.md#word)。仅 Windows 可拖入正文。先确认活动稿件和光标 |
| 只读检查引用分布 | [引文概览 → 重新读取](README.md#overview)。侧栏「刷新」可能更新 Word 引文和编号 |
| 回复信承诺补引 | [稿件核对](README.md#compare)选主文与回复信，标记「应入主文」后看待处理项 |
| 检查修订中的换引 | 在「Word 引用」开启[引用版本对照](README.md#versions)，同一会话同一稿件保存两版，按时间先后对照 |

<a id="protect"></a>

## 哪些内容需要另外保留？

简记默认可写入 `Extra`，Word 引用标签可写入 `/Citations`，状态看板跨列拖动会改标签，按日归档会创建 Zotero 分类。在线补全图文摘要默认关闭。

迁移前分别保留 **Zotero 文库与附件、Word 稿件、BridgeFlow 快照和图表素材库备份**。若保存过稿件版本，关闭 Zotero 后另存 `citations/word-versions.json`。快照中可选的引文复制历史不包含此文件。

[联网与备份](README.md#storage) · [常见问题](README.md#faq) · [反馈问题](https://github.com/groele/Zotero-BridgeFlow/issues) · [插件版本 **6.0.0** · 文档修订 **6.0.2**](README.md#development)
