import { addPaletteTransferButtons } from './color-palette-transfer.ts';
import { tLocale } from '../../kernel/locale.ts';
import type { UnifiedClipboardService } from '../../services/clipboard-service.ts';
import { getSharedColorPaletteStore, type ColorPaletteStore } from '../../services/color-palette-store.ts';
import { ensureCustomTabIconStyle } from '../../services/custom-tab-icon.ts';
import type { ColorRefineAlgorithm } from './color-palette-algorithms.ts';
import { releaseCharts } from './color-palette-charts.ts';
import type { ColorCodeFormat, PaletteSortMode } from './color-palette-extract.ts';
import { createStudioIcon } from './color-palette-icons.ts';
import { createPaletteActions, createSegmentBuilder } from './color-palette-actions.ts';
import type { InspectorModeTab } from './color-palette-inspector.ts';
import { buildPaletteRailEntries, PALETTE_LIBRARY_TAB_ICON_SVG, type PaletteLibrarySeed } from './color-palette-intake.ts';
import { ensurePaletteLibraryStyles } from './color-palette-library-styles.ts';
import { ensureColorPaletteStyles } from './color-palette-panel.ts';
import { JOURNAL_PALETTE_PRESETS } from './color-palette-recommend.ts';
import { buildNewPaletteButton, condensePaperTitle, formatCondensedCardTitle, openPaletteSourceInZotero, renderPaletteRailList, type PaletteListEntry, type PaletteSourceTarget, type PaletteTabHost } from './color-palette-rail.ts';
import type { VisionSimulationMode } from './color-palette-science.ts';
import { createHtmlEl } from './color-palette-view.ts';
import { getEffectiveOrdered, renderA1Stage, type EditablePaletteSwatch } from './color-palette-workbench.ts';
export { condensePaperTitle, formatCondensedCardTitle, openPaletteSourceInZotero, type PaletteLibrarySeed, type PaletteSourceTarget };
const HTML_NS = 'http://www.w3.org/1999/xhtml';
export const PALETTE_LIBRARY_PAGE_ID = 'zbf-palette-lib-page';
export interface OpenPaletteLibraryOptions {
	readonly win: Window; readonly store?: ColorPaletteStore;
	readonly clipboard?: Pick<UnifiedClipboardService, 'writePayload'>;
	readonly onOpenSource?: (target: PaletteSourceTarget) => void;
	readonly onFallbackOpenItem?: (itemID: number) => void;
	readonly seed?: PaletteLibrarySeed;
}
const activeTabs = new WeakMap<Window, { tabId: string; close: () => void; applySeed: (seed: PaletteLibrarySeed) => void }>();
export function closePaletteLibraryModal(win: Window | null | undefined): void {
	if (!win) return;
	const entry = activeTabs.get(win);
	if (!entry) return;
	activeTabs.delete(win);
	try { entry.close(); } catch { /* ignore */ }
}
export function openPaletteLibraryModal(opts: OpenPaletteLibraryOptions): void {
	const { win } = opts;
	const doc = win?.document;
	if (!doc) return;
	const tabs = (win as Window & { Zotero_Tabs?: PaletteTabHost }).Zotero_Tabs;
	const existing = activeTabs.get(win);
	if (existing) {
		try {
			if (existing.tabId && tabs?.select) tabs.select(existing.tabId);
			if (opts.seed) existing.applySeed(opts.seed);
			return;
		} catch { /* reopen */ }
	}
	closePaletteLibraryModal(win);
	const store = opts.store ?? getSharedColorPaletteStore();
	ensureColorPaletteStyles(doc);
	ensurePaletteLibraryStyles(doc);
	let viewTab: 'saved' | 'journals' = 'saved', inspectorTab: InspectorModeTab = 'single';
	let selectedID = '', loadedID = '', query = '';
	let incomingSeed: PaletteLibrarySeed | null = opts.seed ?? null;
	let working: EditablePaletteSwatch[] = [];
	let format: ColorCodeFormat = 'hex', sortMode: PaletteSortMode = 'ratio', vision: VisionSimulationMode = 'normal';
	let showOriginal = false, algorithm: ColorRefineAlgorithm = 'raw', equalWidth = true, darkPlot = false;
	let lShift = 0, sShift = 0, hShift = 0, selectedSwatchIdx = 0;
	const cloneWorking = (src: readonly EditablePaletteSwatch[]) => src.map((x) => ({ swatch: x.swatch, locked: x.locked }));
	const snapshot = () => ({ working: cloneWorking(working), algorithm, lShift, sShift, hShift, selectedSwatchIdx });
	type Snapshot = ReturnType<typeof snapshot>;
	let undoStack: Snapshot[] = [], redoStack: Snapshot[] = [];
	const drafts = new Map<string, { state: Snapshot; undo: Snapshot[]; redo: Snapshot[]; original: string; modified: boolean }>();
	const colors = () => getEffectiveOrdered(working, lShift, sShift, sortMode, hShift, algorithm).map((x) => x.effective);
	const signature = (list: PaletteListEntry['swatches']) => list.map((s) => s.hex).join(',');
	let original = '', modified = false;
	const restore = (state: Snapshot) => { showOriginal = false; ({ working, algorithm, lShift, sShift, hShift, selectedSwatchIdx } = state); };
	const pushUndo = () => {
		showOriginal = false; undoStack.push(snapshot());
		if (undoStack.length > 20) undoStack.shift();
		redoStack = [];
	};
	const copyText = (text: string): boolean => {
		const clean = String(text || '').trim();
		if (!clean) return false;
		if (opts.clipboard?.writePayload?.('', clean, true)) return true;
		const helper = (globalThis as { Zotero?: { Utilities?: { Internal?: { copyTextToClipboard?: (t: string) => void } } } }).Zotero?.Utilities?.Internal?.copyTextToClipboard;
		if (typeof helper === 'function') { try { helper(clean); return true; } catch { /* ignore */ } }
		return false;
	};
	const renderInto = (hostEl: HTMLElement): { dispose: () => void; applySeed: (seed: PaletteLibrarySeed) => void } => {
		const page = createHtmlEl(doc, 'div', 'zbf-a1-page');
		page.id = PALETTE_LIBRARY_PAGE_ID;
		let currentEntry: PaletteListEntry | null = null;
		const statusEl = createHtmlEl(doc, 'span', 'zbf-a1-status', '');
		const setStatus = (msg: string) => {
			statusEl.textContent = msg;
			setTimeout(() => { if (statusEl.isConnected && statusEl.textContent === msg) statusEl.textContent = ''; }, 2200);
		};
		const copyWithStatus = (text: string, feedback: string) => {
			const fail = () => setStatus(tLocale('复制失败，请检查剪贴板权限', 'Clipboard unavailable', doc));
			try {
				if (copyText(text)) setStatus(feedback);
				else if (win.navigator?.clipboard?.writeText) void win.navigator.clipboard.writeText(text).then(() => setStatus(feedback), fail);
				else fail();
			} catch { fail(); }
		};
		const buildSeg = createSegmentBuilder(doc, () => render());
		const rail = createHtmlEl(doc, 'aside', 'zbf-a1-rail'), railHead = createHtmlEl(doc, 'div', 'zbf-a1-rail-head');
		const railTitle = createHtmlEl(doc, 'h2', 'zbf-a1-rail-title', tLocale('科研配色库', 'Palette Studio', doc));
		const newPalBtn = buildNewPaletteButton(doc, win, store, (id, name) => {
			viewTab = 'saved'; search.value = query = ''; selectedID = id; render();
			setStatus(tLocale(`已创建：${name}`, `Created: ${name}`, doc));
		}, setStatus);
		railHead.append(railTitle, newPalBtn);
		const railTop = createHtmlEl(doc, 'div', 'zbf-a1-rail-top');
		const search = doc.createElementNS(HTML_NS, 'input') as HTMLInputElement;
		search.type = 'search'; search.className = 'zbf-a1-search';
		search.placeholder = tLocale('检索论文、图号、期刊或色号…', 'Filter palettes or hex…', doc);
		search.addEventListener('input', () => { query = search.value; render(); });
		const tabSeg = buildSeg<'saved' | 'journals'>(
			[{ value: 'saved', label: tLocale('收藏色卡', 'Saved', doc) }, { value: 'journals', label: tLocale('顶刊标准', 'Journals', doc) }],
			() => viewTab, (v) => { viewTab = v; selectedID = ''; search.value = query = ''; }, true,
		);
		railTop.append(search, tabSeg);
		const railScroll = createHtmlEl(doc, 'div', 'zbf-a1-rail-scroll'), palListEl = createHtmlEl(doc, 'div', 'zbf-a1-pal-list');
		railScroll.appendChild(palListEl);
		const railFoot = createHtmlEl(doc, 'div', 'zbf-a1-rail-foot');
		addPaletteTransferButtons(railFoot, win, store, copyWithStatus, setStatus);
		const checkWrite = (ok: boolean) => { if (!ok) setStatus(tLocale('无法更新本地收藏', 'Could not update saved palettes', doc)); };
		rail.append(railHead, railTop, railScroll, railFoot);
		const mainWrap = createHtmlEl(doc, 'div', 'zbf-a1-main'), topbar = createHtmlEl(doc, 'header', 'zbf-a1-topbar');
		const idGroup = createHtmlEl(doc, 'div', 'zbf-a1-id-group'), topControls = createHtmlEl(doc, 'div', 'zbf-a1-view-tools');
		const saveMenuCtl = createPaletteActions(win, {
			store, colors, current: () => currentEntry, format: () => format, vision: () => vision,
			setFormat: (value) => { format = value; renderStageOnly(); },
			status: setStatus, copy: copyWithStatus,
			saved: (source, id, swatches) => {
				if (!page.isConnected || loadedID !== source || signature(swatches) !== signature(colors())) return;
				if (incomingSeed?.id === source) incomingSeed = null;
				drafts.delete(source); loadedID = '';
				viewTab = 'saved'; selectedID = id; search.value = query = '';
				render(); railScroll.scrollTop = 0;
			},
		});
		topControls.append(
			buildSeg<VisionSimulationMode>([
				{ value: 'normal', label: tLocale('原色', 'Normal', doc) },
				{ value: 'deuteranopia', label: tLocale('绿色盲', 'Deutan', doc) },
				{ value: 'protanopia', label: tLocale('红色盲', 'Protan', doc) },
				{ value: 'grayscale', label: tLocale('灰度', 'Gray', doc) },
			], () => vision, (v) => { vision = v; }, false, tLocale('色觉模拟', 'Vision simulation', doc)),
			createSegmentBuilder(doc, () => renderStageOnly())<PaletteSortMode>([
				{ value: 'ratio', label: tLocale('手动排序', 'Manual order', doc) },
				{ value: 'darkness', label: tLocale('按明暗排序', 'Dark to light', doc) },
			], () => sortMode, (v) => { sortMode = v; }, false, tLocale('色卡排序', 'Palette order', doc)),
			saveMenuCtl.output,
		);
		const toggle = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
		toggle.type = 'button'; toggle.textContent = tLocale('色库', 'Library', doc);
		const showRail = (open: boolean) => { rail.setAttribute('data-closed', String(!open)); toggle.setAttribute('aria-expanded', String(open)); };
		toggle.addEventListener('click', () => showRail(rail.getAttribute('data-closed') === 'true'));
		toggle.className = 'zbf-a1-btn zbf-a1-library-toggle';
		toggle.insertBefore(createStudioIcon(doc, 'sidebar', 14), toggle.firstChild);
		toggle.title = tLocale('展开或收起色库', 'Toggle palette library', doc);
		toggle.setAttribute('aria-expanded', 'true');
		topbar.append(toggle, idGroup, topControls);
		const stageEl = createHtmlEl(doc, 'main', 'zbf-a1-stage');
		stageEl.addEventListener('keydown', (ev) => {
			if (ev.defaultPrevented || ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey) return;
			const target = ev.target as HTMLElement;
			if (!target.matches('.zbf-a1-key,.zbf-a1-pillar,.zbf-a1-light-key') || !['ArrowLeft', 'ArrowRight'].includes(ev.key)) return;
			const ordered = getEffectiveOrdered(working, lShift, sShift, sortMode, hShift, algorithm);
			const light = target.matches('.zbf-a1-light-key');
			const pos = light ? Number(target.getAttribute('data-pos')) : ordered.findIndex((entry) => entry.index === selectedSwatchIdx);
			const next = (pos + ordered.length + (ev.key === 'ArrowRight' ? 1 : -1)) % ordered.length;
			if (!ordered[next]) return;
			ev.preventDefault(); ev.stopPropagation();
			selectedSwatchIdx = ordered[next].index; inspectorTab = 'single'; renderStageOnly();
			stageEl.querySelector<HTMLElement>(light ? '.zbf-a1-light-key[aria-pressed="true"]' : '.zbf-a1-pillar[data-active="true"]')?.focus({ preventScroll: true });
		});
		statusEl.setAttribute('role', 'status'); mainWrap.append(topbar, stageEl, statusEl);
		page.append(rail, mainWrap);
		hostEl.textContent = ''; hostEl.appendChild(page);
		const jumpSource = (target: PaletteSourceTarget) => {
			if (!target.attachmentID && !target.itemID) return;
			if (opts.onOpenSource) opts.onOpenSource(target);
			else openPaletteSourceInZotero(win, target, opts.onFallbackOpenItem);
		};
		const renderStageOnly = () => {
			saveMenuCtl.update();
			idGroup.textContent = '';
			modified = !!currentEntry && signature(colors()) !== signature([...currentEntry.swatches].sort((a, b) =>
				sortMode === 'darkness' ? a.luminance - b.luminance : 0));
			palListEl.querySelectorAll('.zbf-a1-pal-item').forEach((item) => {
				const id = item.getAttribute('data-palette-id') ?? '';
				item.setAttribute('data-draft', String(id === loadedID ? modified : !!drafts.get(id)?.modified));
			});
			if (currentEntry) {
				const name = createHtmlEl(doc, 'div', 'zbf-a1-name-row');
				name.appendChild(createHtmlEl(doc, 'h1', 'zbf-a1-stage-h1', currentEntry.title));
				if (modified) {
					const badge = createHtmlEl(doc, 'span', 'zbf-a1-draft', tLocale('草稿', 'Draft', doc));
					badge.title = tLocale('切换色卡会保留调整，关闭工作台前请另存副本', 'Edits survive palette switches. Save a copy before closing.', doc);
					name.appendChild(badge);
				} else if (!currentEntry.saved && currentEntry.source) {
					const badge = createHtmlEl(doc, 'span', 'zbf-a1-draft', tLocale('待收藏', 'Unsaved', doc));
					badge.title = tLocale('来自图库提取，点击「收藏色卡」即可保存到本地复用', 'Extracted from Figure Library. Click Save palette to keep it.', doc);
					name.appendChild(badge);
				}
				idGroup.appendChild(name);
				if (currentEntry.paperTitle) {
					const cleanPaper = currentEntry.paperTitle.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
					const srcTarget = currentEntry.saved ?? currentEntry.source;
					const canJump = Boolean(srcTarget && (srcTarget.attachmentID > 0 || srcTarget.itemID > 0));
					const paperBtn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
					paperBtn.type = 'button'; paperBtn.className = 'zbf-a1-stage-paper';
					paperBtn.append(createHtmlEl(doc, 'span', '', cleanPaper));
					if (canJump && srcTarget) {
						paperBtn.appendChild(createStudioIcon(doc, 'link', 11));
						paperBtn.title = cleanPaper + '\n' + tLocale('点击打开原文 PDF 对应页', 'Open source PDF page', doc);
						paperBtn.addEventListener('click', () => jumpSource({ itemID: srcTarget.itemID, attachmentID: srcTarget.attachmentID, pageNumber: srcTarget.pageNumber }));
					}
					idGroup.appendChild(paperBtn);
				}
			}
			const draft = cloneWorking(working);
			renderA1Stage(doc, stageEl, currentEntry ? {
				working: draft, original: currentEntry.swatches, canUndo: !!undoStack.length, canRedo: !!redoStack.length, lShift, sShift, hShift, algorithm, inspectorTab, format, sortMode, vision, showOriginal, equalWidth, darkPlot,
				selectedSwatchIdx: Math.max(0, Math.min(working.length - 1, selectedSwatchIdx)),
				onSelectSwatch: (idx) => { selectedSwatchIdx = idx; inspectorTab = 'single'; renderStageOnly(); },
				onSwitchInspectorTab: (tab) => { inspectorTab = tab; renderStageOnly(); },
				onToggleEqualWidth: () => { equalWidth = !equalWidth; renderStageOnly(); },
				onToggleDarkPlot: () => { darkPlot = !darkPlot; renderStageOnly(); },
				onCopy: copyWithStatus,
				onMutateWorking: (bake, select) => {
					pushUndo(); working = draft;
					selectedSwatchIdx = Math.max(0, Math.min(select ?? selectedSwatchIdx, working.length - 1));
					if (bake) { algorithm = 'raw'; lShift = sShift = hShift = 0; }
					renderStageOnly();
				},
				onCompare: () => { showOriginal = !showOriginal; renderStageOnly(); },
				onLoadRecommendation: (swatches, label) => {
					pushUndo(); working = swatches.map((swatch) => ({ swatch, locked: false }));
					algorithm = 'raw'; lShift = 0; sShift = 0; hShift = 0; selectedSwatchIdx = 0;
					setStatus(tLocale(`已载入：${label}`, `Loaded: ${label}`, doc));
					renderStageOnly();
				},
				onSelectAlgorithm: (algo) => { if (algorithm === algo) return; pushUndo(); algorithm = algo; renderStageOnly(); },
				onBakeAlgorithm: () => {
					pushUndo();
					const baked = getEffectiveOrdered(working, lShift, sShift, 'ratio', hShift, algorithm);
					working = baked.map((x) => ({ swatch: x.effective, locked: x.locked }));
					algorithm = 'raw'; lShift = 0; sShift = 0; hShift = 0;
					setStatus(tLocale('已固化至色卡', 'Applied to palette', doc));
					renderStageOnly();
				},
				onGlobalTune: (axis, v) => { pushUndo(); if (axis === 'l') lShift = v; else if (axis === 's') sShift = v; else hShift = v; renderStageOnly(); },
				onUndo: () => { const prev = undoStack.pop(); if (prev) { redoStack.push(snapshot()); restore(prev); renderStageOnly(); } },
				onRedo: () => { const next = redoStack.pop(); if (next) { undoStack.push(snapshot()); restore(next); renderStageOnly(); } },
				onResetGlobal: () => {
					pushUndo(); working = (currentEntry?.swatches ?? []).map((swatch) => ({ swatch, locked: false }));
					algorithm = 'raw'; lShift = sShift = hShift = selectedSwatchIdx = 0;
					render(); setStatus(tLocale('已恢复初始状态', 'Reset palette', doc));
				},
			} : null);
		};
		const render = () => {
			const allSaved = store.listSaved();
			if (incomingSeed) {
				const matchedSaved = allSaved.find((p) => p.sourceKey === incomingSeed!.sourceKey);
				if (matchedSaved && signature(matchedSaved.swatches) === signature(incomingSeed.swatches)) {
					if (selectedID === incomingSeed.id || !selectedID) selectedID = matchedSaved.id;
					incomingSeed = null;
				}
			}
			tabSeg.querySelectorAll('.zbf-a1-seg-btn').forEach((n) => n.setAttribute('aria-pressed', String(n.getAttribute('data-value') === viewTab)));
			const savedTabBtn = tabSeg.querySelector('[data-value="saved"]');
			const journalTabBtn = tabSeg.querySelector('[data-value="journals"]');
			if (savedTabBtn) savedTabBtn.textContent = tLocale(`收藏 (${allSaved.length})`, `Saved (${allSaved.length})`, doc);
			if (journalTabBtn) journalTabBtn.textContent = tLocale(`顶刊 (${JOURNAL_PALETTE_PRESETS.length})`, `Journals (${JOURNAL_PALETTE_PRESETS.length})`, doc);
			const q = query.normalize('NFKC').toLowerCase().trim();
			const entries = buildPaletteRailEntries(doc, viewTab, q, allSaved, incomingSeed);
			const retain = q && currentEntry?.id === selectedID && (viewTab === 'journals' || allSaved.some((p) => p.id === selectedID) || incomingSeed?.id === selectedID);
			currentEntry = entries.find((e) => e.id === selectedID) ?? (retain ? currentEntry : entries[0] ?? null);
			selectedID = currentEntry?.id ?? '';
			if (loadedID && loadedID !== selectedID && (undoStack.length || redoStack.length)) {
				drafts.set(loadedID, { state: snapshot(), undo: undoStack, redo: redoStack, original, modified });
			}
			const available = new Set([...allSaved, ...JOURNAL_PALETTE_PRESETS].map((p) => p.id));
			if (incomingSeed) available.add(incomingSeed.id);
			for (const id of drafts.keys()) if (!available.has(id)) drafts.delete(id);
			if (currentEntry && loadedID !== currentEntry.id) {
				stageEl.scrollTop = 0; showOriginal = false;
				loadedID = currentEntry.id; original = signature(currentEntry.swatches);
				const draft = drafts.get(loadedID);
				if (draft && draft.original === original) {
					restore(draft.state); undoStack = draft.undo; redoStack = draft.redo;
				} else {
					working = currentEntry.swatches.map((swatch) => ({ swatch, locked: false }));
					undoStack = []; redoStack = []; algorithm = 'raw'; lShift = sShift = hShift = selectedSwatchIdx = 0;
				}
				drafts.delete(loadedID);
			} else if (!currentEntry) {
				loadedID = ''; working = [];
			}
			renderPaletteRailList(doc, win, palListEl, entries, selectedID, vision, {
				onSelect: (id) => { selectedID = id; render(); },
				onRename: (id, nextName) => { void store.renamePalette(id, nextName).then(checkWrite); },
				onDelete: (id) => { void store.removePalette(id).then(checkWrite); },
			});
			renderStageOnly();
		};
		const applySeed = (seed: PaletteLibrarySeed) => {
			if (!page.isConnected) return;
			viewTab = 'saved'; search.value = query = '';
			const existingSaved = store.findBySourceKey(seed.sourceKey);
			if (existingSaved && signature(existingSaved.swatches) === signature(seed.swatches)) {
				incomingSeed = null; selectedID = existingSaved.id;
			} else {
				incomingSeed = seed; selectedID = seed.id; loadedID = ''; drafts.delete(seed.id);
			}
			render(); railScroll.scrollTop = 0;
		};
		const unsub = store.onChange(() => { if (page.isConnected) render(); });
		void store.ensureLoaded().then(() => {
			if (!page.isConnected) return;
			render();
			if (currentEntry?.saved && page.clientWidth > 0 && page.clientWidth < 1200 && !rail.hasAttribute('data-closed')) showRail(false);
			if (store.readOnly) setStatus(tLocale('收藏文件无法安全读取，已暂停写入', 'Library read error. Writes paused.', doc));
		});
		if (incomingSeed) selectedID = incomingSeed.id;
		render();
		return { applySeed, dispose: () => { releaseCharts(page); saveMenuCtl.dispose(); unsub(); page.remove(); } };
	};
	if (tabs?.add && tabs?.close) {
		const iconKey = 'bridgeflow-palette-library';
		ensureCustomTabIconStyle(doc, iconKey, PALETTE_LIBRARY_TAB_ICON_SVG);
		let done = false, tabId = ''; let view: { dispose: () => void; applySeed: (seed: PaletteLibrarySeed) => void } | null = null;
		const close = () => {
			if (done) return;
			done = true; view?.dispose(); view = null;
			if (activeTabs.get(win)?.tabId === tabId) activeTabs.delete(win);
			if (tabId) { try { tabs.close(tabId); } catch { /* ignore */ } }
		};
		const tab = tabs.add({
			type: 'bridgeflow-palette-library', title: tLocale('配色库', 'Palettes', doc), data: { icon: iconKey }, select: true,
			onClose: () => { done = true; view?.dispose(); view = null; if (activeTabs.get(win)?.tabId === tabId) activeTabs.delete(win); },
		});
		if (!tab?.container) return;
		if (tab.container.style) { tab.container.style.minWidth = '0'; tab.container.style.overflow = 'hidden'; tab.container.style.display = 'flex'; }
		tabId = tab.id; view = renderInto(tab.container);
		activeTabs.set(win, { tabId, close, applySeed: view.applySeed });
		return;
	}
	const host = createHtmlEl(doc, 'div', 'zbf-pl-fallback-host');
	(doc.body || doc.documentElement).appendChild(host);
	const view = renderInto(host);
	activeTabs.set(win, { tabId: '', applySeed: view.applySeed, close: () => { view.dispose(); host.remove(); } });
}
