import { isChineseLocale, tLocale } from '../../../kernel/locale.ts';
import type { WordInsertResultPayload } from '../../../kernel/types.ts';
import { formatInsertReceipt, formatPendingReceipt } from '../word-panel/word-cite-panel-model.ts';
import { safeGetItemField } from '../../../services/item-resolution.ts';
import type { LookupCandidate } from './citation-lookup-engine.ts';
import { clearLookupResult, renderLookupTitle, setLookupL10n } from '../csl-preview/inspector-styles.ts';

export interface LookupCardCallbacks {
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
	card.appendChild(actRow);
	statusDiv.appendChild(card);
}

export function renderLookupCandidatesList(
	doc: Document,
	statusDiv: HTMLElement,
	items: readonly LookupCandidate[],
	cb: LookupCardCallbacks,
): void {
	clearLookupResult(statusDiv);
	const heading = doc.createElementNS('http://www.w3.org/1999/xhtml', 'div');
	setLookupL10n(heading, 'zbf-lookup-candidates-heading', `找到 ${items.length} 篇可能匹配的文献，请点击选择：`, { count: items.length });
	statusDiv.appendChild(heading);

	const list = doc.createElementNS('http://www.w3.org/1999/xhtml', 'ul') as HTMLElement;
	for (const c of items) {
		const row = doc.createElementNS('http://www.w3.org/1999/xhtml', 'li');
		const btn = doc.createElementNS('http://www.w3.org/1999/xhtml', 'button') as HTMLButtonElement;
		btn.type = 'button';
		const tObj = cb.resolveItem(c);
		const j = safeGetItemField(tObj, 'journalAbbreviation') || safeGetItemField(tObj, 'publicationTitle') || '';
		const y = (safeGetItemField(tObj, 'year') || safeGetItemField(tObj, 'date')).slice(0, 4);
		const suffix = j || y ? ` (${[j, y].filter(Boolean).join(', ')})` : '';
		renderLookupTitle(btn, safeGetItemField(tObj, 'title') || c.title || '');
		if (suffix) btn.appendChild(doc.createTextNode(suffix));
		btn.onclick = () => renderLookupItemCard(doc, statusDiv, c, '候选文献，请核对后定位', 'zbf-lookup-state-candidate', cb);
		row.appendChild(btn);
		list.appendChild(row);
	}
	statusDiv.appendChild(list);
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
