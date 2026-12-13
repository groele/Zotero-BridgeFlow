import { tLocale } from '../../../kernel/locale.ts';
import type { WorkspaceSession } from '../types.ts';
import type { WorkspaceStateStore } from '../store/state-store.ts';

export function previewRestore(win: Window, store: WorkspaceStateStore, session: WorkspaceSession, keys: string[], merge: boolean) {
		const current = new Set(keys);
		const missing = session.openKeys.filter(key => !current.has(key));
		const extra = [...current].filter(key => !session.openKeys.includes(key));
		const changed = session.groups.filter(g => !store.state.groups.some(old => old.id === g.id && old.name === g.name && old.memberKeys.join() === g.memberKeys.join()));
		if (win.prompt) {
			const choice = win.prompt(tLocale('缺失 / 当前独有 / 分组变化 ', 'Missing / current only / changed groups ', win.document)
				+ [missing.length, extra.length, changed.length].join(' / ') + '\n' +
				tLocale('1 合并 · 2 替换布局 · 3 仅打开缺失标签', '1 Merge · 2 Replace layout · 3 Open missing only', win.document), merge ? '1' : '2');
			if (choice === '3') return missing;
			if (choice !== '1' && choice !== '2') return null;
			merge = choice === '1';
		}
		return merge;
}
