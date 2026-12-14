import { tLocale } from '../../kernel/locale.ts';
import { cloneIntoWindow, ensureXrayDocument, resolveReaderOwnerWindow } from '../../services/host/host-queries.ts';
import { buildMarginToolbarButton } from './margin-styles.ts';
import { READER_ATT_BTN_CLASS } from './switcher/reader-attachment-switcher-styles.ts';

interface ToolbarSlot {
	doc: Document;
	button: HTMLButtonElement;
	section?: HTMLElement;
	observer?: MutationObserver;
	options?: MutationObserverInit;
	parentOptions?: MutationObserverInit;
	watched?: Element;
}

/** Zotero only fires renderToolbar when the toolbar is rendered. A restored
 * reader can already have its toolbar when BridgeFlow starts or is enabled. */
export class MarginToolbar {
	private readonly slots = new Map<object, ToolbarSlot>();
	private readonly toggle: (reader: object) => boolean;

	private readonly report: (err: unknown) => void;

	constructor(toggle: (reader: object) => boolean, report: (err: unknown) => void = () => {}) {
		this.report = report;
		this.toggle = toggle;
	}

	mount(reader: object, doc: Document, visible: boolean, append?: (node: HTMLElement) => void): void {
		// Zotero dispatches toolbar callbacks sequentially, without a per-listener catch.
		// Even a stale iframe must not prevent subsequent PDF tools from registering.
		try {
			const chromeDoc = ensureXrayDocument(doc);
			if (chromeDoc) this.bind(reader, chromeDoc, visible, append);
		} catch (err) { this.report(err); }
	}

	private bind(reader: object, doc: Document, visible: boolean, append?: (node: HTMLElement) => void): void {
		let slot = this.slots.get(reader);
		if (slot && slot.doc !== doc) { this.remove(reader); slot = undefined; }
		if (!slot) {
			// An add-on hot reload can leave a button bound to the former controller.
			doc.getElementById?.('zbf-margin-comments-toggle')?.remove();
			const tip = tLocale('BridgeFlow：显示 / 隐藏页边批注', 'BridgeFlow: Toggle Margin Comments', doc);
			const button = buildMarginToolbarButton(doc, visible, tip, () => {
				if (this.slots.get(reader)?.button === button) this.setVisible(reader, this.toggle(reader));
			});
			button.setAttribute('aria-label', tip);
			slot = { doc, button };
			this.slots.set(reader, slot);
			this.watch(reader, slot);
		}
		this.setVisible(reader, visible);
		if (append) {
			// Use the native slot on a fresh render, retiring only our own fallback.
			slot.section?.remove();
			slot.section = undefined;
			append(slot.button);
		}
		this.attach(slot, !!append);
	}

	setVisible(reader: object, visible: boolean): void {
		const button = this.slots.get(reader)?.button;
		if (!button) return;
		button.className = visible ? 'toolbar-button active' : 'toolbar-button';
		button.setAttribute('aria-pressed', String(visible));
	}

	private watch(reader: object, slot: ToolbarSlot): void {
		try {
			// The reader content window cannot read a privileged options dictionary
			// across compartments. Prefer Zotero's chrome window like the sidebar tools.
			const owner = resolveReaderOwnerWindow(reader) as (Window & typeof globalThis) | null;
			const win = owner?.MutationObserver ? owner : slot.doc.defaultView;
			if (!win?.MutationObserver) return;
			const options = { childList: true, subtree: true };
			slot.options = win === owner ? options : cloneIntoWindow(options, win);
			slot.parentOptions = win === owner ? { childList: true } : cloneIntoWindow({ childList: true }, win);
			slot.observer = new win.MutationObserver(() => {
				if (this.slots.get(reader) !== slot) return;
				try {
					if (!slot.button.isConnected) this.attach(slot);
				} catch (err) { this.report(err); }
			});
		} catch (err) { this.report(err); }
	}

	private attach(slot: ToolbarSlot, nativeRender = false): void {
		const { doc, button, observer } = slot;
		const toolbar = doc.querySelector('.toolbar');
		const container = toolbar?.querySelector('.custom-sections');
		// Observe the outer reader toolbar only. The PDF viewer lives in another iframe.
		const target = toolbar ?? doc.body;
		if (target && observer && slot.watched !== target) {
			try {
				observer.disconnect();
				observer.observe(target, slot.options);
				if (toolbar?.parentElement) observer.observe(toolbar.parentElement, slot.parentOptions);
				slot.watched = target;
			} catch (err) {
				// The button still works without live tracking. Tab activation retries it.
				this.report(err);
			}
		}
		if (nativeRender || button.isConnected || !container) return;
		slot.section?.remove();
		const section = doc.createElementNS('http://www.w3.org/1999/xhtml', 'div');
		section.className = 'section';
		section.appendChild(button);
		const versions = container.querySelector('.' + READER_ATT_BTN_CLASS)?.closest('.section');
		container.insertBefore(section, versions?.parentNode === container ? versions : null);
		slot.section = section;
	}

	remove(reader: object): void {
		const slot = this.slots.get(reader);
		if (!slot) return;
		this.slots.delete(reader);
		try { slot.observer?.disconnect(); } catch (err) { this.report(err); }
		try { slot.button.remove(); slot.section?.remove(); } catch (err) { this.report(err); }
	}

	clear(): void {
		for (const reader of this.slots.keys()) this.remove(reader);
	}
}
