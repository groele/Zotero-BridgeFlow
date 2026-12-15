import { tLocale } from '../../../kernel/locale.ts';
import type { PluginKernel } from '../../../kernel/plugin-kernel.ts';
import type { UnifiedClipboardService } from '../../../services/clipboard-service.ts';
import { getHostTabs } from '../../../services/host/index.ts';
import { resolvePdfAttachments } from '../../../services/item-resolution.ts';
import { appendNotFoundIdentifierActions } from './citation-batch-lookup.ts';
import type { ParsedCitation } from './citation-lookup-parser.ts';
import { clearLookupResult, setLookupL10n } from '../csl-preview/inspector-styles.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';

export interface LookupEmptyGuideCallbacks {
	readonly onPasteAndSearch: () => void;
	readonly onTrySample: (sample: string) => void;
	readonly onClear: () => void;
}

export function renderLookupEmptyGuide(
	doc: Document,
	statusDiv: HTMLElement,
	cb: LookupEmptyGuideCallbacks,
): void {
	clearLookupResult(statusDiv);
	const box = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
	box.className = 'viewflow-lookup-guide';

	const title = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
	title.className = 'viewflow-lookup-guide-title';
	setLookupL10n(title, 'zbf-lookup-guide-title', tLocale('支持以下格式快速反查', 'Supported citation formats', doc));

	const tips = doc.createElementNS(HTML_NS, 'ul') as HTMLElement;
	tips.className = 'viewflow-lookup-guide-list';
	const entries: Array<[string, string, string]> = [
		['zbf-lookup-guide-doi', 'DOI / arXiv：如 10.1038/... 或 arXiv:2303.08774', 'DOI / arXiv: e.g. 10.1038/... or arXiv:2303.08774'],
		['zbf-lookup-guide-compact', '紧凑引文：期刊 + 年份 + 卷期/页码（如 Nature 2021, 596, 583）', 'Compact: Journal + Year + Vol/Page (e.g. Nature 2021, 596, 583)'],
		['zbf-lookup-guide-batch', '批量反查：粘贴多行参考文献一次匹配并批量定位', 'Batch: Paste multiple lines to match & locate together'],
	];
	for (const [id, zhTxt, enTxt] of entries) {
		const li = doc.createElementNS(HTML_NS, 'li') as HTMLElement;
		setLookupL10n(li, id, tLocale(zhTxt, enTxt, doc));
		tips.appendChild(li);
	}

	const actions = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
	actions.className = 'viewflow-lookup-actions';
	const pasteBtn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
	pasteBtn.type = 'button';
	setLookupL10n(pasteBtn, 'zbf-lookup-guide-paste', tLocale('转到输入框粘贴引文', 'Go to search box to paste', doc));
	pasteBtn.onclick = () => cb.onPasteAndSearch();

	const sampleBtn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
	sampleBtn.type = 'button';
	setLookupL10n(sampleBtn, 'zbf-lookup-guide-sample', tLocale('填入示例', 'Try Sample', doc));
	sampleBtn.onclick = () => cb.onTrySample('Nature 2021, 596, 583');

	actions.append(pasteBtn, sampleBtn);
	box.append(title, tips, actions);
	statusDiv.appendChild(box);
}

export function renderLookupNotFoundGuide(opts: {
	readonly doc: Document;
	readonly statusDiv: HTMLElement;
	readonly parsed: ParsedCitation | null;
	readonly recognized: boolean;
	readonly clipboard?: UnifiedClipboardService;
	readonly onClear: () => void;
	readonly onPasteAndSearch: () => void;
}): void {
	const { doc, statusDiv, parsed, recognized, clipboard, onClear, onPasteAndSearch } = opts;
	clearLookupResult(statusDiv);

	const msg = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
	msg.className = 'viewflow-lookup-guide-title';
	if (!recognized) {
		setLookupL10n(
			msg,
			'zbf-lookup-status-unrecognized',
			tLocale('无法识别引文结构，请提供包含期刊、年份、卷号与页码（或 DOI/arXiv）的引文。', 'Could not recognize citation structure. Provide journal, year, volume/pages, or DOI/arXiv.', doc),
		);
	} else {
		const journalLabel = parsed?.journalText || parsed?.doi || parsed?.arxiv || '-';
		const yearLabel = String(parsed?.year || '-');
		setLookupL10n(
			msg,
			'zbf-lookup-status-not-found',
			tLocale(`未在当前文库中找到匹配项 (解析: ${journalLabel}, ${yearLabel})`, `No match found in current library (parsed: ${journalLabel}, ${yearLabel})`, doc),
			{ journal: journalLabel, year: yearLabel },
		);
	}

	const hint = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
	hint.className = 'viewflow-lookup-guide-hint';
	setLookupL10n(
		hint,
		'zbf-lookup-notfound-hint',
		tLocale('建议：确认目标文库是否正确，或精简为「作者 + 年份 + 首页码 / DOI」后重试。', 'Tip: Check the selected library or simplify to "Author + Year + First Page / DOI".', doc),
	);

	const quickRow = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
	quickRow.className = 'viewflow-lookup-actions';
	const retryPasteBtn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
	retryPasteBtn.type = 'button';
	setLookupL10n(retryPasteBtn, 'zbf-lookup-guide-paste', tLocale('转到输入框粘贴引文', 'Go to search box to paste', doc));
	retryPasteBtn.onclick = () => onPasteAndSearch();

	const clearBtn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
	clearBtn.type = 'button';
	setLookupL10n(clearBtn, 'zbf-lookup-clear', tLocale('清空引文输入', 'Clear citation input', doc));
	clearBtn.onclick = () => onClear();

	quickRow.append(retryPasteBtn, clearBtn);
	statusDiv.append(msg, hint, quickRow);
	if (parsed) {
		appendNotFoundIdentifierActions({ doc, statusDiv, parsed, clipboard });
	}
}

export async function openLookupItemPdf(kernel: PluginKernel, itemOrId: unknown, win?: Window | null): Promise<'opened' | 'missing' | 'failed'> {
	try {
		const zotero = (globalThis as { Zotero?: { Items?: { getAsync?: (id: number) => Promise<unknown> }; getMainWindows?: () => Window[]; Reader?: { open?: (id: number) => Promise<unknown> } } }).Zotero;
		const item = (typeof itemOrId === 'number' ? await zotero?.Items?.getAsync?.(itemOrId) : itemOrId) as { id?: number } | null;
		const [first] = await resolvePdfAttachments(item);
		if (!first) return 'missing';
		if (kernel.prefs.get('fusion.lookupJumpExistingTab') && item?.id) {
			const port = kernel.ports.get('workspace');
			if (port) {
				try {
					const result = await port.focusOrOpenItem({ itemID: item.id, attachmentID: first.id, preferExistingTab: true, assignToActiveGroup: true }, win ?? undefined);
					if (result === 'opened' || result === 'focused') return 'opened';
				} catch { /* A reader may already have been created before grouping failed. */ }
			}
			for (const owner of new Set([win, ...(zotero?.getMainWindows?.() || [])])) {
				const tab = getHostTabs(owner).find(t => t.type === 'reader' && t.data?.itemID === first.id);
				const tabsApi = (owner as { Zotero_Tabs?: { select?: (id: string) => void } } | null | undefined)?.Zotero_Tabs;
				if (tab && typeof tabsApi?.select === 'function') {
					tabsApi.select(tab.id);
					owner?.focus?.();
					return 'opened';
				}
			}
		}
		if (!zotero?.Reader?.open) return 'failed';
		await zotero.Reader.open(first.id);
		return 'opened';
	} catch { return 'failed'; }
}
