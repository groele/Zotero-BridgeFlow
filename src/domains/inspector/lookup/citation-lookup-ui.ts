import { isChineseLocale, tLocale } from '../../../kernel/locale.ts';
import type { WordInsertResultPayload } from '../../../kernel/types.ts';
import { formatInsertReceipt, formatPendingReceipt } from '../word-panel/word-cite-panel-model.ts';
import { safeGetItemField } from '../../../services/item-resolution.ts';
import type { LookupCandidate } from './citation-lookup-engine.ts';
import { clearLookupResult, renderLookupTitle, setLookupL10n } from '../csl-preview/inspector-styles.ts';

export interface LookupCardCallbacks {
	explain?: boolean;
	resolveItem: (candidate: LookupCandidate) => any;
	onLocate: (itemID: number) => Promise<boolean>;
	onOpenPdf: (itemOrID: any) => Promise<'opened' | 'missing' | 'failed'>;
	onCiteWord?: (itemID: number) => Promise<WordInsertResultPayload>;
	isActive: () => boolean;
}

export function renderLookupItemCard(
	doc: Document,
	statusDiv: HTMLElement,
	candidate: LookupCandidate,
	fallbackState: string,
	l10nId: string,
	cb: LookupCardCallbacks,
	onBack?: () => void,
): void {
	const target = cb.resolveItem(candidate);
	clearLookupResult(statusDiv);
	const card = doc.createElementNS('http://www.w3.org/1999/xhtml', 'div') as HTMLElement;
	card.className = 'viewflow-lookup-card';

	const stateEl = doc.createElementNS('http://www.w3.org/1999/xhtml', 'div') as HTMLElement;
	stateEl.className = 'viewflow-lookup-result-state';
	setLookupL10n(stateEl, l10nId, fallbackState);
	card.appendChild(stateEl);

	const head = doc.createElementNS('http://www.w3.org/1999/xhtml', 'div') as HTMLElement;
	head.className = 'viewflow-lookup-card-head';
	renderLookupTitle(head, safeGetItemField(target, 'title') || candidate.title || '');
	card.appendChild(head);

	const meta = doc.createElementNS('http://www.w3.org/1999/xhtml', 'div') as HTMLElement;
	meta.className = 'viewflow-lookup-card-meta';
	const journal = safeGetItemField(target, 'publicationTitle') || safeGetItemField(target, 'journalAbbreviation') || '';
	const year = (safeGetItemField(target, 'year') || safeGetItemField(target, 'date')).slice(0, 4);
	const vol = safeGetItemField(target, 'volume');
	const pages = safeGetItemField(target, 'pages');
	const headPart = [journal, year ? `(${year})` : ''].filter(Boolean).join(' ');
	const metaParts = [headPart, vol ? `Vol.${vol}` : '', pages ? `pp.${pages}` : ''].filter(Boolean);
	meta.textContent = metaParts.join(' · ') || tLocale('本地文库条目', 'Library item', doc);
	card.appendChild(meta);
	const basis = {
		'doi': 'DOI', 'physical-exact': tLocale('标识符或书目信息精确匹配','Exact identifier or bibliographic match',doc),
		'history-exact': tLocale('历史查询命中','Previous query',doc),
		'history-fuzzy': tLocale('相似历史查询','Similar previous query',doc),
		'library-weighted': tLocale('书目字段加权匹配','Weighted bibliographic match',doc),
	}[candidate.source];
	if (basis && cb.explain !== false) meta.appendChild(doc.createTextNode(' · ' + basis));

	const actRow = doc.createElementNS('http://www.w3.org/1999/xhtml', 'div') as HTMLElement;
	actRow.className = 'viewflow-lookup-actions';

	const locateBtn = doc.createElementNS('http://www.w3.org/1999/xhtml', 'button') as HTMLButtonElement;
	locateBtn.type = 'button';
	setLookupL10n(locateBtn, 'zbf-lookup-locate', '定位条目');
	locateBtn.onclick = async () => {
		locateBtn.disabled = true;
		try {
			const ok = await cb.onLocate(candidate.itemID);
			if (cb.isActive()) {
				setLookupL10n(
					stateEl,
					ok ? 'zbf-lookup-status-located' : 'zbf-lookup-status-locate-failed',
					ok ? '已定位' : '定位失败，请重试',
				);
			}
		} finally {
			locateBtn.disabled = false;
		}
	};

	const pdfBtn = doc.createElementNS('http://www.w3.org/1999/xhtml', 'button') as HTMLButtonElement;
	pdfBtn.type = 'button';
	setLookupL10n(pdfBtn, 'zbf-lookup-open-pdf', '打开 PDF');
	pdfBtn.onclick = async () => {
		pdfBtn.disabled = true;
		try {
			const opened = await cb.onOpenPdf(target || candidate.itemID);
			if (cb.isActive() && opened === 'failed') {
				setLookupL10n(stateEl, 'zbf-lookup-open-failed', 'Could not open this PDF');
			} else if (cb.isActive() && opened === 'missing') {
				setLookupL10n(stateEl, 'zbf-lookup-status-no-pdf', '未找到 PDF 附件');
			}
		} finally {
			pdfBtn.disabled = false;
		}
	};

	actRow.append(locateBtn, pdfBtn);
	if (cb.onCiteWord) {
		const citeBtn = doc.createElementNS('http://www.w3.org/1999/xhtml', 'button') as HTMLButtonElement;
		citeBtn.type = 'button';
		setLookupL10n(citeBtn, 'zbf-lookup-insert-word', 'Insert in Word');
		const insert = cb.onCiteWord;
		citeBtn.onclick = async () => {
			if (citeBtn.disabled) return;
			citeBtn.disabled = true;
			const zh = isChineseLocale(doc);
			stateEl.removeAttribute('data-l10n-id');
			stateEl.textContent = formatPendingReceipt('insert', zh).text;
			try {
				const result = await insert(candidate.itemID);
				if (cb.isActive()) stateEl.textContent = formatInsertReceipt(result, zh).text;
			} finally { citeBtn.disabled = false; }
		};
		actRow.appendChild(citeBtn);
	}
	if (onBack) {
		const back = doc.createElementNS('http://www.w3.org/1999/xhtml', 'button') as HTMLButtonElement;
		back.type = 'button';
		setLookupL10n(back, 'zbf-lookup-back-to-results', tLocale('返回结果', 'Back to results', doc));
		back.onclick = () => { if (cb.isActive() && card.isConnected) onBack(); };
		actRow.appendChild(back);
	}
	card.appendChild(actRow);
	statusDiv.appendChild(card);
	if (onBack) {
		head.tabIndex = -1;
		head.focus();
	}
}

