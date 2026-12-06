import { tLocale } from '../../../kernel/locale.ts';
import type { WordInsertResultPayload } from '../../../kernel/types.ts';
import type { PluginKernel } from '../../../kernel/plugin-kernel.ts';
import type { Disposable } from '../../../kernel/types.ts';
import { getHostTabs, resolveActivePaneLibraryID } from '../../../services/host/index.ts';
import { locateItemInZoteroLibrary, resolvePdfAttachments } from '../../../services/item-resolution.ts';
import { normalizePanePosition } from '../../../services/pane-positioner.ts';
import type { ServiceContainer } from '../../../services/service-container.ts';
import type { CitationLookupEngine, LookupCandidate } from './citation-lookup-engine.ts';
import {
	readSystemClipboardText, renderLookupCandidatesList, renderLookupItemCard,
} from './citation-lookup-ui.ts';
import {
	appendNotFoundIdentifierActions, executeBatchLookup, splitBatchLookupLines,
} from './citation-batch-lookup.ts';
import { clearLookupResult, ensureViewFlowStyles, setLookupL10n } from '../csl-preview/inspector-styles.ts';

function resolveActiveLibraryID(pane: any): number | undefined {
	return resolveActivePaneLibraryID(pane);
}

export class CitationLookupSectionController {
	private unregisterFn: Disposable | null = null;
	private sectionID: string | false = false;
	private anchorSectionID: string | false = false;
	private readonly syncLibrary = new WeakMap<HTMLElement, () => void>();
	private readonly cleanups = new WeakMap<HTMLElement, () => void>();
	private readonly kernel: PluginKernel;
	private readonly services: ServiceContainer;
	private readonly engine: CitationLookupEngine;

	constructor(kernel: PluginKernel, services: ServiceContainer, engine: CitationLookupEngine) {
		this.kernel = kernel;
		this.services = services;
		this.engine = engine;
	}

	setAnchorSectionID(anchorID: string | false): void {
		this.anchorSectionID = anchorID;
		this.syncPositionTarget();
	}

	register(): void {
		if (this.unregisterFn) return;
		const icon = `${this.kernel.info.rootURI}assets/lookup.svg`;
		const reg = this.services.itemPanes.register({
			paneID: 'bridgeflow-citation-lookup',
			pluginID: this.kernel.info.id,
			header: { l10nID: 'zbf-pane-lookup-header', icon },
			sidenav: { l10nID: 'zbf-pane-lookup-sidenav', icon, orderable: true },
			onInit: ({ body, setEnabled }: { body: HTMLElement; setEnabled?: (v: boolean) => void }) => {
				setEnabled?.(true);
				this.mountUI(body);
				this.services.panePositions.observeAndQueue(body);
			},
			onDestroy: ({ body }: { body: HTMLElement }) => {
				this.cleanups.get(body)?.();
				this.cleanups.delete(body);
				this.syncLibrary.delete(body);
			},
			onItemChange: ({ body, setEnabled }: { body: HTMLElement; setEnabled?: (v: boolean) => void }) => {
				this.syncLibrary.get(body)?.();
				setEnabled?.(true);
				this.services.panePositions.observeAndQueue(body);
				return true;
			},
			onRender: ({ body, setEnabled }: { body: HTMLElement; setEnabled?: (v: boolean) => void }) => {
				setEnabled?.(true);
				this.services.panePositions.observeAndQueue(body);
			},
		});
		this.sectionID = reg.sectionID;
		this.unregisterFn = reg.dispose;
		this.syncPositionTarget();
	}

	unregister(): void {
		this.services.panePositions.setTarget('citation-lookup', null);
		this.sectionID = false;
		this.unregisterFn?.();
		this.unregisterFn = null;
	}

	private syncPositionTarget(): void {
		if (!this.sectionID) return;
		this.services.panePositions.setTarget('citation-lookup', {
			sectionID: this.sectionID,
			getPosition: () => normalizePanePosition(this.kernel.prefs.get('inspector.cslPreview.position'), 'zotero-item-pane-header'),
			anchorAfterSectionID: this.anchorSectionID || undefined,
		});
	}

