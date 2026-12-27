import type { FigureLibrarySeed } from '../../kernel/domain-ports.ts';
import { tLocale } from '../../kernel/locale.ts';
import type { PluginKernel } from '../../kernel/plugin-kernel.ts';
import type { Evidence } from './store/research-data.ts';
import { evidenceCapture } from './research/evidence-capture.ts';
import { openDesk } from './research/desk.ts';
import { backupCenter, restoreRevision } from './store/backup-center.ts';
import type { WorkspaceStateStore } from './store/state-store.ts';

interface OpenDeskHandle {
	close(): void;
	signal: AbortSignal;
	openSeed(seed?: FigureLibrarySeed): void;
	openEvidence(row: Evidence): void;
}

export function createResearchController(kernel: PluginKernel, store: WorkspaceStateStore) {
	const panels = new Map<Window, OpenDeskHandle>();
	const capture = evidenceCapture(kernel, store, (win, row) => {
		if (showDesk(win, false)) panels.get(win)?.openEvidence(row);
	});

	function showDesk(win: Window, search: boolean, figures = false, seed?: FigureLibrarySeed): boolean {
		const existing = panels.get(win);
		if (existing) {
			if (figures || seed) existing.openSeed(seed);
			return true;
		}
		const panel = openDesk(win, kernel, store, search, figures, seed, () => (
			Boolean(kernel.ports?.get?.('images')?.openFigureLibrary(win))
		));
		if (!panel) return false;
		panels.set(win, panel);
		panel.signal.addEventListener('abort', () => {
			if (panels.get(win) === panel) panels.delete(win);
		}, { once: true });
		return true;
	}

	function openResearchDesk(win: Window | null | undefined, seed?: FigureLibrarySeed): boolean {
		if (!win || !kernel.prefs.get('workspace.research.enable')) return false;
		return showDesk(win, false, false, seed);
	}

	function closeWindow(win: Window): void {
		capture.closeWindow(win);
		const desk = panels.get(win);
		if (desk) {
			panels.delete(win);
			desk.close();
		}
	}

	const stopCapture = kernel.prefs.observeKeys([
		'workspace.research.enable', 'workspace.research.capture', 'modules.workspace.enable', 'modules.pdfReader.enable',
	], capture.reset);

	const unwatch = kernel.prefs.observeKeys([
		'workspace.research.enable', 'workspace.research.search', 'workspace.research.views', 'workspace.research.export',
		'workspace.research.figures', 'workspace.research.resume', 'workspace.research.compare', 'workspace.research.audit',
		'workspace.research.matchUnits', 'workspace.research.manuscripts', 'workspace.research.claims', 'workspace.research.review',
	], () => {
		for (const panel of [...panels.values()]) panel.close();
	});

	const unregister = kernel.commands.register({
		id: 'workspace.research', owner: 'workspace', priority: 65,
		build: (win, doc) => {
			function command(key: string, zh: string, en: string, run: () => unknown) {
				return {
					id: 'cmd:research-' + key, title: '> ' + tLocale(zh, en, doc),
					subtitle: tLocale('科研工作区', 'Research workspace', doc), badge: 'BridgeFlow', keywords: zh + ' ' + en,
					action: () => { void Promise.resolve().then(run).catch((error) => win.alert(String(error))); },
				};
			}
			const enabled = kernel.prefs.get('workspace.research.enable');
			const backup = kernel.prefs.get('workspace.localBackup');
			return [
				enabled && command('desk', '科研工作区与证据矩阵', 'Research workspace and evidence matrix', () => showDesk(win, false)),
				enabled && kernel.prefs.get('workspace.research.search') && command('search', '全库批注与简记检索', 'Search library annotations and notes', () => showDesk(win, true)),
				backup && command('backup', '备份工作区、阅读、简记、评级与科研记录', 'Back up workspace, reading, notes, ratings and research', () => backupCenter(win, store, false)),
				backup && command('restore', '验证或恢复本机备份', 'Verify or restore local backup', () => backupCenter(win, store, true)),
				kernel.prefs.get('workspace.noteHistory') && command('history', '查看选中文献的简记历史', 'Note history for selected item', () => restoreRevision(win, store)),
			].filter((entry): entry is Exclude<typeof entry, false> => Boolean(entry));
		},
	});
	return {
		openResearchDesk,
		captureAnnotation: capture.captureAnnotation,
		getEvidenceProject: capture.getEvidenceProject,
		closeWindow,
		dispose: () => {
			stopCapture();
			capture.dispose();
			unwatch();
			unregister();
			for (const panel of [...panels.values()]) panel.close();
			panels.clear();
		},
	};
}

export function researchCommands(kernel: PluginKernel, store: WorkspaceStateStore) {
	return createResearchController(kernel, store).dispose;
}
