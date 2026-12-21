const HTML_NS = 'http://www.w3.org/1999/xhtml';

/**
 * Registers or updates a CSS rule for a Zotero tab icon (`data-item-type`) using an inline SVG data URI.
 */
export function ensureCustomTabIconStyle(doc: Document | null | undefined, iconKey: string, svgMarkup: string): void {
	if (!doc || !iconKey) return;
	const styleId = `zbf-tab-icon-style-${iconKey}`;
	const encoded = encodeURIComponent(svgMarkup.replace(/\s+/g, ' ').trim());
	const cssText = `.icon-item-type[data-item-type="${iconKey}"],.tab-icon[data-item-type="${iconKey}"]{width:16px;height:16px;background:url("data:image/svg+xml;charset=utf-8,${encoded}") no-repeat center/contain !important;}`;
	const existing = doc.getElementById?.(styleId);
	if (existing) {
		if (existing.textContent !== cssText) existing.textContent = cssText;
		return;
	}
	const head = doc.head || doc.documentElement;
	if (!head) return;
	const style = doc.createElementNS(HTML_NS, 'style');
	style.id = styleId;
	style.textContent = cssText;
	head.appendChild(style);
}