	private mountUI(body: HTMLElement): void {
		this.cleanups.get(body)?.();
		const doc = body.ownerDocument;
		if (!doc) return;
		doc.defaultView?.MozXULElement?.insertFTLIfNeeded?.('zotero-bridgeflow.ftl');
		ensureViewFlowStyles(doc);

		body.textContent = '';
		body.className = 'zotero-viewflow-lookup-body';

		const container = doc.createElementNS('http://www.w3.org/1999/xhtml', 'div') as HTMLDivElement;
		container.className = 'viewflow-lookup-container';

		const inputWrap = doc.createElementNS('http://www.w3.org/1999/xhtml', 'div') as HTMLDivElement;
		inputWrap.className = 'viewflow-lookup-input-wrap';

		const input = doc.createElementNS('http://www.w3.org/1999/xhtml', 'input') as HTMLInputElement;
		input.type = 'text';
		input.className = 'viewflow-lookup-input';
		input.setAttribute('data-l10n-id', 'zbf-lookup-input');

		const clearBtn = doc.createElementNS('http://www.w3.org/1999/xhtml', 'button') as HTMLButtonElement;
		clearBtn.type = 'button';
		clearBtn.className = 'viewflow-lookup-clear';
		clearBtn.textContent = '✕';
		clearBtn.title = tLocale('清空引文输入', 'Clear citation input', doc);
		clearBtn.setAttribute('data-l10n-id', 'zbf-lookup-clear');
		clearBtn.hidden = true;
		inputWrap.append(input, clearBtn);

		const btnRow = doc.createElementNS('http://www.w3.org/1999/xhtml', 'div') as HTMLDivElement;
		btnRow.className = 'viewflow-lookup-actions';

		const searchBtn = doc.createElementNS('http://www.w3.org/1999/xhtml', 'button') as HTMLButtonElement;
		searchBtn.type = 'button';
		searchBtn.className = 'viewflow-lookup-search';
		setLookupL10n(searchBtn, 'zbf-lookup-search', '查找原文献');

		const clipBtn = doc.createElementNS('http://www.w3.org/1999/xhtml', 'button') as HTMLButtonElement;
		clipBtn.type = 'button';
		setLookupL10n(clipBtn, 'zbf-lookup-clipboard', '读取剪贴板');
		btnRow.append(searchBtn, clipBtn);

		const statusDiv = doc.createElementNS('http://www.w3.org/1999/xhtml', 'div') as HTMLDivElement;
		statusDiv.className = 'viewflow-lookup-status';
		statusDiv.setAttribute('role', 'status');
		statusDiv.setAttribute('aria-live', 'polite');

		const cacheNotice = doc.createElementNS('http://www.w3.org/1999/xhtml', 'div') as HTMLDivElement;
		cacheNotice.className = 'viewflow-lookup-cache-error';
		cacheNotice.hidden = true;
		const cacheMsg = doc.createElementNS('http://www.w3.org/1999/xhtml', 'span');
		const retryBtn = doc.createElementNS('http://www.w3.org/1999/xhtml', 'button') as HTMLButtonElement;
		retryBtn.type = 'button';
		retryBtn.className = 'viewflow-lookup-cache-retry';
		setLookupL10n(retryBtn, 'zbf-lookup-cache-retry', tLocale('重试保存缓存', 'Retry saving cache', doc));
		cacheNotice.append(cacheMsg, retryBtn);

		container.append(inputWrap, btnRow, cacheNotice, statusDiv);
		body.append(container);

		const syncCacheStatus = () => {
			if (!body.isConnected) return;
			if (this.services.history.saveFailed) {
				cacheNotice.hidden = false;
				setLookupL10n(cacheMsg, 'zbf-lookup-cache-error', tLocale('历史缓存写入失败，记录暂存于内存，请点击重试保存。', 'History cache write failed; records are held in memory. Click retry to save.', doc));
			} else {
				cacheNotice.hidden = true;
				cacheMsg.textContent = '';
			}
		};
		const offCacheStatus = this.services.history.onStatusChange(syncCacheStatus);
		retryBtn.onclick = async () => {
			await this.services.history.retrySave();
			syncCacheStatus();
		};
		syncCacheStatus();

		let request = 0;
		let lookupController: AbortController | undefined;
		let pasteTimer: ReturnType<typeof setTimeout> | undefined;
		const cancelPaste = () => {
			if (pasteTimer !== undefined) clearTimeout(pasteTimer);
			pasteTimer = undefined;
		};
		this.cleanups.set(body, () => { request++; lookupController?.abort(); cancelPaste(); offCacheStatus(); });

		const resolveItem = (candidate: LookupCandidate): any =>
			candidate.item || (globalThis as any).Zotero?.Items?.get?.(candidate.itemID) || null;

		const pane = (doc.defaultView as any)?.ZoteroPane;
		let currentLibrary = resolveActiveLibraryID(pane);
		this.syncLibrary.set(body, () => {
			const next = resolveActiveLibraryID(pane);
			if (next === currentLibrary) return;
			currentLibrary = next;
			request++;
			cancelPaste();
			lookupController?.abort();
			clearLookupResult(statusDiv);
		});

		const executeLookup = async (textToSearch: string) => {
			const current = ++request;
			const libraryID = currentLibrary = resolveActiveLibraryID(pane);
			lookupController?.abort();
			const controller = new (doc.defaultView?.AbortController ?? AbortController)();
			lookupController = controller;
			const batchLines = splitBatchLookupLines(textToSearch);
			const isActive = () => current === request && libraryID === resolveActiveLibraryID(pane) && body.isConnected && (batchLines.length > 0 || input.value.trim() === textToSearch.trim());
			if (!textToSearch.trim()) { clearLookupResult(statusDiv); return; }
			if (batchLines.length >= 2) {
				const wordPort = this.kernel.prefs.get('modules.wordCite.enable') ? this.kernel.ports.get('word-cite') : undefined;
				await executeBatchLookup({
					lines: batchLines, doc, statusDiv, engine: this.engine, libraryID,
					useHistory: this.kernel.prefs.get('inspector.lookup.historyEnable'),
					signal: controller.signal, isActive,
					onLocate: (id) => locateItemInZoteroLibrary(id, { win: doc.defaultView }),
					onSelectAll: (ids) => { void Promise.resolve(pane?.selectItems?.(ids)).catch(() => {}); },
					onCiteWord: wordPort ? (ids) => wordPort.insertItems(ids, doc.defaultView ?? undefined) : undefined,
				});
				return;
			}
			const cb = {
				resolveItem,
				onLocate: (id: number) => locateItemInZoteroLibrary(id, { win: doc.defaultView }),
				onOpenPdf: (target: any) => this.openItemPdf(target, doc.defaultView),
				onCiteWord: this.kernel.prefs.get('modules.wordCite.enable') && this.kernel.prefs.get('wordCite.tabContextMenu.enable')
					? async (id: number): Promise<WordInsertResultPayload> => {
						const port = this.kernel.ports.get('word-cite');
						const unavailable = { status: 'unavailable' as const, documentName: '', itemCount: 0 };
						if (!port) return unavailable;
						try { return await port.insertItems([id], doc.defaultView ?? undefined); }
						catch { return unavailable; }
					}
					: undefined,
				isActive,
			};
			clearLookupResult(statusDiv);
			setLookupL10n(statusDiv, 'zbf-lookup-status-searching', '正在反查本地文献库...');
			try {
				const outcome = await this.engine.resolveRich(textToSearch, {
					libraryID, signal: controller.signal,
					useHistory: this.kernel.prefs.get('inspector.lookup.historyEnable'),
				});
				if (!isActive()) return;

				if (!outcome.historyMatched && !outcome.parsed && !outcome.candidates.length) {
					setLookupL10n(statusDiv, 'zbf-lookup-status-unrecognized', '无法识别引文结构，请提供包含期刊、年份、卷号与页码（或 DOI/arXiv）的引文。');
					return;
				}
				if (outcome.candidates.length === 1) {
					const hit = outcome.candidates[0];
					if (outcome.historyMatched) {
						renderLookupItemCard(doc, statusDiv, hit, '已匹配文献', 'zbf-lookup-state-matched', cb);
					} else if (hit.source === 'physical-exact' || hit.source === 'doi') {
						if (this.kernel.prefs.get('inspector.lookup.autoLocateExactMatch')) {
							const located = await locateItemInZoteroLibrary(hit.itemID, { win: doc.defaultView });
							if (!isActive()) return;
							renderLookupItemCard(doc, statusDiv, hit, located ? '已定位文献' : '已匹配文献', located ? 'zbf-lookup-state-located' : 'zbf-lookup-state-matched', cb);
						} else {
							renderLookupItemCard(doc, statusDiv, hit, '已匹配文献', 'zbf-lookup-state-matched', cb);
						}
					} else {
						renderLookupCandidatesList(doc, statusDiv, outcome.candidates, cb);
					}
					return;
				}
				if (outcome.candidates.length > 1) {
					renderLookupCandidatesList(doc, statusDiv, outcome.candidates, cb);
					return;
				}
				const journalLabel = outcome.parsed?.journalText || outcome.parsed?.doi || outcome.parsed?.arxiv || '-';
				const yearLabel = String(outcome.parsed?.year || '-');
				setLookupL10n(
					statusDiv,
					'zbf-lookup-status-not-found',
					`未在当前文库中找到匹配项 (解析: ${journalLabel}, ${yearLabel})`,
					{ journal: journalLabel, year: yearLabel },
				);
				appendNotFoundIdentifierActions({ doc, statusDiv, parsed: outcome.parsed, clipboard: this.services.clipboard });
			} catch (error) {
				this.kernel.logger.error('inspector:lookup', error);
				if (isActive()) setLookupL10n(statusDiv, 'zbf-lookup-status-error', '查询失败，请重试或重新粘贴引文。');
			}
		};

		const syncClear = () => { clearBtn.hidden = !input.value; };
		const resetInput = () => {
			cancelPaste(); request++; lookupController?.abort();
			input.value = ''; syncClear(); clearLookupResult(statusDiv);
		};
		clearBtn.onclick = () => { resetInput(); input.focus(); };
		input.oninput = () => {
			request++;
			lookupController?.abort();
			syncClear();
			clearLookupResult(statusDiv);
			if (!input.value.trim()) cancelPaste();
		};
		searchBtn.onclick = () => { void executeLookup(input.value); };
		input.onpaste = (ev: ClipboardEvent) => {
			if (!this.kernel.prefs.get('inspector.lookup.autoSearchOnPaste')) return;
			const rawClip = ev?.clipboardData?.getData?.('text/plain') || '';
			cancelPaste();
			pasteTimer = setTimeout(() => {
				pasteTimer = undefined;
				syncClear();
				const query = splitBatchLookupLines(rawClip).length >= 2 ? rawClip : input.value;
				if (query.trim()) void executeLookup(query);
			}, 0);
		};
		input.onkeydown = (e: Event) => {
			if ((e as KeyboardEvent).isComposing) return;
			const key = (e as KeyboardEvent).key;
			if (key === 'Enter') {
				cancelPaste();
				void executeLookup(input.value);
			} else if (key === 'Escape') {
				resetInput();
			}
		};
		clipBtn.onclick = () => {
			const clipText = readSystemClipboardText();
			if (clipText) {
				input.value = clipText;
				syncClear();
				void executeLookup(clipText);
				return;
			}
			setLookupL10n(statusDiv, 'zbf-lookup-status-clipboard-fallback', '无法直接读取剪贴板，请手动在输入框中粘贴 (Ctrl+V)。');
			input.focus();
		};
	}

