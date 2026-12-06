import { tLocale } from '../../../kernel/locale.ts';
import type { TypedEventBus } from '../../../kernel/event-bus.ts';
import type { UnifiedPrefService } from '../../../kernel/pref-service.ts';
import type { UnifiedClipboardService } from '../../../services/clipboard-service.ts';
import type { CitationBadgeInfo } from '../../../kernel/types.ts';
import type { CslFormattingEngine } from '../../../services/csl-engine.ts';
import { openAnnotationMatrixModal } from './annotation-matrix-modal.ts';
import { hubEl } from './collection-notes-ui.ts';

export function createCollectionHubMatrixButton(opts: {
	readonly doc: Document;
	readonly win: Window;
	readonly container: HTMLElement;
	readonly prefs: UnifiedPrefService;
	readonly bus?: TypedEventBus;
	readonly openItem: (id: number) => Promise<boolean>;
	readonly clipboard?: UnifiedClipboardService;
	readonly csl?: CslFormattingEngine;
	readonly getWordBadges?: () => ReadonlyMap<number, CitationBadgeInfo> | null;
	readonly statusEl: HTMLElement;
	readonly computeCurrent: () => {
		scope: { scopeTitle: string; items: readonly { id?: number }[] };
	};
}): HTMLButtonElement {
	const { doc, win, container, prefs, bus, clipboard, statusEl, computeCurrent } = opts;
	const btn = hubEl(doc, 'button');
	btn.type = 'button';
	btn.className = 'zbf-matrix-btn primary zbf-notebook-matrix-trigger';
	btn.textContent = tLocale('⊞ 文献对比矩阵', '⊞ Matrix View', doc);
	btn.title = tLocale(
		'以当前范围文献打开跨文献批注对比矩阵（支持按维度横向对照、导出与批量插引）',
		'Open cross-paper Annotation Matrix for current scope (compare, export, or cite)',
		doc,
	);
	btn.addEventListener('click', () => {
		const { scope } = computeCurrent();
		const ids = scope.items.map((it) => Number(it?.id || 0)).filter((id) => id > 0);
		if (!ids.length) {
			statusEl.textContent = tLocale('当前范围暂无可对比文献', 'No items in current scope to compare', doc);
			return;
		}
		openAnnotationMatrixModal({
			win,
			title: scope.scopeTitle,
			itemIDs: ids,
			prefs,
			bus,
			clipboard,
			csl: opts.csl,
			wordBadges: opts.getWordBadges?.(),
			openItem: opts.openItem,
			mountRoot: container,
		});
	});
	return btn;
}
