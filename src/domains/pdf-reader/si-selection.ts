import { tLocale } from '../../kernel/locale.ts';
import { parseFigureReference, type FigureMatchCandidate } from '../../services/pdf-figures/figure-si-parser.ts';

export function selectedFigure(text: string): string | undefined {
	const clean = text.normalize('NFKC').trim().replace(/^[([【“]+|[)\]】”.,;。；]+$/gu, '').trim()
		.replace(/^(?:see|refer to|见|参见)\s*/i, '').replace(/\s+/g, ' ');
	const ref = parseFigureReference(clean);
	// The manual parser tolerates surrounding prose. For a silent jump require a full match.
	return ref && ref.matchedText === clean ? clean : undefined;
}

export function describeFigure(candidate: FigureMatchCandidate): string {
	const snippet = candidate.entry.caption.replace(/\s+/g, ' ').trim();
	return [candidate.entry.label, 'p.' + candidate.pageNumber, candidate.filename || candidate.attachmentTitle,
		snippet.length > 104 ? snippet.slice(0, 103) + '…' : snippet].filter(Boolean).join(' · ');
}

export function showSearchProgress(win: Window, ctrl: AbortController) {
	const doc = win.document;
	const initial = tLocale('正在查找图注…', 'Looking for captions…', doc);
	let label = initial;
	let panel: HTMLElement | undefined;
	let status: HTMLElement | undefined;
	const timer = win.setTimeout(() => {
		if (win.closed || ctrl.signal.aborted) return;
		const make = (tag: string) => doc.createElementNS('http://www.w3.org/1999/xhtml', tag) as HTMLElement;
		panel = make('div');
		panel.style.cssText = 'position:fixed;right:20px;top:82px;z-index:2147483645;display:flex;align-items:center;gap:12px;max-width:min(440px,80vw);padding:10px 14px;font:13px/1.5 system-ui;color:var(--fill-primary,CanvasText);background:var(--color-background,Canvas);border:1px solid var(--color-border,GrayText);border-radius:9px;box-shadow:0 6px 24px #0002';
		status = make('span');
		status.setAttribute('role', 'status');
		status.style.cssText = 'overflow:hidden;white-space:nowrap;text-overflow:ellipsis';
		status.textContent = label;
		const cancel = make('button');
		cancel.style.cssText = 'flex:none;font:inherit;cursor:pointer';
		cancel.textContent = tLocale('取消', 'Cancel', doc);
		cancel.addEventListener('click', () => ctrl.abort(), { signal: ctrl.signal });
		panel.append(status, cancel);
		doc.documentElement.append(panel);
	}, 450);
	const close = () => { win.clearTimeout(timer); panel?.remove(); };
	ctrl.signal.addEventListener('abort', close, { once: true });
	return {
		close,
		update(text: string) { label = text; if (status) status.textContent = text; },
	};
}

export function chooseFigure(win: Window, choices: readonly FigureMatchCandidate[], signal: AbortSignal): Promise<number> {
	return new Promise(resolve => {
		if (win.closed || signal.aborted) return resolve(0);
		const doc = win.document;
		const make = (tag: string) => doc.createElementNS('http://www.w3.org/1999/xhtml', tag) as HTMLElement;
		const panel = make('div');
		const controller = new ((win as Window & typeof globalThis).AbortController ?? globalThis.AbortController)();
		const opts = { signal: controller.signal };
		const close = (choice = 0) => {
			controller.abort();
			panel.remove();
			win.clearTimeout(timer);
			resolve(choice);
		};
		const timer = win.setTimeout(() => close(), 60000);
		panel.setAttribute('role', 'group');
		const heading = tLocale('选择匹配图表', 'Choose a figure', doc);
		panel.setAttribute('aria-label', heading);
		panel.style.cssText = 'position:fixed;top:82px;right:20px;z-index:2147483645;background:var(--color-background,Canvas);color:var(--fill-primary,CanvasText);border:1px solid var(--color-border,GrayText);border-radius:9px;padding:12px;max-width:min(440px,80vw);max-height:45vh;overflow:auto;font:14px system-ui;box-shadow:0 6px 24px #0002;';
		const header = make('strong');
		header.textContent = heading;
		header.style.cssText = 'font-size:13px;font-weight:600;line-height:26px';
		panel.append(header);
		const cancel = make('button');
		cancel.textContent = tLocale('取消', 'Cancel', doc);
		cancel.style.cssText = 'float:right;margin-inline-start:15px;color:var(--accent-blue,LinkText);border:0;background:transparent;cursor:pointer;font:inherit;';
		cancel.addEventListener('click', () => close(), opts);
		panel.append(cancel);
		choices.forEach((candidate, index) => {
			const row = make('button');
			row.textContent = describeFigure(candidate);
			row.style.cssText = 'display:block;clear:both;max-width:100%;width:100%;text-align:start;border:0;border-radius:5px;color:inherit;font:13px/1.5 system-ui;padding:8px 10px;background:var(--fill-quinary,ButtonFace);margin-top:5px;cursor:pointer;white-space:normal;overflow-wrap:anywhere;';
			row.addEventListener('mouseenter', () => { row.style.background = 'var(--accent-blue10,ButtonFace)'; }, opts);
			row.addEventListener('mouseleave', () => { row.style.background = 'var(--fill-quinary,ButtonFace)'; }, opts);
			row.addEventListener('click', () => close(index + 1), opts);
			panel.append(row);
		});
		doc.documentElement.append(panel);
		doc.addEventListener('pointerdown', e => { if (!e.composedPath().includes(panel)) close(); }, { ...opts, capture: true });
		win.addEventListener('keydown', e => { if (e.key === 'Escape') close(); }, opts);
		win.addEventListener('unload', () => close(), opts);
		signal.addEventListener('abort', () => close(), opts);
	});
}
