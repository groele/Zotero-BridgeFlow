import { isChineseLocale } from '../../../kernel/locale.ts';
import { openHubPage } from './hub-page.ts';
import type { TypedEventBus } from '../../../kernel/event-bus.ts';
import type { UnifiedPrefService } from '../../../kernel/pref-service.ts';
import type { UnifiedClipboardService } from '../../../services/clipboard-service.ts';
import type { CitationBadgeInfo } from '../../../kernel/types.ts';
import type { CslFormattingEngine } from '../../../services/csl-engine.ts';
import type { HubScopeContext, HubScopeMode } from '../../../services/collection-notes.ts';
import { getAnnotationLinkIndex } from '../../../services/annotations/annotation-link-index.ts';
import { summarizeAnnotationEvidence } from '../../../services/annotations/evidence-chain-summary.ts';
import { createHubScopeMemo } from './hub-cache.ts';
import { ensureMatrixStyles, extractQueryTerms } from './annotation-matrix-ui.ts';
import { createCollectionHubMatrixButton } from './collection-notes-actions.ts';
import {
	matchesEvidenceRelation,
	renderHubRelationFilterBar,
	type HubRelationFilter,
} from './collection-notes-inline.ts';
import {
	ensureCollectionHubStyles,
	hubEl,
	renderHubAnnotationsList,
	renderHubNotesList,
} from './collection-notes-ui.ts';
import { createGallerySvgIcon } from '../gallery/gallery-icons.ts';
import { readItemRemarkWithFallback, type VisualNotesDataSource } from '../data-source.ts';

interface HubOptions {
	win: Window;
	prefs: UnifiedPrefService;
	bus?: TypedEventBus;
	openItem: (id: number) => Promise<boolean>;
	clipboard?: UnifiedClipboardService;
	csl?: CslFormattingEngine;
	dataSource?: VisualNotesDataSource;
	getScopeContext?: () => HubScopeContext | undefined;
	getWordBadges?: () => ReadonlyMap<number, CitationBadgeInfo> | null;
	onCiteWord?: (itemID: number) => void;
	initialTab?: 'annotations' | 'notes';
	initialScope?: HubScopeMode;
	onRemarkMutated?: () => void;
}

export function openCollectionNotesHubModal(options: HubOptions): void {
	const zh = isChineseLocale(options.win.document);
	openHubPage(options.win, Boolean(options.prefs.get('visualNotes.collectionHub.separateWindow')),
		zh ? '文献笔记与标注中心' : 'Notes & Annotations', (container, close) => renderHub(options, container, close));
}