	private async openItemPdf(itemOrId: any, win?: Window | null): Promise<'opened' | 'missing' | 'failed'> {
		try {
			const zotero = (globalThis as any).Zotero;
			const item = typeof itemOrId === 'number' ? await zotero?.Items?.getAsync?.(itemOrId) : itemOrId;
			const [first] = await resolvePdfAttachments(item);
			if (!first) return 'missing';
			if (this.kernel.prefs.get('fusion.lookupJumpExistingTab')) {
				const port = this.kernel.ports.get('workspace');
				if (port) {
					try {
						const result = await port.focusOrOpenItem({ itemID: item.id, attachmentID: first.id,
							preferExistingTab: true, assignToActiveGroup: true }, win ?? undefined);
						if (result === 'opened' || result === 'focused') return 'opened';
					} catch { /* A reader may already have been created before grouping failed. */ }
				}
				for (const owner of new Set([win, ...(zotero?.getMainWindows?.() || [])])) {
					const tab = getHostTabs(owner).find(t => t.type === 'reader' && t.data?.itemID === first.id);
					if (tab && typeof owner?.Zotero_Tabs?.select === 'function') {
						owner.Zotero_Tabs.select(tab.id);
						owner.focus?.();
						return 'opened';
					}
				}
			}
			if (!zotero?.Reader?.open) return 'failed';
			await zotero.Reader.open(first.id);
			return 'opened';
		} catch { return 'failed'; }
	}
}
