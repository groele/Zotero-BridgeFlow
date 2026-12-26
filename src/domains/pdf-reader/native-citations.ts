import { tLocale } from '../../kernel/locale.ts';
import type { InspectorLookupCandidate } from '../../kernel/domain-ports.ts';
import { makeAbortController } from '../../services/pdf-cover-queue.ts';
import type { CitationPreviewCardHandlers } from './citation-preview-card.ts';

const NS = 'http://www.w3.org/1999/xhtml';
const selector = '.citation-popup .reference-row';
type Lookup = (query: string, signal: AbortSignal) => Promise<readonly InspectorLookupCandidate[]>;

export function referenceQuery(text: string, href: string): string {
	const doi = href.match(/^https?:\/\/(?:dx\.)?doi\.org\/(10\.\d{4,9}\/[^?#\s]+)/i)?.[1];
	if (doi) {
		try { return decodeURIComponent(doi); } catch { /* use visible reference */ }
	}
	return text.replace(/^\s*\[\d+\]\s*/, '').trim();
}

export function reliableMatch(items: readonly InspectorLookupCandidate[]) {
	const exact = items.filter(x => x.itemID > 0 && ['doi', 'physical-exact', 'history-exact'].includes(x.source));
	return exact.length === 1 ? exact[0] : undefined;
}

export function bindNativeCitations(doc: Document, handlers: CitationPreviewCardHandlers, lookup: Lookup, suppress: () => void) {
	const Observer = doc.defaultView?.MutationObserver;
	if (!Observer || !doc.body) return () => {};
	const tr = (zh: string, en: string) => tLocale(zh, en, doc);
	let bar: HTMLElement | undefined;
	let request: AbortController | undefined;
	let signature = '';
	let disposed = false;
	const reset = () => {
		request?.abort();
		bar?.remove();
		bar = undefined;
		signature = '';
	};
	const refresh = () => {
		if (disposed) return;
		const rows = Array.from(doc.querySelectorAll(selector));
		const host = rows[0]?.parentElement;
		if (!host) { reset(); return; }
		const entries = rows.filter(row => row.parentElement === host).map(row => {
			const text = row.textContent?.trim() || '';
			return { text, query: referenceQuery(text, row.querySelector('a[href*="doi.org/"]')?.getAttribute('href') || '') };
		}).filter(x => x.query);
		if (!entries.length) { reset(); return; }
		const next = JSON.stringify(entries);
		if (bar?.parentElement === host && signature === next) return;
		reset();
		suppress();
		signature = next;
		const footer = doc.createElementNS(NS, 'div');
		bar = footer;
		footer.className = 'zbf-native-citation';
		footer.style.cssText = 'position:sticky;bottom:0;z-index:1;background:var(--material-background,Canvas);display:flex;align-items:center;gap:5px;flex-wrap:wrap;padding:6px 8px;border-top:1px solid var(--fill-quinary,#8884);font:12px system-ui;color:inherit';
		const actions = doc.createElementNS(NS, 'div');
		actions.style.cssText = 'display:flex;gap:5px;flex-wrap:wrap';
		const button = (label: string, fn: () => void) => {
			const el = doc.createElementNS(NS, 'button') as HTMLButtonElement;
			el.type = 'button';
			el.textContent = label;
			el.style.cssText = 'font:inherit;color:inherit;background:var(--fill-quinary,#8882);padding:3px 7px;border:0;border-radius:4px;cursor:pointer';
			el.addEventListener('click', event => { event.stopPropagation(); if (!disposed && footer.isConnected) fn(); });
			actions.append(el);
		};
		const show = async (index: number) => {
			request?.abort();
			const controller = makeAbortController(doc.defaultView);
			request = controller;
			const { text, query } = entries[index];
			actions.textContent = tr('正在匹配…', 'Matching…');
			let match;
			try { match = reliableMatch(await lookup(query, controller.signal)); } catch { /* manual lookup remains available */ }
			if (disposed || controller.signal.aborted || !footer.isConnected) return;
			actions.replaceChildren();
			if (match) {
				const { itemID, item } = match;
				button(tr('打开阅读', 'Open PDF'), () => handlers.onOpenPdf(itemID));
				button(tr('定位文献', 'Show in Library'), () => handlers.onLocateLibrary(itemID));
				if (item) button(tr('复制引文', 'Copy Citation'), () => handlers.onCopyCitation(item));
			} else {
				if (handlers.onOpenLookup) button(tr('反查文献', 'Look Up'), () => handlers.onOpenLookup?.(query));
				button(tr('复制原文', 'Copy Text'), () => handlers.onCopyText(text));
			}
		};
		if (entries.length > 1) {
			const select = doc.createElementNS(NS, 'select') as HTMLSelectElement;
			select.setAttribute('aria-label', tr('选择引文', 'Select reference'));
			select.style.cssText = 'max-width:90px;font:inherit;color:inherit';
			entries.forEach(({ text }, i) => {
				const option = doc.createElementNS(NS, 'option');
				option.textContent = text.match(/^\[\d+\]/)?.[0] || String(i + 1);
				option.title = text;
				select.append(option);
			});
			select.addEventListener('change', () => { if (!disposed && select.selectedIndex >= 0) void show(select.selectedIndex); });
			footer.append(select);
		}
		footer.append(actions);
		host.append(footer);
		void show(0);
	};
	const observer = new Observer(records => {
		if (disposed) return;
		if (bar && !bar.isConnected || records.some(r =>
			(r.target.nodeType === 3 ? r.target.parentElement : r.target as Element)?.closest?.('.reference-row,.citation-popup') && !bar?.contains(r.target)
			|| Array.from(r.addedNodes).some(n => (n as Element).matches?.('.citation-popup') || (n as Element).querySelector?.('.citation-popup'))
		)) refresh();
	});
	observer.observe(doc.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['href'] });
	refresh();
	return () => { disposed = true; observer.disconnect(); reset(); };
}
