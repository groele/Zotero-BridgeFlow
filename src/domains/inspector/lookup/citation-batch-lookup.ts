import { isChineseLocale } from '../../../kernel/locale.ts';
import type { UnifiedClipboardService } from '../../../services/clipboard-service.ts';
import { clearLookupResult } from '../csl-preview/inspector-styles.ts';
import type { CitationLookupEngine, LookupCandidate, RichLookupOutcome } from './citation-lookup-engine.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';

export function splitBatchLookupLines(raw: string): string[] {
	const lines = String(raw || '')
		.split(/\r?\n+/)
		.map((l) => l.trim())
		.filter((l) => l.length >= 8);
	return lines.length >= 2 ? lines : [];
}

export function buildExternalIdentifierLink(parsed?: { readonly doi?: string; readonly arxiv?: string } | null): {
	readonly kind: 'doi' | 'arxiv';
	readonly id: string;
	readonly url: string;
} | null {
	const doi = String(parsed?.doi || '').trim();
	if (doi) {
		return { kind: 'doi', id: doi, url: `https://doi.org/${encodeURIComponent(doi).replace(/%2F/gi, '/')}` };
	}
	const arxiv = String(parsed?.arxiv || '').trim().replace(/^arxiv:\s*/i, '');
	if (arxiv) {
		return { kind: 'arxiv', id: arxiv, url: `https://arxiv.org/abs/${encodeURIComponent(arxiv)}` };
	}
	return null;
}

export function appendNotFoundIdentifierActions(opts: {
	readonly doc: Document;
	readonly statusDiv: HTMLElement;
	readonly parsed?: { readonly doi?: string; readonly arxiv?: string } | null;
	readonly clipboard?: UnifiedClipboardService;
}): void {
	const link = buildExternalIdentifierLink(opts.parsed);
	if (!link) return;
	const { doc, statusDiv } = opts;
	const zh = isChineseLocale(doc);
	const row = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
	row.className = 'viewflow-lookup-actions';
	row.style.marginTop = '6px';

	const openBtn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
	openBtn.type = 'button';
	openBtn.textContent = link.kind === 'doi'
		? (zh ? '在浏览器打开 DOI ↗' : 'Open DOI ↗')
		: (zh ? '在浏览器打开 arXiv ↗' : 'Open arXiv ↗');
	openBtn.title = link.url;
	openBtn.addEventListener('click', () => {
		try {
			(globalThis as unknown as { Zotero?: { launchURL?: (u: string) => void } }).Zotero?.launchURL?.(link.url);
		} catch { /* ignore */ }
	});

	const copyBtn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
	copyBtn.type = 'button';
	const origLabel = zh ? `复制 ${link.kind.toUpperCase()}` : `Copy ${link.kind.toUpperCase()}`;
	copyBtn.textContent = origLabel;
	copyBtn.addEventListener('click', () => {
		const ok = Boolean(opts.clipboard?.writePayload('', link.id, true));
		copyBtn.textContent = ok ? (zh ? '✓ 已复制' : '✓ Copied') : (zh ? '✕ 失败' : '✕ Failed');
		doc.defaultView?.setTimeout?.(() => { if (copyBtn.isConnected) copyBtn.textContent = origLabel; }, 1400);
	});

	row.append(openBtn, copyBtn);
	statusDiv.appendChild(row);
}

export interface BatchLookupLineResult {
	readonly raw: string;
	readonly outcome: RichLookupOutcome;
	readonly best?: LookupCandidate;
}

function isVerified(entry: BatchLookupLineResult): boolean {
	return entry.outcome.candidates.length === 1 && Boolean(entry.best && entry.best.itemID > 0 &&
		(entry.best.source === 'doi' || entry.best.source === 'physical-exact'));
}

