import { isChineseLocale } from '../../../kernel/locale.ts';
import type { PluginKernel } from '../../../kernel/plugin-kernel.ts';
import type { MarginAnnotationItem } from '../../../services/annotations/margin-layout.ts';
import { formatAnnotationLinkMarkdown } from '../../../services/annotations/annotation-link-parser.ts';
import { resolveGroupIdForLibrary, type ReaderPdfSurface } from '../../../services/host/reader-margin-adapter.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';

export interface MarginCardActionDeps {
	readonly doc: Document;
	readonly kernel: PluginKernel;
	readonly surface: ReaderPdfSurface;
	readonly item: MarginAnnotationItem;
	readonly onCopyAnnotationLink?: (md: string, label: string) => void;
	readonly onCopyQuoteCitation?: (item: MarginAnnotationItem, markdownMode: boolean) => Promise<boolean> | boolean;
	readonly onPinAnnotation?: (item: MarginAnnotationItem) => Promise<boolean> | boolean;
}

export function flashMarginActionButton(btn: HTMLButtonElement, restoreIcon: string): void {
	btn.textContent = '✓';
	btn.style.color = '#16a34a';
	setTimeout(() => {
		if (!btn.isConnected) return;
		btn.textContent = restoreIcon;
		btn.style.color = '';
	}, 1200);
}

export function makeMarginActionButton(
	doc: Document,
	icon: string,
	title: string,
	onClick: (btn: HTMLButtonElement, ev: MouseEvent) => void,
): HTMLButtonElement {
	const btn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
	btn.type = 'button';
	btn.className = 'zbf-mc-act-btn';
	btn.title = title;
	btn.textContent = icon;
	btn.addEventListener('click', (ev) => {
		ev.stopPropagation();
		onClick(btn, ev as MouseEvent);
	});
	return btn;
}

export function buildMarginCardActionsBar(deps: MarginCardActionDeps): HTMLElement {
	const { doc, kernel, surface, item } = deps;
	const zh = isChineseLocale(doc);
	const acts = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
	acts.className = 'zbf-mc-actions';

	if (deps.onCopyQuoteCitation) {
		acts.appendChild(
			makeMarginActionButton(
				doc,
				'❝',
				zh
					? '带引文复制摘录（按住 Shift 复制 Markdown 引用块）'
					: 'Copy quote with in-text citation (Shift+Click for Markdown)',
				(btn, ev) => {
					void Promise.resolve(deps.onCopyQuoteCitation?.(item, Boolean(ev.shiftKey))).then((ok) => {
						if (ok) flashMarginActionButton(btn, '❝');
					});
				},
			),
		);
	}

	acts.appendChild(
		makeMarginActionButton(
			doc,
			'🔗',
			zh ? '复制批注互链（zotero://）' : 'Copy annotation link (zotero://)',
			(btn) => {
				const md = formatAnnotationLinkMarkdown({
					itemKey: surface.attachmentKey,
					annotationKey: item.key,
					page: item.pageIndex + 1,
					groupID: resolveGroupIdForLibrary(surface.libraryID),
					label: `P.${item.pageLabel} ${item.colorLabel}`,
				});
				deps.onCopyAnnotationLink?.(md, item.colorLabel);
				flashMarginActionButton(btn, '🔗');
			},
		),
	);

	if (deps.onPinAnnotation && kernel.prefs.get('visualNotes.figurePin.enable')) {
		acts.appendChild(
			makeMarginActionButton(
				doc,
				'📌',
				zh ? '钉住为悬浮对照窗（跨页常驻查看）' : 'Pin as floating reference card',
				(btn) => {
					void Promise.resolve(deps.onPinAnnotation?.(item)).then((ok) => {
						if (ok) flashMarginActionButton(btn, '📌');
					});
				},
			),
		);
	}

	return acts;
}
