# Zotero BridgeFlow 仓库工程规范

本仓库遵循根目录 [AGENTS.md](../../AGENTS.md) 的全部长期工程铁律，并补充以下项目级约束：

1. **品牌与兼容边界**：
   - 显示名称：`Zotero BridgeFlow`（中文名：桥引）；仓库名：`Zotero-BridgeFlow`；扩展 ID：`bridgeflow@groele`；首选项前缀：`extensions.zotero.bridgeflow.`；宿主门面：`Zotero.zoterobridgeflow`；CSS/DOM/FTL 前缀：`zbf-`。
   - 宿主兼容范围锁定为 Zotero `10.0` ~ `12.*`（Gecko 153+ / Firefox 140+）。
2. **五层微内核与子域模块化结构（禁止越层依赖）**：
   - 依赖流向严格单向：`bootstrap.js` ➔ `src/kernel/`（含 `CommandRegistry`、`DomainPortRegistry`、Bridge `requires` 生命周期联动）➔ `src/services/`（含 `src/services/host/` 宿主防腐层与能力探针、`shared-reading-notes.ts` 共享门面）➔ `src/domains/` ➔ `src/bridges/`（设置页 `src/preferences.ts` + `src/prefs/` 仅依赖 `src/kernel/` 与 `src/services/`）。
   - **严禁 `src/domains/workspace/`、`src/domains/visual-notes/`、`src/domains/inspector/`、`src/domains/word-cite/`、`src/domains/daily-folder/`、`src/domains/pdf-reader/`、`src/domains/color-studio/` 之间互相直接 `import`**；跨领域协作优先使用 `kernel.ports` 强类型窄契约与 `kernel.commands` 自注册命令，单向事实广播使用 `TypedEventBus`，`src/bridges/` 禁止穿透子域内部 `.store.` / `.tracker.`。
   - **宿主私有 API 防腐围栏**：新增 Zotero 宿主 `runtime.patch` 必须收口至 `src/services/host/`（或既定 Word COM 集成层 `src/domains/word-cite/ipc/`），并通过 `npm run smoke:host` 对真实本机 Zotero `omni.ja` 执行契约核验。
   - **子域内部按职责清晰分包**：
     - `src/prefs/`：`color-editor.ts`、`dependencies.ts`、`helpers.ts`（入口 `src/preferences.ts`）
     - `src/domains/workspace/`：`store/`（状态与独立磁盘缓存）、`tabs/`（标签投影/关闭/右键菜单）、`topbar/`（水平栏/固定条/Hub 弹窗）、`sidebar/`（侧边栏/批量操作/悬停预览卡）、`reader/`（相邻阅读器/计时/附件切换交接）、`spotlight/`（全局命令面板）、`styles/`（样式定义），域根保留 `module.ts`、`workspace-ui.ts` 等门面文件。
     - `src/domains/visual-notes/`：`columns/`（文库列/状态评级/题名热力图）、`gallery/`（画廊网格与看板虚拟滚动）、`hub/`（分类笔记中心与对比矩阵）、`reader/`（选词弹窗颜色语义标签/批注合并/条目简记），域根保留 `module.ts`、`visual-notes-prefs.ts`、`data-source.ts` 等门面文件。
     - `src/domains/inspector/`：`csl-preview/`、`lookup/`，域根保留 `module.ts`。
     - `src/domains/pdf-reader/`：`preview/`（侧栏 PDF 预览、同条目/相邻标签对照、PDF 文件夹定位、证据页渲染）、`switcher/`（阅读器多版本附件切换器）、`annotation-tools.ts`、`margin-controller.ts`、`figure-inspector-controller.ts`、`citation-preview-controller.ts`，域根保留 `module.ts`。
     - `src/domains/color-studio/`：科研插图取色与配色工作台，域根保留 `module.ts`。
     - `src/domains/word-cite/`：`ipc/`、`orphan/`、`governance/`，域根保留 `module.ts`、`word-cite-bus.ts`。
     - `src/domains/daily-folder/`：`calendar-popup.ts`、`calendar-grid.ts`、`calendar-styles.ts`、`collection-tree.ts`、`daily-bridges.ts`、`daily-digest.ts`、`date-context-menu.ts`，域根保留 `module.ts`。
