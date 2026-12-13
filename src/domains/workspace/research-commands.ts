import { openDesk } from './research/desk.ts';
import type { PluginKernel } from '../../kernel/plugin-kernel.ts';
import { tLocale } from '../../kernel/locale.ts';
import { backupCenter, restoreRevision } from './store/backup-center.ts';
import type { WorkspaceStateStore } from './store/state-store.ts';

export function researchCommands(kernel: PluginKernel, store: WorkspaceStateStore) {
	const panels = new Set<() => void>();
	function show(win: Window, search: boolean) {
		const panel = openDesk(win, kernel, store, search);
		if (!panel) return;
		panels.add(panel.close);
		panel.signal.addEventListener('abort', () => panels.delete(panel.close), { once: true });
	}
	const unwatch = kernel.prefs.observeKeys([
		'workspace.research.enable','workspace.research.search','workspace.research.views','workspace.research.export',
		'workspace.research.resume','workspace.research.compare','workspace.research.audit','workspace.research.claims','workspace.research.review',
	], () => { for (const close of panels) close(); });
	const unregister = kernel.commands.register({
		id: 'workspace.research', owner: 'workspace', priority: 65,
		build: (win, doc) => {
			function command(key: string, zh: string, en: string, run: () => unknown) {
				return { id: 'cmd:research-' + key, title: '> ' + tLocale(zh, en, doc),
					subtitle: tLocale('科研工作区','Research workspace',doc), badge: 'BridgeFlow', keywords: zh + ' ' + en,
					action: () => { void Promise.resolve().then(run).catch(error => win.alert(String(error))); } };
			}
			const enabled = kernel.prefs.get('workspace.research.enable');
			const backup = kernel.prefs.get('workspace.localBackup');
			return [
				enabled && command('desk','科研工作区与证据矩阵','Research workspace and evidence matrix', () => show(win,false)),
				enabled && kernel.prefs.get('workspace.research.search') && command('search','全库批注与简记检索','Search library annotations and notes', () => show(win,true)),
				backup && command('backup','备份工作区、阅读、简记、评级与科研记录','Back up workspace, reading, notes, ratings and research', () => backupCenter(win,store,false)),
				backup && command('restore','验证或恢复本机备份','Verify or restore local backup', () => backupCenter(win,store,true)),
				kernel.prefs.get('workspace.noteHistory') && command('history','查看选中文献的简记历史','Note history for selected item', () => restoreRevision(win,store)),
			].filter((entry): entry is Exclude<typeof entry,false> => Boolean(entry));
		},
	});
	return () => {
		unwatch();
		unregister();
		for (const close of panels.values()) close();
		panels.clear();
	};
}
