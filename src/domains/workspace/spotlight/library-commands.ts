import { tLocale } from '../../../kernel/locale.ts';
import type { SpotlightItemResult } from '../../../kernel/types.ts';
import { activeLibraryPin, libraryDestinations } from '../../../services/host/library-tabs.ts';

export function findLibraryPages(win: Window, term: string, enabled: () => boolean): SpotlightItemResult[] {
	const t = (zh: string, en: string) => tLocale(zh, en, win.document);
	const tokens = term.trim().toLowerCase().split(/\s+/);
	return libraryDestinations(win).flatMap((page): SpotlightItemResult[] => {
		const label = page.windowNumber === 1 ? t('本窗口', 'This window') : t('窗口 ', 'Window ') + page.windowNumber;
		const library = page.title || t('文库', 'Library');
		const title = page.query || library;
		const subtitle = [label + ' · ' + page.position, page.query && library, page.unloaded && t('已休眠', 'Unloaded')].filter(Boolean).join(' · ');
		const badge = [page.active && t('当前', 'Current'), page.pinned && t('固定', 'Pinned')].filter(Boolean).join(' · ');
		const text = [title, subtitle, badge].join(' ').toLowerCase();
		if (!tokens.every(token => text.includes(token))) return [];
		return [{
			id: 'library-page:' + page.windowNumber + ':' + page.id, category: 'tab',
			title, subtitle, badge,
			action: () => { if (enabled()) page.open(); },
		}];
	});
}

export function pinLibraryCommand(win: Window, enabled: () => boolean): SpotlightItemResult[] {
	const pin = activeLibraryPin(win);
	if (!pin) return [];
	return [{
		id: 'cmd:library-pin', category: 'command',
		title: pin.pinned ? tLocale('> 取消固定当前文库页', '> Unpin current library tab', win.document)
			: tLocale('> 固定当前文库页', '> Pin current library tab', win.document),
		subtitle: tLocale('原生标签栏 · / 查找所有窗口的文库页', 'Native tab bar · / finds library tabs across windows', win.document),
		action: () => { if (enabled()) pin.toggle(); },
	}];
}