export async function executeBatchLookup(opts: {
	readonly explain?: boolean;
	readonly skipped?: number;
	readonly lines: readonly string[];
	readonly doc: Document;
	readonly statusDiv: HTMLElement;
	readonly engine: CitationLookupEngine;
	readonly libraryID?: number;
	readonly useHistory: boolean;
	readonly signal: AbortSignal;
	readonly isActive: () => boolean;
	readonly onLocate: (itemID: number) => Promise<boolean> | boolean;
	readonly onSelectAll: (itemIDs: readonly number[]) => void;
	readonly onCiteWord?: (itemIDs: readonly number[]) => Promise<unknown>;
}): Promise<void> {
	const { lines, doc, statusDiv, engine, libraryID, useHistory, signal, isActive } = opts;
	const zh = isChineseLocale(doc);
	clearLookupResult(statusDiv);
	statusDiv.textContent = zh
		? `正在批量反查 ${lines.length} 条引文…`
		: `Looking up ${lines.length} citations…`;

	const results: BatchLookupLineResult[] = [];
	const matched = new Set<number>();
	let verified = 0;
	for (const line of lines) {
		if (signal.aborted || !isActive()) return;
		if (results.length && results.length % 20 === 0) {
			statusDiv.textContent = zh ? `正在反查 · ${results.length} / ${lines.length}` : `Checking · ${results.length} / ${lines.length}`;
			await new Promise<void>(done => setTimeout(done, 0));
			if (signal.aborted || !isActive()) return;
		}
		// History is useful for navigation, but cannot establish library-wide uniqueness.
		let outcome = await engine.resolveRich(line, { libraryID, signal, useHistory });
		if (outcome.historyMatched && !signal.aborted && isActive()) {
			const live = await engine.resolveRich(line, { libraryID, signal, useHistory: false });
			if (live.candidates.length) outcome = live;
		}
		const best = outcome.candidates[0];
		const entry = { raw: line, outcome, best };
		results.push(entry);
		if (isVerified(entry)) { matched.add(best.itemID); verified++; }
	}
	if (signal.aborted || !isActive()) return;
	const matchedIDs = [...matched];
	const skipped = opts.skipped ?? 0;
	clearLookupResult(statusDiv);

	const card = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
	card.className = 'viewflow-lookup-card';
	const head = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
	head.className = 'viewflow-lookup-card-head';
	head.textContent = zh
		? `批量反查完成：核实 ${verified} / ${results.length} 条 · 去重 ${matchedIDs.length} 篇${skipped ? ` · 略过短行 ${skipped}` : ""}`
		: `Batch lookup: verified ${verified} / ${results.length} · ${matchedIDs.length} unique${skipped ? ` · ${skipped} short lines skipped` : ""}`;
	card.appendChild(head);

	const ul = doc.createElementNS(HTML_NS, 'ul');
	for (const [index, entry] of results.entries()) {
		if (index && index % 100 === 0) {
			await new Promise<void>(done => setTimeout(done, 0));
			if (signal.aborted || !isActive()) return;
		}
		const li = doc.createElementNS(HTML_NS, 'li');
		const btn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
		btn.type = 'button';
		if (entry.best) {
			btn.textContent = `✓ ${entry.best.title || entry.raw.slice(0, 64)}`;
			btn.addEventListener('click', () => { void opts.onLocate(entry.best!.itemID); });
		} else {
			const ext = buildExternalIdentifierLink(entry.outcome.parsed);
			btn.textContent = ext
				? `✕ ${entry.raw.slice(0, 56)} (${ext.kind.toUpperCase()} ↗)`
				: `✕ ${entry.raw.slice(0, 64)}`;
			if (ext) {
				btn.addEventListener('click', () => {
					try { (globalThis as unknown as { Zotero?: { launchURL?: (u: string) => void } }).Zotero?.launchURL?.(ext.url); } catch { /* ignore */ }
				});
			} else {
				btn.disabled = true;
			}
		}
		if (entry.best) {
			const eligible = isVerified(entry);
			btn.textContent = (eligible ? '✓ ' : '△ ') + entry.best.title + (opts.explain === false ? '' : ' · ' + entry.best.source + ' · ' + entry.best.score)
				+ (eligible ? '' : (zh ? ' · 需核实，已排除' : ' · Review, excluded'));
			li.appendChild(btn);
			for (const other of entry.outcome.candidates.slice(1)) {
				const alt = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
				alt.type = 'button';
				alt.textContent = other.title + (opts.explain === false ? '' : ' · ' + other.source + ' · ' + other.score);
				alt.onclick = () => { void opts.onLocate(other.itemID); };
				li.appendChild(alt);
			}
		} else {
			li.appendChild(btn);
		}
		ul.appendChild(li);
	}
	card.appendChild(ul);

	if (matchedIDs.length > 0) {
		const bar = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
		bar.className = 'viewflow-lookup-actions';
		bar.style.marginTop = '6px';
		const selBtn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
		selBtn.type = 'button';
		selBtn.textContent = zh ? `选中全部命中 (${matchedIDs.length})` : `Select Matched (${matchedIDs.length})`;
		selBtn.addEventListener('click', () => opts.onSelectAll(matchedIDs));
		bar.appendChild(selBtn);
		if (opts.onCiteWord) {
			const citeBtn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
			citeBtn.type = 'button';
			const origLabel = zh ? `批量插入 Word (${matchedIDs.length})` : `Insert to Word (${matchedIDs.length})`;
			citeBtn.textContent = origLabel;
			const insertWord = opts.onCiteWord;
			citeBtn.addEventListener('click', async () => {
				if (citeBtn.disabled || !isActive() || signal.aborted) return;
				if (!doc.defaultView?.confirm(zh ? '确认将唯一精确命中插入 Word？' : 'Insert unique exact matches into Word?')) return;
				citeBtn.disabled = true;
				citeBtn.textContent = zh ? '正在插入 Word…' : 'Inserting…';
				try {
					if (!isActive() || signal.aborted) return;
					await insertWord(matchedIDs);
					if (citeBtn.isConnected) citeBtn.textContent = zh ? '✓ 已触发插入' : '✓ Sent to Word';
				} catch {
					if (citeBtn.isConnected) citeBtn.textContent = zh ? '✕ 插入失败' : '✕ Failed';
				} finally {
					doc.defaultView?.setTimeout?.(() => {
						if (citeBtn.isConnected) { citeBtn.textContent = origLabel; citeBtn.disabled = false; }
					}, 1400) ?? (citeBtn.disabled = false);
				}
			});
			bar.appendChild(citeBtn);
		}
		card.appendChild(bar);
	}
	statusDiv.appendChild(card);
}
