import { tLocale } from '../../../kernel/locale.ts';
import type { WorkspaceSpotlightEngine } from './spotlight-engine.ts';

export function spotlightPlaceholder(engine: WorkspaceSpotlightEngine, win: Window) {
	const t = (zh: string, en: string) => tLocale(zh, en, win.document);
	const entries = [t('查找标签', 'Tabs')];
	if (engine.evidence?.enabled()) entries.push(t('? 项目证据', '? Evidence'));
	if (engine.libraryTabsEnabled?.(win)) entries.push(t('/ 文库页', '/ Library'));
	entries.push(t('@ 批注', '@ Annotations'), t('# 标签', '# Tags'), t('> 命令', '> Commands'));
	return entries.join(' · ');
}

export function spotlightPanelText(engine: WorkspaceSpotlightEngine, win: Window, raw: string) {
	const t = (zh: string, en: string) => tLocale(zh, en, win.document);
	const evidence = engine.evidence?.view(raw, win);
	if (evidence) return { ...evidence, evidence: true };
	const query = raw.trim();
	const compare = query.startsWith('//') && engine.canCompare?.(win);
	const libraries = compare || (query.startsWith('/') && engine.libraryTabsEnabled?.(win));
	const footer = compare ? t('↑↓ 选择对照页　 Enter 对比　 Esc 关闭', '↑↓ Select　 Enter Compare　 Esc Close')
		: libraries ? engine.canCompare?.(win) ? t('↑↓ 选择　 Enter 切换文库页　 // 对比两页', '↑↓ Select　 Enter Switch tab　 // Compare')
			: t('↑↓ 选择　 Enter 切换文库页　 Esc 关闭', '↑↓ Select　 Enter Switch tab　 Esc Close')
			: t('↑↓ 选择　 Enter 打开　 Ctrl+Enter 插引　 Alt+Enter 复制', '↑↓ Select　 Enter Open　 Ctrl+Enter Cite　 Alt+Enter Copy');
	const empty = compare ? t('没有匹配的已加载文库页。请先打开另一结果页。', 'No matching loaded tab. Open another library tab first.')
		: query ? t('没有匹配项。搜索整库请使用 Zotero 主文库搜索框。', 'No matches. Use the library search to search all items.')
			: t('当前没有打开的阅读标签。输入分组、会话名称，或输入 > 查看命令。', 'No open reader tabs. Search groups or sessions, or type > for commands.');
	const title = compare ? t('选择对照页', 'Compare with') : libraries ? t('文库标签页', 'Library tabs') : '';
	return { title, footer, empty, evidence: false };
}