export function renderLookupCandidatesList(
	doc: Document,
	statusDiv: HTMLElement,
	items: readonly LookupCandidate[],
	cb: LookupCardCallbacks,
): void {
	const pageSize = 24;
	const pageCount = Math.ceil(items.length / pageSize);
	const renderPage = (page: number, focusIndex?: number) => {
		if (!cb.isActive()) return;
		clearLookupResult(statusDiv);
		const heading = doc.createElementNS('http://www.w3.org/1999/xhtml', 'div');
		setLookupL10n(heading, 'zbf-lookup-candidates-heading', `Found ${items.length} matching references`, { count: items.length });
		const list = doc.createElementNS('http://www.w3.org/1999/xhtml', 'ul');
		let focusTarget: HTMLButtonElement | undefined;
		const pageStart = page * pageSize;
		items.slice(pageStart, pageStart + pageSize).forEach((candidate, index) => {
			const row = doc.createElementNS('http://www.w3.org/1999/xhtml', 'li');
			const btn = doc.createElementNS('http://www.w3.org/1999/xhtml', 'button') as HTMLButtonElement;
			btn.type = 'button';
			const item = cb.resolveItem(candidate);
			const journal = safeGetItemField(item, 'journalAbbreviation') || safeGetItemField(item, 'publicationTitle');
			const year = (safeGetItemField(item, 'year') || safeGetItemField(item, 'date')).slice(0, 4);
			const source = [journal, year].filter(Boolean).join(', ');
			renderLookupTitle(btn, safeGetItemField(item, 'title') || candidate.title || '');
			if (source) btn.appendChild(doc.createTextNode(` (${source})`));
			btn.onclick = () => {
				if (!btn.isConnected || !cb.isActive()) return;
				renderLookupItemCard(doc, statusDiv, candidate, tLocale('候选文献，请核对后定位', 'Verify this candidate before locating it', doc),
					'zbf-lookup-state-candidate', cb, () => renderPage(page, index));
			};
			row.appendChild(btn);
			list.appendChild(row);
			if (index === focusIndex) focusTarget = btn;
		});
		statusDiv.append(heading, list);
		if (pageCount > 1) {
			const controls = doc.createElementNS('http://www.w3.org/1999/xhtml', 'div');
			controls.className = 'viewflow-lookup-actions';
			const makePageButton = (label: string, fallback: string, delta: number) => {
				const button = doc.createElementNS('http://www.w3.org/1999/xhtml', 'button') as HTMLButtonElement;
				button.type = 'button';
				button.disabled = delta === 0 || page + delta < 0 || page + delta >= pageCount;
				setLookupL10n(button, label, fallback);
				button.onclick = () => {
					if (button.isConnected && !button.disabled) renderPage(page + delta, 0);
				};
				return button;
			};
			const progress = doc.createElementNS('http://www.w3.org/1999/xhtml', 'span');
			setLookupL10n(progress, 'zbf-lookup-result-page', `${page + 1} / ${pageCount}`, { page: page + 1, pages: pageCount });
			controls.append(makePageButton('zbf-lookup-page-first', tLocale('首页', 'First page', doc), -page),
				makePageButton('zbf-lookup-page-prev', tLocale('上一页', 'Previous page', doc), -1), progress,
				makePageButton('zbf-lookup-page-next', tLocale('下一页', 'Next page', doc), 1),
				makePageButton('zbf-lookup-page-last', tLocale('末页', 'Last page', doc), pageCount - 1 - page));
			statusDiv.appendChild(controls);
		}
		focusTarget?.focus();
	};
	renderPage(0);
}