3. **构建与源码唯一权威**：
   - 唯一可编辑源码目录为 `src/`（严格 TypeScript + ES Modules），禁止手改编译产物 `zoterobridgeflow.js` 与 `zoterobridgeflow_prefs.js`。
   - 打包配置豁免说明：为控制多子系统插件包体大小（受 `tests/bundle-optimization-v091.test.mjs` 约束），`scripts/build-source.mjs` 保持 `minifyIdentifiers: false`（保留完整类/方法名与堆栈可读性）并启用 `minifyWhitespace: true` 与内联 CSS 无损压缩。
   - 任何单文件不得超过 `360` 行；执行 `npm test` 必须同时通过 `tsc --noEmit`、esbuild 打包、架构守卫 (`scripts/architecture-guard.mjs`)、语法校验与全部单元测试。
4. **设置面板与本地化规范**：
   - 按用户最新明确指令，设置页回归 **v0.2 简练视觉风格与底边线横向标签页**（`.zbf-tabs` / `.zbf-tab-btn`，`总览` / `工作区` / `可视化与简记` / `检阅与反查` / `Word 引用` / `每日文件夹` / `存储维护`），总览页采用简练复选框式「启用模块」卡片、各子系统停用横幅与一键恢复、Word 引用面板统一归入「Word 引用」标签页，并支持点击色块直接可视化编辑 8 色语义标签而无需手写 JSON；严格遵守 40px 黄金对齐基准线（16px / 24px / 40px）与 Fluent `data-l10n-id` 全本地化（`zh-CN` / `en-US` 100% 对称，零硬编码中文）。
5. **独立运行与数据契约**：
   - BridgeFlow 使用自己的偏好命名空间与工作区格式。工作区持久化和 JSON 导入以同一份运行时 schema 为准，类型从 schema 推导。
   - 用户管理其他插件的启停。新功能直接基于当前 Zotero API 与 BridgeFlow 原生模型开发。
6. **版本递增铁律**：
   - **每次修改必须更新版本号**：每轮代码、样式或功能修改完成时，必须同步递增语义化版本号（如 `0.3.5` → `0.3.6`）并保证 `package.json`、`manifest.json`、`update.json`、`package-lock.json`、`scripts/architecture-baseline.json`、`prefs.xhtml`、`README.md` 及重新打包产物 100% 对齐。
7. **每日文件夹（Daily Folder）固定框架与幂等归档规范**：
   - **唯一固定四级框架**：取消多层级切换与自由日期格式分叉，全系固定采用唯一标准四级 ISO 时间树：`Daily Folder / YYYY / YYYY-MM / YYYY-MM-DD`（例如 `Daily Folder / 2026 / 2026-12 / 2026-12-09`）。固定采用该框架的理由：① 四级深度在 Zotero 左侧栏平衡了每年最多 12 个月、每月最多 31 天的可读性；② 月份（`YYYY-MM`）与日期（`YYYY-MM-DD`）均采用标准 ISO 8601 自包含前缀，按字典序即天然时间正序，且脱离父目录后依然可辨识所属年月；③ 单一固定结构彻底消除切换层级或日期格式造成的目录分裂与扫描漏判。
   - **单节点唯一性与并发幂等铁律**：同一 `(libraryID, parentID, normalizedName)` 在数据库中有且仅允许存在 `1` 个分类节点（名称统一 `.trim()` 规范化）。任何建夹路径必须通过并发去重锁（`inFlightCollections`）与按库/日期串行队列执行；禁止向只读群组库、RSS 订阅源（`feed`）或跨库条目写入分类。
   - **历史重复节点收敛与无损合并原则**：若文库中已存在历史遗留的同名同父级重复分类（如两个 `2026-12-01`），读取与写入必须稳定收敛到同一个主节点，并提供无损合并清理能力（将重复节点内条目迁移至主节点后再删除空壳，严禁直接删除非空分类）。
   - **历史扫描兼容**：在固定新创建路径为 `YYYY / YYYY-MM / YYYY-MM-DD` 的同时，日历热力扫描器保持对根目录下既有合法 `YYYY-MM-DD` 日期叶节点的只读兼容识别。
