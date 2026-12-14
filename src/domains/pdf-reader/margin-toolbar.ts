import { tLocale } from '../../kernel/locale.ts';
import { buildMarginToolbarButton } from './margin-styles.ts';
import { READER_ATT_BTN_CLASS } from './switcher/reader-attachment-switcher-styles.ts';

interface ToolbarSlot {
	doc: Document;
	button: HTMLButtonElement;
	section?: HTMLElement;
	observer?: MutationObserver;
	watched?: Element;
}

/** Zotero only fires renderToolbar when the toolbar is rendered. A restored
 * reader can already have its toolbar when BridgeFlow starts or is enabled. */
export class MarginToolbar {
	private readonly slots = new Map<object, ToolbarSlot>();
	private readonly toggle: (reader: object) => boolean;

	constructor(toggle: (reader: object) => boolean) { this.toggle = toggle; }

	mount(reader: object, doc: Document, visible: boolean, append?: (node: HTMLElement) => void): void {
		if (!doc?.createElementNS || !doc.querySelector) return;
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
			const Observer = doc.defaultView?.MutationObserver;
			if (Observer) {
				const current = slot;
				slot.observer = new Observer(() => {
					if (this.slots.get(reader) === current && !button.isConnected) this.attach(current);
				});
			}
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

	private attach(slot: ToolbarSlot, nativeRender = false): void {
		const { doc, button, observer } = slot;
		const toolbar = doc.querySelector('.toolbar');
		const container = toolbar?.querySelector('.custom-sections');
		// Observe the outer reader toolbar only. The PDF viewer lives in another iframe.
		const target = toolbar ?? doc.body;
		if (target && observer && slot.watched !== target) {
			observer.disconnect();
			observer.observe(target, { childList: true, subtree: true });
			if (toolbar?.parentElement) observer.observe(toolbar.parentElement, { childList: true });
			slot.watched = target;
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
		slot.observer?.disconnect();
		slot.button.remove();
		slot.section?.remove();
	}

	clear(): void {
		for (const reader of this.slots.keys()) this.remove(reader);
	}
}