export function readSystemClipboardText(): string {
	try {
		const hostServices = (globalThis as any).Services;
		const hostCc = (globalThis as any).Cc;
		const hostCi = (globalThis as any).Ci;
		if (hostServices?.clipboard && hostCc && hostCi) {
			const trans = hostCc['@mozilla.org/widget/transferable;1'].createInstance(hostCi.nsITransferable);
			trans.init?.(null);
			trans.addDataFlavor('text/plain');
			hostServices.clipboard.getData(trans, hostCi.nsIClipboard.kGlobalClipboard);
			const holder: { value?: { data?: string } } = {};
			trans.getTransferData('text/plain', holder);
			const txt = String(holder.value?.data || '').trim();
			if (txt) return txt;
		}
	} catch { /* fallback below */ }
	try {
		return String((globalThis as any).Zotero?.Utilities?.Internal?.getClipboardText?.() || '').trim();
	} catch {
		return '';
	}
}

function pickVisibleElement<T extends HTMLElement>(doc: Document, selector: string): T | null {
	const list = Array.from(doc.querySelectorAll?.(selector) || []) as T[];
	if (!list.length) return doc.querySelector(selector) as T | null;
	return list.find((el) => !el.hidden && !el.closest?.('[hidden]') && (el.offsetParent !== null || typeof el.offsetParent === 'undefined')) || list[0];
}

export function openCitationLookupInWindow(doc: Document | null | undefined, query: string): boolean {
	if (!doc) return false;
	const navBtn = pickVisibleElement<HTMLElement>(doc, '[data-pane*="bridgeflow-citation-lookup"]');
	if (navBtn && typeof navBtn.click === 'function') navBtn.click();
	const input = pickVisibleElement<HTMLInputElement>(doc, '.viewflow-lookup-input');
	if (!input) return false;
	input.value = query;
	const container = input.closest?.('.viewflow-lookup-container') as HTMLElement | null;
	const clearBtn = input.parentElement?.querySelector('.viewflow-lookup-clear') as HTMLButtonElement | null;
	if (clearBtn) clearBtn.hidden = !query;
	const searchBtn = (container?.querySelector('.viewflow-lookup-search') || pickVisibleElement<HTMLButtonElement>(doc, '.viewflow-lookup-search')) as HTMLButtonElement | null;
	if (searchBtn && typeof searchBtn.click === 'function') searchBtn.click();
	input.focus?.();
	return true;
}