function renderHub(options: HubOptions, container: HTMLElement, close: () => void): (() => void) | void {
	const doc = container.ownerDocument;
	if (!doc) return;
	ensureMatrixStyles(doc);
	ensureCollectionHubStyles(doc);

	const zh = isChineseLocale(doc);
	let activeTab: 'annotations' | 'notes' = options.initialTab || 'annotations';
	let activeScope: HubScopeMode = options.initialScope || 'collection';
	let activeColor = '';
	const selection = { itemID: 0 };
	let ignoreFigTable = Boolean(options.prefs.get('visualNotes.collectionHub.ignoreFigureTable'));
	let preferComment = Boolean(options.prefs.get('visualNotes.collectionHub.preferCommentOverQuote'));
	let linkedOnly = false;
	let activeRelation: HubRelationFilter = '';

	const backdrop = hubEl(doc, 'div');
	backdrop.id = 'zbf-notebook-backdrop';
	backdrop.className = 'zbf-notebook-backdrop';
	const dialog = hubEl(doc, 'div');
	dialog.className = 'zbf-notebook-dialog';

	const topRow = hubEl(doc, 'div');
	topRow.className = 'zbf-notebook-top';
	const titleWrap = hubEl(doc, 'div');
	titleWrap.className = 'zbf-notebook-title-wrap';
	const titleEl = hubEl(doc, 'div');
	titleEl.className = 'zbf-notebook-title';

	const tabSeg = hubEl(doc, 'div');
	tabSeg.className = 'zbf-notebook-seg';
	const btnTabAnn = hubEl(doc, 'button');
	btnTabAnn.type = 'button';
	btnTabAnn.className = 'zbf-notebook-seg-btn';
	const btnTabNotes = hubEl(doc, 'button');
	btnTabNotes.type = 'button';
	btnTabNotes.className = 'zbf-notebook-seg-btn';
	tabSeg.append(btnTabAnn, btnTabNotes);

	const scopeSeg = hubEl(doc, 'div');
	scopeSeg.className = 'zbf-notebook-seg';
	const initialCtx = options.getScopeContext?.();
	const scopeDefs: Array<[HubScopeMode, string]> = [
		['collection', zh ? '当前分类/视图' : 'Current View'],
		['selected', zh ? '已选文献' : 'Selected'],
		['tabs', zh ? '已开标签' : 'Open Tabs'],
		...(initialCtx?.activeGroup?.itemIDs.length ? [['group', zh ? '当前分组' : 'Active Group'] as [HubScopeMode, string]] : []),
		...(initialCtx?.wordCitedIDs?.length ? [['word', zh ? 'Word 已引' : 'Word Cited'] as [HubScopeMode, string]] : []),
	];
	const scopeBtns = new Map<HubScopeMode, HTMLButtonElement>();
	for (const [mode, label] of scopeDefs) {
		const b = hubEl(doc, 'button');
		b.type = 'button';
		b.className = 'zbf-notebook-seg-btn';
		b.textContent = label;
		b.addEventListener('click', () => { activeScope = mode; activeColor = ''; scopeMemo.invalidate(); renderAll(); });
		scopeBtns.set(mode, b);
		scopeSeg.appendChild(b);
	}

	const statusEl = hubEl(doc, 'span');
	statusEl.className = 'zbf-matrix-status';

	const scopeMemo = createHubScopeMemo({
		win: options.win,
		zh,
		getColorJson: () => options.prefs.get('inspector.annotations.colorLabels'),
		getBriefNote: (it) => readItemRemarkWithFallback(it, options.dataSource),
		getScopeContext: options.getScopeContext,
	});
	let latestScope = scopeMemo.compute(activeScope, '', '', ignoreFigTable).scope;
	const computeCurrent = () => {
		const res = scopeMemo.compute(activeScope, searchInput.value, activeColor, ignoreFigTable);
		latestScope = res.scope;
		return { scope: res.scope, annData: res.annData, notesData: res.notesData };
	};

	const matrixBtn = createCollectionHubMatrixButton({
		doc, win: options.win, container, prefs: options.prefs, bus: options.bus,
		openItem: options.openItem, clipboard: options.clipboard, csl: options.csl,
		getWordBadges: options.getWordBadges, statusEl, computeCurrent,
	});
	const closeBtn = hubEl(doc, 'button');
	closeBtn.type = 'button';
	closeBtn.className = 'zbf-matrix-close';
	closeBtn.textContent = '✕';
	titleWrap.append(titleEl, tabSeg);
	const rightTop = hubEl(doc, 'div');
	rightTop.className = 'zbf-notebook-title-wrap';
	rightTop.append(scopeSeg, matrixBtn, closeBtn);
	topRow.append(titleWrap, rightTop);

	const toolbar = hubEl(doc, 'div');
	toolbar.className = 'zbf-notebook-toolbar';
	const searchWrap = hubEl(doc, 'div');
	searchWrap.className = 'zbf-nb-search-wrap';
	const searchIcon = hubEl(doc, 'span');
	searchIcon.className = 'zbf-nb-search-icon';
	searchIcon.appendChild(createGallerySvgIcon(doc, 'search', 13));
	const searchInput = hubEl(doc, 'input');
	searchInput.type = 'text';
	searchInput.className = 'zbf-notebook-search';
	searchInput.placeholder = zh ? '搜索标题、原文或评注…' : 'Filter (supports A && B || C)...';
	const clearSearchBtn = hubEl(doc, 'button');
	clearSearchBtn.type = 'button';
	clearSearchBtn.className = 'zbf-nb-search-clear';
	clearSearchBtn.textContent = '×';
	clearSearchBtn.title = zh ? '清空搜索' : 'Clear search';
	searchWrap.append(searchIcon, searchInput, clearSearchBtn);

	const togglesWrap = hubEl(doc, 'div');
	togglesWrap.className = 'zbf-notebook-toggles';
	const makeCheck = (label: string, initial: boolean, onChange: (checked: boolean) => void) => {
		const lbl = hubEl(doc, 'label');
		lbl.className = 'zbf-notebook-check';
		const cb = hubEl(doc, 'input');
		cb.type = 'checkbox';
		cb.checked = initial;
		cb.addEventListener('change', () => onChange(cb.checked));
		const txt = hubEl(doc, 'span');
		txt.textContent = label;
		lbl.append(cb, txt);
		return lbl;
	};
	togglesWrap.append(
		makeCheck(zh ? '忽略图/表标注' : 'Ignore Fig/Table', ignoreFigTable, (v) => {
			ignoreFigTable = v; options.prefs.set('visualNotes.collectionHub.ignoreFigureTable', v); renderAll();
		}),
		makeCheck(zh ? '有评注时仅显示评注' : 'Prefer comment', preferComment, (v) => {
			preferComment = v; options.prefs.set('visualNotes.collectionHub.preferCommentOverQuote', v); renderAll();
		}),
		makeCheck(zh ? '仅看含互链批注' : 'Linked only', linkedOnly, (v) => {
			linkedOnly = v; renderAll();
		}),
	);

	const chipsBar = hubEl(doc, 'div');
	chipsBar.className = 'zbf-notebook-chips';
	toolbar.append(searchWrap, chipsBar, togglesWrap);
	const scroll = hubEl(doc, 'div');
	scroll.className = 'zbf-notebook-scroll';

	let searchTimer: ReturnType<typeof setTimeout> | null = null;
	let composing = false;
	const cleanup = () => {
		if (searchTimer !== null) { clearTimeout(searchTimer); searchTimer = null; }
		doc.removeEventListener?.('keydown', onDocKey, true);
	};
	const safeClose = () => { cleanup(); close(); };
	const scheduleRender = () => {
		if (searchTimer !== null) clearTimeout(searchTimer);
		searchTimer = setTimeout(() => { searchTimer = null; renderAll(); }, 100);
	};
	const onDocKey = (ev: KeyboardEvent) => {
		if (ev.key === 'Escape' && !doc.getElementById('zbf-matrix-backdrop')) { ev.preventDefault?.(); safeClose(); }
	};
	closeBtn.addEventListener('click', safeClose);
	doc.addEventListener?.('keydown', onDocKey, true);

	btnTabAnn.addEventListener('click', () => { activeTab = 'annotations'; renderAll(); });
	btnTabNotes.addEventListener('click', () => { activeTab = 'notes'; renderAll(); });
	const syncClearBtn = () => { clearSearchBtn.style.display = searchInput.value ? 'inline-flex' : 'none'; };
	clearSearchBtn.addEventListener('click', () => {
		searchInput.value = '';
		syncClearBtn();
		if (searchTimer !== null) { clearTimeout(searchTimer); searchTimer = null; }
		renderAll();
		searchInput.focus?.();
	});
	searchInput.addEventListener('compositionstart', () => { composing = true; });
	searchInput.addEventListener('compositionend', () => { composing = false; syncClearBtn(); scheduleRender(); });
	searchInput.addEventListener('input', () => { syncClearBtn(); if (!composing) scheduleRender(); });
	syncClearBtn();

	const renderAll = () => {
		const { annData, notesData } = computeCurrent();
		const linkIndex = getAnnotationLinkIndex();
		const visibleAnnotations = linkedOnly
			? annData.annotations.filter((ann) => matchesEvidenceRelation(summarizeAnnotationEvidence(ann.comment, ann.annotationKey, linkIndex), activeRelation))
			: annData.annotations;
		btnTabAnn.setAttribute('data-active', String(activeTab === 'annotations'));
		btnTabNotes.setAttribute('data-active', String(activeTab === 'notes'));
		btnTabAnn.textContent = zh ? `标注汇总 (${visibleAnnotations.length})` : `Annotations (${visibleAnnotations.length})`;
		btnTabNotes.textContent = zh
			? `笔记与简记 (${notesData.totalChildNotes + notesData.totalBriefNotes})`
			: `Notes & Briefs (${notesData.totalChildNotes + notesData.totalBriefNotes})`;
		for (const [m, b] of scopeBtns) b.setAttribute('data-active', String(m === activeScope));

		titleEl.textContent = zh
			? `文献笔记与标注中心 · ${latestScope.scopeTitle} (${latestScope.items.length} 篇)`
			: `Notes & Annotations Hub · ${latestScope.scopeTitle} (${latestScope.items.length})`;
		matrixBtn.disabled = latestScope.items.length === 0;
		togglesWrap.style.display = activeTab === 'annotations' ? 'inline-flex' : 'none';
		chipsBar.style.display = activeTab === 'annotations' ? 'flex' : 'none';

		chipsBar.textContent = '';
		if (activeTab === 'annotations') {
			const makeChip = (lbl: string, val: string, count: number, hex?: string) => {
				const c = hubEl(doc, 'button');
				c.type = 'button';
				c.className = 'zbf-matrix-chip';
				if (activeColor === val) c.setAttribute('data-active', 'true');
				if (hex) {
					const dot = hubEl(doc, 'span');
					dot.className = 'zbf-matrix-dot';
					dot.style.background = hex;
					c.appendChild(dot);
				}
				const s = hubEl(doc, 'span');
				s.textContent = `${lbl} (${count})`;
				c.appendChild(s);
				c.addEventListener('click', () => { activeColor = val; renderAll(); });
				chipsBar.appendChild(c);
			};
			makeChip(zh ? '全部维度' : 'All', '', annData.totalBeforeFilter);
			for (const [colLbl, cnt] of annData.colorCounts) {
				makeChip(colLbl, colLbl, cnt, annData.colorHexByLabel.get(colLbl));
			}
			if (linkedOnly) {
				renderHubRelationFilterBar({
					doc, container: chipsBar, activeRelation, zh,
					onSelect: (rel) => { activeRelation = rel; renderAll(); },
				});
			}
		}

		scroll.textContent = '';
		const terms = extractQueryTerms(searchInput.value);
		const onStatus = (msg: string) => { statusEl.textContent = msg; };
		const onOpenItem = (itemID: number) => {
			options.win.focus?.();
			void options.openItem(itemID);
		};
		if (activeTab === 'annotations') {
			const matchedCount = new Set(visibleAnnotations.map((ann) => ann.itemID)).size;
			statusEl.textContent = zh
				? `共匹配 ${visibleAnnotations.length} 条标注（来自 ${matchedCount} 篇文献）`
				: `${visibleAnnotations.length} annotations across ${matchedCount} items`;
			renderHubAnnotationsList({
				doc, scroll, selection, annotations: visibleAnnotations, colorHexByLabel: annData.colorHexByLabel,
				preferComment, enableAnnotationLinks: Boolean(options.prefs.get('visualNotes.annotationLinks.enable')),
				linkIndex, terms, zh, csl: options.csl, clipboard: options.clipboard,
				wordBadges: options.getWordBadges?.(), onCiteWord: options.onCiteWord,
				onAnnotationMutated: () => { scopeMemo.invalidate(); renderAll(); },
				onStatus, onOpenItem,
			});
		} else {
			statusEl.textContent = zh
				? `共 ${notesData.entries.length} 篇文献 · ${notesData.totalBriefNotes} 条简记 · ${notesData.totalChildNotes} 篇独立子笔记`
				: `${notesData.entries.length} items · ${notesData.totalBriefNotes} brief notes · ${notesData.totalChildNotes} child notes`;
			renderHubNotesList({
				doc, win: options.win, scroll, selection, entries: notesData.entries,
				syncExtra: Boolean(options.prefs.get('workspace.syncRemarkToExtra')),
				dataSource: options.dataSource, terms, zh,
				onRemarkMutated: () => { scopeMemo.invalidate(); options.onRemarkMutated?.(); }, onStatus, onOpenItem,
			});
		}
	};

	const foot = hubEl(doc, 'div');
	foot.className = 'zbf-notebook-foot';
	foot.appendChild(statusEl);
	dialog.append(topRow, toolbar, scroll, foot);
	backdrop.appendChild(dialog);
	container.appendChild(backdrop);
	renderAll();
	searchInput.focus?.();
	return cleanup;
}
