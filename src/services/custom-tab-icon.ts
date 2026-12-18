const HTML_NS = 'http://www.w3.org/1999/xhtml';

/**
 * Registers a CSS rule for a Zotero tab icon (`data-item-type`) using an inline SVG data URI.
 */
export function ensureCustomTabIconStyle(doc: Document | null | undefined, iconKey: string, svgMarkup: string): void {
	if (!doc) return;
	const styleId = `zbf-tab-icon-style-${iconKey}`;
	const head = doc.head || doc.documentElement;
	if (!head || doc.getElementById?.(styleId)) return;
	const encoded = encodeURIComponent(svgMarkup.replace(/\s+/g, ' ').trim());
	const style = doc.createElementNS(HTML_NS, 'style');
	style.id = styleId;
	style.textContent = `.icon-item-type[data-item-type="${iconKey}"],.tab-icon[data-item-type="${iconKey}"]{width:16px;height:16px;background:url("data:image/svg+xml;charset=utf-8,${encoded}") no-repeat center/contain !important;}`;
	head.appendChild(style);
}
