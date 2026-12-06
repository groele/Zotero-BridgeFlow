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

export function createHubScopeBar(opts: {
	readonly doc: Document;
	readonly zh: boolean;
	readonly onSelect: (mode: 'collection' | 'selected' | 'tabs' | 'word' | 'group') => void;
}): {
	readonly scopeSeg: HTMLElement;
	readonly syncButtons: (active: string, ctx?: { readonly wordCitedIDs?: readonly number[]; readonly activeGroup?: { readonly itemIDs: readonly number[] } | null }) => void;
} {
	const { doc, zh, onSelect } = opts;
	const scopeSeg = hubEl(doc, 'div');
	scopeSeg.className = 'zbf-notebook-seg';
	const defs: ReadonlyArray<readonly ['collection' | 'selected' | 'tabs' | 'group' | 'word', string]> = [
		['collection', zh ? '当前分类/视图' : 'Current View'],
		['selected', zh ? '已选文献' : 'Selected'],
		['tabs', zh ? '已开标签' : 'Open Tabs'],
		['group', zh ? '当前分组' : 'Active Group'],
		['word', zh ? 'Word 已引' : 'Word Cited'],
	];
	const btns = new Map<string, HTMLButtonElement>();
	for (const [mode, label] of defs) {
		const b = hubEl(doc, 'button');
		b.type = 'button';
		b.className = 'zbf-notebook-seg-btn';
		b.textContent = label;
		b.addEventListener('click', () => onSelect(mode));
		btns.set(mode, b);
		scopeSeg.appendChild(b);
	}
	const syncButtons = (active: string, ctx?: { readonly wordCitedIDs?: readonly number[]; readonly activeGroup?: { readonly itemIDs: readonly number[] } | null }) => {
		const showGroup = Boolean(ctx?.activeGroup?.itemIDs.length) || active === 'group';
		const showWord = Boolean(ctx?.wordCitedIDs?.length) || active === 'word';
		for (const [m, b] of btns) {
			if (m === 'group') b.style.display = showGroup ? '' : 'none';
			if (m === 'word') b.style.display = showWord ? '' : 'none';
			b.setAttribute('data-active', String(m === active));
		}
	};
	return { scopeSeg, syncButtons };
}

export function bindHubExternalSync(opts: {
	readonly doc: Document;
	readonly dialog: HTMLElement;
	readonly bus?: TypedEventBus;
	readonly onInvalidate: () => void;
	readonly onRender: () => void;
}): () => void {
	const { doc, dialog, bus, onInvalidate, onRender } = opts;
	let timer: ReturnType<typeof setTimeout> | null = null;
	let pending = false;
	const isEditing = () => {
		const active = doc.activeElement as HTMLElement | null;
		return Boolean(active && active.classList?.contains('zbf-notebook-brief-input') && dialog.contains(active));
	};
	const schedule = () => {
		onInvalidate();
		if (isEditing()) { pending = true; return; }
		if (timer !== null) clearTimeout(timer);
		timer = setTimeout(() => {
			timer = null;
			if (!dialog.isConnected) return;
			if (isEditing()) { pending = true; return; }
			onRender();
		}, 120);
	};
	const onFocusOut = () => {
		if (!pending) return;
		setTimeout(() => {
			if (pending && dialog.isConnected && !isEditing()) { pending = false; onRender(); }
		}, 40);
	};
	dialog.addEventListener('focusout', onFocusOut);
	const unsubs: Array<() => void> = [];
	if (bus) {
		unsubs.push(bus.on('citation:snapshot-updated', schedule));
		unsubs.push(bus.on('workspace:groups-updated', schedule));
		unsubs.push(bus.on('notifier:event', (ev) => {
			if (ev.type === 'item' || ev.type === 'collection' || ev.type === 'tab') schedule();
		}));
	}
	return () => {
		if (timer !== null) { clearTimeout(timer); timer = null; }
		for (const u of unsubs) u();
		dialog.removeEventListener('focusout', onFocusOut);
	};
}
