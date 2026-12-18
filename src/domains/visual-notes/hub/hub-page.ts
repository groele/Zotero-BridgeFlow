import { ensureCustomTabIconStyle } from '../../../services/custom-tab-icon.ts';

interface HubTabHost {
	add(options: { type: string; title: string; data: object; select: boolean; onClose(): void }): { id: string; container: HTMLElement };
	close(id: string): void;
}

const pages = new WeakMap<Window, () => void>();

export function closeHubPage(owner: Window | null | undefined): void {
	if (!owner) return;
	const closer = pages.get(owner);
	if (closer) {
		pages.delete(owner);
		try { closer(); } catch { /* ignore */ }
	}
}

export function openHubPage(
	owner: Window,
	separate: boolean,
	title: string,
	render: (container: HTMLElement, close: () => void) => (() => void) | void,
): void {
	if (!owner || (owner as any).closed) return;
	closeHubPage(owner);
	if (separate) {
		const popup = owner.open?.('about:blank', '_blank', 'chrome,dialog=no,resizable,width=1080,height=740');
		if (!popup) return;
		let done = false;
		let disposeView: (() => void) | void;
		const close = () => {
			if (done) return;
			done = true;
			try { disposeView?.(); } catch { /* ignore */ }
			if (pages.get(owner) === close) pages.delete(owner);
			try { if (!popup.closed) popup.close(); } catch { /* ignore */ }
		};
		pages.set(owner, close);
		const mount = () => {
			if (done || pages.get(owner) !== close || popup.closed || !popup.document?.body) return;
			popup.document.title = title;
			popup.document.body.style.cssText = 'margin:0;height:100vh;display:flex;color-scheme:light dark';
			disposeView = render(popup.document.body, close);
			popup.addEventListener('unload', () => {
				done = true;
				try { disposeView?.(); } catch { /* ignore */ }
				if (pages.get(owner) === close) pages.delete(owner);
			}, { once: true });
		};
		if (popup.document?.readyState === 'complete') mount();
		else popup.addEventListener('load', mount, { once: true });
		return;
	}
	const tabs = (owner as Window & { Zotero_Tabs?: HubTabHost }).Zotero_Tabs;
	if (!tabs?.add || !tabs?.close) return;
	const iconKey = 'bridgeflow-hub';
	ensureCustomTabIconStyle(owner.document, iconKey, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><defs><linearGradient id="l" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#818CF8"/><stop offset="100%" stop-color="#4F46E5"/></linearGradient><linearGradient id="r" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#38BDF8"/><stop offset="100%" stop-color="#0EA5E9"/></linearGradient><linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#FDE047"/><stop offset="100%" stop-color="#F59E0B"/></linearGradient></defs><path d="M2.5 5.4c0-1.1.9-1.9 2-1.8 2.6.2 5 .9 6.8 2.1v14.8c-1.8-1-4.2-1.6-6.9-1.7-1.1 0-1.9-.9-1.9-1.9V5.4z" fill="url(#l)"/><path d="M21.5 5.4c0-1.1-.9-1.9-2-1.8-2.6.2-5 .9-6.8 2.1v14.8c1.8-1 4.2-1.6 6.9-1.7 1.1 0 1.9-.9 1.9-1.9V5.4z" fill="url(#r)"/><path d="M15.4 3.4h3.2v7.6l-1.6-1.3-1.6 1.3V3.4z" fill="url(#g)"/><rect x="4.6" y="8" width="4.4" height="1.35" rx="0.67" fill="#fff" opacity="0.88"/><rect x="4.6" y="11" width="3.6" height="1.35" rx="0.67" fill="#fff" opacity="0.68"/><rect x="4.6" y="14" width="4.1" height="1.35" rx="0.67" fill="#fff" opacity="0.52"/></svg>');
	let done = false;
	let pageId = '';
	let disposeView: (() => void) | void;
	const close = () => {
		if (done) return;
		done = true;
		try { disposeView?.(); } catch { /* ignore */ }
		if (pages.get(owner) === close) pages.delete(owner);
		if (pageId) {
			try { tabs.close(pageId); } catch { /* ignore */ }
		}
	};
	const page = tabs.add({
		type: 'bridgeflow-hub',
		title,
		data: { icon: iconKey },
		select: true,
		onClose: () => {
			done = true;
			try { disposeView?.(); } catch { /* ignore */ }
			if (pages.get(owner) === close) pages.delete(owner);
		},
	});
	if (!page?.container) return;
	if (page.container.style) {
		page.container.style.minWidth = '0';
		page.container.style.overflow = 'hidden';
	}
	pageId = page.id;
	pages.set(owner, close);
	disposeView = render(page.container, close);
}
