import { isChineseLocale } from '../../../kernel/locale.ts';
import type { UnifiedPrefService } from '../../../kernel/pref-service.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';

export interface InstalledCslStyle {
	readonly id: string;
	readonly title: string;
}

export function parseRecentCslStyles(raw: string | null | undefined): string[] {
	const text = String(raw || '').trim();
	if (!text) return [];
	try {
		const parsed = JSON.parse(text);
		if (!Array.isArray(parsed)) return [];
		return [...new Set(parsed.map((v) => String(v || '').trim()).filter(Boolean))].slice(0, 5);
	} catch {
		return [];
	}
}

export function pushRecentCslStyle(raw: string | null | undefined, styleID: string, max = 5): string {
	const clean = String(styleID || '').trim();
	const prev = parseRecentCslStyles(raw);
	if (!clean) return JSON.stringify(prev);
	const next = [clean, ...prev.filter((id) => id !== clean)].slice(0, Math.max(1, max));
	return JSON.stringify(next);
}

export function stepPreviewFontSize(current: string | number, delta: number): string {
	const num = Number.parseFloat(String(current || '1'));
	const base = Number.isFinite(num) && num > 0 ? num : 1;
	const next = Math.max(0.75, Math.min(1.6, Math.round((base + delta) * 20) / 20));
	return String(next);
}

function listInstalledCslStyles(): InstalledCslStyle[] {
	try {
		const stylesApi = (globalThis as unknown as { Zotero?: { Styles?: { getVisible?: () => Array<{ styleID?: string; title?: string }> } } }).Zotero?.Styles;
		const visible = typeof stylesApi?.getVisible === 'function' ? stylesApi.getVisible() : [];
		return visible
			.map((s) => ({ id: String(s?.styleID || '').trim(), title: String(s?.title || s?.styleID || '').trim() }))
			.filter((s) => Boolean(s.id))
			.sort((a, b) => a.title.localeCompare(b.title));
	} catch {
		return [];
	}
}

export function mountCslInlineStyleBar(opts: {
	readonly doc: Document;
	readonly prefs: UnifiedPrefService;
	readonly onStyleChanged: () => void;
}): HTMLElement {
	const { doc, prefs, onStyleChanged } = opts;
	const zh = isChineseLocale(doc);
	const bar = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
	bar.className = 'zotero-preview-stylebar';

	const select = doc.createElementNS(HTML_NS, 'select') as HTMLSelectElement;
	select.className = 'zotero-preview-style-select';
	select.title = zh ? '快速切换 CSL 引用样式' : 'Quickly switch CSL citation style';
	select.setAttribute('aria-label', select.title);

	const currentStyle = String(prefs.get('inspector.cslPreview.citationstyle') || '').trim();
	const recentIDs = parseRecentCslStyles(prefs.get('inspector.cslPreview.recentStyles'));
	const installed = listInstalledCslStyles();
	const byId = new Map(installed.map((s) => [s.id, s.title]));

	const addOpt = (parent: HTMLElement, value: string, label: string) => {
		const opt = doc.createElementNS(HTML_NS, 'option') as HTMLOptionElement;
		opt.value = value;
		opt.textContent = label;
		parent.appendChild(opt);
	};

	addOpt(select, '', zh ? '跟随 QuickCopy 默认样式' : 'Follow QuickCopy default');

	const validRecent = recentIDs.filter((id) => byId.has(id));
	if (validRecent.length) {
		const grp = doc.createElementNS(HTML_NS, 'optgroup') as HTMLOptGroupElement;
		grp.label = zh ? '最近使用' : 'Recent';
		for (const id of validRecent) addOpt(grp, id, byId.get(id) || id);
		select.appendChild(grp);
	}
	if (installed.length) {
		const grp = doc.createElementNS(HTML_NS, 'optgroup') as HTMLOptGroupElement;
		grp.label = zh ? '全部已安装样式' : 'Installed Styles';
		for (const s of installed) addOpt(grp, s.id, s.title);
		select.appendChild(grp);
	} else if (currentStyle) {
		addOpt(select, currentStyle, currentStyle.split('/').pop() || currentStyle);
	}
	select.value = currentStyle;

	select.addEventListener('change', () => {
		const next = select.value.trim();
		prefs.set('inspector.cslPreview.citationstyle', next);
		if (next) {
			prefs.set('inspector.cslPreview.recentStyles', pushRecentCslStyle(prefs.get('inspector.cslPreview.recentStyles'), next));
		}
		onStyleChanged();
	});

	const makeStepBtn = (label: string, title: string, delta: number) => {
		const btn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
		btn.type = 'button';
		btn.className = 'zotero-preview-step-btn';
		btn.textContent = label;
		btn.title = title;
		btn.addEventListener('click', () => {
			const nextSize = stepPreviewFontSize(prefs.get('inspector.cslPreview.fontsize'), delta);
			prefs.set('inspector.cslPreview.fontsize', nextSize);
			onStyleChanged();
		});
		return btn;
	};

	const decBtn = makeStepBtn('A−', zh ? '缩小预览字号' : 'Decrease font size', -0.05);
	const incBtn = makeStepBtn('A+', zh ? '放大预览字号' : 'Increase font size', 0.05);

	bar.append(select, decBtn, incBtn);
	return bar;
}
