import { tLocale } from '../../../kernel/locale.ts';
import type { SpotlightItemResult } from '../../../kernel/types.ts';

interface SectionGroup {
	key: string;
	title: string;
	items: SpotlightItemResult[];
}

export function partitionSections(doc: Document, items: readonly SpotlightItemResult[]): SectionGroup[] {
	const openTabs: SpotlightItemResult[] = [];
	const closedTabs: SpotlightItemResult[] = [];
	const groups: SpotlightItemResult[] = [];
	const sessions: SpotlightItemResult[] = [];
	const wordCites: SpotlightItemResult[] = [];
	const library: SpotlightItemResult[] = [];
	const commands: SpotlightItemResult[] = [];

	for (const it of items) {
		if (it.id.startsWith('closed:')) closedTabs.push(it);
		else if (it.id.startsWith('group:')) groups.push(it);
		else if (it.id.startsWith('session:')) sessions.push(it);
		else if (it.id.startsWith('lib:') || it.id.startsWith('recent-added:')) library.push(it);
		else if (it.category === 'citation' || it.id.startsWith('word-cite:')) wordCites.push(it);
		else if (it.category === 'command' || it.id.startsWith('cmd:')) commands.push(it);
		else openTabs.push(it);
	}
	return [
		{ key: 'tabs', title: tLocale('打开的标签页', 'Open tabs', doc), items: openTabs },
		{ key: 'word', title: tLocale('Word 正在引用的文献', 'Cited in Word', doc), items: wordCites },
		{ key: 'closed', title: tLocale('最近关闭的标签页', 'Recently closed', doc), items: closedTabs },
		{ key: 'sessions', title: tLocale('会话与快照', 'Sessions and snapshots', doc), items: sessions },
		{ key: 'groups', title: tLocale('标签组', 'Tab groups', doc), items: groups },
		{ key: 'library', title: tLocale('文库文献', 'Library items', doc), items: library },
		{ key: 'actions', title: tLocale('快捷操作', 'Actions', doc), items: commands },
	].filter((s) => s.items.length > 0);
}
