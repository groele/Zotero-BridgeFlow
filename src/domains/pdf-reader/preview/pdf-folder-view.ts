const css = `
.zbf-files { --line:color-mix(in srgb,currentColor 16%,transparent); --blue:#275cc0;
  display:grid;grid-template-columns:minmax(0,1fr);gap:8px;min-width:0;container-type:inline-size;
  font:13px/1.45 system-ui,"Microsoft YaHei UI",sans-serif;padding:4px 0 6px }
.zbf-files .zbf-file-row { display:flex;align-items:center;position:relative;gap:9px;min-width:0;
  border:1px solid var(--line);border-radius:8px;padding:9px 10px;background:color-mix(in srgb,currentColor 3%,transparent) }
.zbf-files .zbf-file-row:has(select:enabled):hover { border-color:var(--blue) }
.zbf-files .zbf-file-row:focus-within,.zbf-files button:focus-visible { outline:2px solid var(--blue);outline-offset:1px }
.zbf-files .zbf-file-row select { position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer;margin:0 }
.zbf-files .zbf-file-name { flex:1;min-width:0;overflow-wrap:anywhere;display:-webkit-box;-webkit-box-orient:vertical;
  -webkit-line-clamp:3;overflow:hidden;font-weight:500 }
.zbf-files svg { flex:none;display:block }
.zbf-files .zbf-file-count { display:flex;align-items:center;gap:3px;font-size:12px;font-variant-numeric:tabular-nums;opacity:.8 }
.zbf-files .zbf-file-actions { display:flex;flex-wrap:wrap;gap:7px }
.zbf-files .zbf-file-actions button { appearance:none;flex:1 1 103px;display:flex;align-items:center;justify-content:center;
  margin:0;min-width:0;gap:6px;min-height:32px;padding:5px 6px;box-sizing:border-box;border:1px solid var(--line);
  border-radius:7px;color:inherit;background:transparent;font:inherit;font-weight:500;cursor:pointer;overflow-wrap:anywhere }
.zbf-files .zbf-file-actions .zbf-file-copy { color:var(--blue);border-color:color-mix(in srgb,var(--blue) 33%,transparent);
  background:color-mix(in srgb,var(--blue) 9%,transparent) }
.zbf-files .zbf-file-actions button:hover:enabled { background:color-mix(in srgb,var(--blue) 16%,transparent);border-color:var(--blue) }
.zbf-files .zbf-file-actions button:active:enabled { background:color-mix(in srgb,var(--blue) 24%,transparent) }
.zbf-files .zbf-file-actions .zbf-file-more { flex:0 0 32px;padding:0 }
.zbf-files .zbf-file-more[aria-expanded=true] { color:var(--blue);border-color:var(--blue);background:color-mix(in srgb,var(--blue) 10%,transparent) }
.zbf-files .zbf-file-extra { display:flex;flex-wrap:wrap;gap:4px;padding:4px;border:1px solid var(--line);border-radius:8px }
.zbf-files .zbf-file-extra button { appearance:none;margin:0;flex:1 1 auto;border:none;border-radius:5px;
  padding:5px 6px;background:transparent;color:inherit;font:inherit;font-size:12px;cursor:pointer }
.zbf-files .zbf-file-extra button:hover:enabled { color:var(--blue);background:color-mix(in srgb,var(--blue) 10%,transparent) }
@container (max-width: 255px) {
  .zbf-files .zbf-file-open { flex-basis:100% }
  .zbf-files .zbf-file-extra { flex-direction:column;gap:1px }
  .zbf-files .zbf-file-extra button { text-align:start;padding-inline:10px }
}
.zbf-files button:disabled { opacity:.5;cursor:default }
.zbf-files [hidden],.zbf-files [role=status]:empty { display:none!important }
.zbf-files [role=status] { font-size:12px;overflow-wrap:anywhere;color:var(--fill-secondary,inherit) }
@media (prefers-color-scheme:dark) { .zbf-files { --blue:#96bcff } }
`;

export function createFilePane(doc: Document) {
	function html<K extends keyof HTMLElementTagNameMap>(tag: K, name = '') {
		const el = doc.createElementNS('http://www.w3.org/1999/xhtml', tag) as HTMLElementTagNameMap[K];
		el.className = name;
		return el;
	}
	function icon(d: string, size = 16) {
		const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
		svg.setAttribute('viewBox', '0 0 24 24');
		svg.setAttribute('width', String(size));
		svg.setAttribute('height', String(size));
		svg.setAttribute('aria-hidden', 'true');
		const path = doc.createElementNS(svg.namespaceURI, 'path');
		for (const [key, value] of Object.entries({ d, fill:'none', stroke:'currentColor', 'stroke-width':'1.7', 'stroke-linecap':'round', 'stroke-linejoin':'round' })) path.setAttribute(key, value);
		svg.append(path);
		return svg;
	}
	function action(key: string, d: string) {
		const button = html('button', 'ztf-pdf-folder-action zbf-file-' + key);
		button.type = 'button';
		button.disabled = true;
		const label = html('span');
		label.setAttribute('data-l10n-id', 'zbf-pdf-folder-' + key);
		button.append(icon(d), label);
		return button;
	}
	const wrap = html('div', 'zbf-files');
	const style = html('style');
	style.textContent = css;
	const row = html('div', 'zbf-file-row');
	const file = icon('M5 2h9l5 5v15H5z M14 2v6h5 M8 13h8 M8 17h5', 23);
	file.style.color = 'var(--blue)';
	const meta = html('div', 'zbf-file-name');
	const picker = html('span', 'zbf-file-count');
	const count = html('span');
	picker.append(count, icon('M6 9l6 6 6-6', 14));
	const selectEl = html('select', 'ztf-pdf-folder-select');
	selectEl.setAttribute('data-l10n-id', 'zbf-pdf-folder-choose');
	picker.hidden = selectEl.hidden = true;
	row.append(file, meta, picker, selectEl);
	const actions = html('div', 'zbf-file-actions');
	const btn = action('open', 'M2 19V5h7l2 3h10v3 M2 19l3-8h17l-3 8z');
	const copy = action('copy', 'M9 9h12v12H9z M5 15H3V3h12v2');
	const more = html('button', 'zbf-file-more');
	more.type = 'button';
	more.setAttribute('aria-expanded', 'false');
	more.setAttribute('data-l10n-id', 'zbf-pdf-folder-more');
	more.append(icon('M4 12h1 M11.5 12h1 M19 12h1', 19));
	actions.append(btn, copy, more);
	const extra = html('div', 'zbf-file-extra');
	extra.hidden = true;
	function command(key: string) {
		const el = html('button', 'zbf-file-command-' + key);
		el.type = 'button';
		el.setAttribute('data-l10n-id', 'zbf-pdf-folder-' + key);
		extra.append(el);
		return el;
	}
	const read = command('read');
	const name = command('name');
	const path = command('path');
	const status = html('div');
	status.setAttribute('role', 'status');
	wrap.append(style, row, actions, extra, status);
	return { wrap, meta, btn, copy, status, selectEl, picker, count, actions, more, extra, read, name, path };
}
