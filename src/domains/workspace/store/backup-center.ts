import { tLocale } from '../../../kernel/locale.ts';
import { getActiveRatingsCache } from '../../../services/item-ratings-cache.ts';
import { pickWorkspaceLayoutState, readBackup, readReadingProgressBackup, readBriefNotesBackup } from './workspace-schema.ts';
import { parseResearch, itemRef } from './research-data.ts';
import type { WorkspaceStateStore } from './state-store.ts';

const MAX_BACKUP_IMPORT_BYTES = 32 * 1024 * 1024;

interface Bundle { layout: string; reading: string; notes: string; ratings: string; research: string }
function snapshot(store: WorkspaceStateStore): Bundle {
	return { layout: store.exportJson(), reading: store.exportReadingJson(), notes: store.exportBriefNotesJson(),
		ratings: getActiveRatingsCache().exportJson(), research: JSON.stringify(store.research.value) };
}

async function digest(payload: string, win: Window) {
	const bytes = await win.crypto.subtle.digest('SHA-256', new (win as Window & typeof globalThis).TextEncoder().encode(payload));
	return Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2,'0')).join('');
}

export async function encodeBundle(bundle: Bundle, win: Window) {
	const payload = JSON.stringify(bundle);
	return JSON.stringify({ format: 'bridgeflow-local', version: 1, payload, sha256: await digest(payload, win) });
}
export async function decodeBundle(raw: string, win: Window): Promise<Bundle> {
	if (raw.length > MAX_BACKUP_IMPORT_BYTES
		|| new (win as Window & typeof globalThis).TextEncoder().encode(raw).byteLength > MAX_BACKUP_IMPORT_BYTES) {
		throw new Error('Backup exceeds maximum allowed size');
	}
	const box = JSON.parse(raw);
	if (box.format !== 'bridgeflow-local' || box.version !== 1 || typeof box.payload !== 'string' ||
		await digest(box.payload, win) !== box.sha256) throw new Error('Invalid backup');
	const data: Bundle = JSON.parse(box.payload);
	readBackup(data.layout);
	readReadingProgressBackup(data.reading);
	readBriefNotesBackup(data.notes);
	parseResearch(data.research);
	const ratings = JSON.parse(data.ratings);
	if (ratings.format !== 'zotero-bridgeflow-item-ratings' || ratings.version !== 1 ||
		!ratings.ratings || Array.isArray(ratings.ratings) || typeof ratings.ratings !== 'object' ||
		Object.entries(ratings.ratings).some(([key,n]) => !/^(?:\d+:[A-Z0-9]+|item:\d+)$/i.test(key) ||
			typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > 5)) throw new Error('Invalid ratings');
	return data;
}

export async function backupCenter(win: Window, store: WorkspaceStateStore, restore: boolean) {
	const t = (zh: string, en: string) => tLocale(zh,en,win.document);
	const host = globalThis as unknown as { ChromeUtils: { importESModule(url: string): {
		FilePicker: new () => { init(win: Window,title: string,mode: number): void; modeSave: number; modeOpen: number;
			defaultString: string; show(): Promise<number>; file: string; returnOK: number; returnReplace: number }
	} }; Zotero: { File: { getContentsAsync(file: string): Promise<string>; putContentsAsync(file: string, content: string): Promise<void> } } };
	const { FilePicker } = host.ChromeUtils.importESModule('chrome://zotero/content/modules/filePicker.mjs');
	async function save(name: string) {
		const picker = new FilePicker();
		picker.init(win, name, picker.modeSave);
		picker.defaultString = name + '-' + Date.now() + '.json';
		const result = await picker.show();
		if (![picker.returnOK,picker.returnReplace].includes(result) || !picker.file) return false;
		const text = await encodeBundle(snapshot(store), win);
		await decodeBundle(text, win);
		await host.Zotero.File.putContentsAsync(picker.file, text);
		if (await host.Zotero.File.getContentsAsync(picker.file) !== text) throw new Error('Backup verification failed');
		return true;
	}
	if (!restore) {
		if (await save('BridgeFlow')) win.alert(t('备份已写入并回读验证','Backup written and verified'));
		return;
	}
	if (store.readOnlyGuard || store.legacyMigrationPending) throw new Error(t('当前缓存只读或正在迁移，暂时无法恢复','Cache is read-only or migrating'));
	const picker = new FilePicker();
	picker.init(win, t('检查本机备份','Inspect local backup'), picker.modeOpen);
	if (await picker.show() !== picker.returnOK || !picker.file) return;
	const data = await decodeBundle(await host.Zotero.File.getContentsAsync(picker.file), win);
	const incoming = parseResearch(data.research);
	const preview = [readBackup(data.layout).groups.length, Object.keys(readReadingProgressBackup(data.reading).readingProgress).length,
		Object.keys(readBriefNotesBackup(data.notes).remarks).length, Object.keys(JSON.parse(data.ratings).ratings).length, incoming.rows.length];
	const choice = win.prompt(t('校验通过，仅适用于原文库。输入要恢复的编号，留空仅验证。简记可能覆盖当前内容。恢复前需另存备份。',
		'Verified. Original library only. Enter module numbers or leave empty to verify only. Notes may overwrite current text. Save a recovery copy first.')
		+ '\n' + t('1 分组 2 阅读 3 简记 4 评级 5 科研记录','1 Groups 2 Reading 3 Notes 4 Ratings 5 Research') + '\n' + preview.join(' / '), '');
	if (!choice || !/^[1-5 ,]+$/.test(choice) || !/[1-5]/.test(choice) || !await save('BridgeFlow-before-restore')) return;
	const fail = () => { throw new Error(t('恢复未完成，请使用恢复前备份核对','Incomplete restore. Check your recovery copy.')); };
	if (store.readOnlyGuard || store.legacyMigrationPending) fail();
	if (choice.includes('1') && (!store.importJson(JSON.stringify({ format: 'zotero-bridgeflow-workspace', version: 2, state: pickWorkspaceLayoutState(readBackup(data.layout)) })) || !await store.flushLayoutToDisk())) fail();
	if (choice.includes('2') && (!store.importReadingJson(data.reading) || !await store.readingCache.flushNow(store.state))) fail();
	if (choice.includes('3') && (!store.importBriefNotesJson(data.notes) || !await store.notesCache.flushNow(store.state))) fail();
	if (choice.includes('4') && !await getActiveRatingsCache().mergeBackup(data.ratings)) fail();
	if (choice.includes('5')) {
		const previous = store.research.value;
		const unique = new Map([...previous.rows, ...incoming.rows].map(row => [JSON.stringify(row), row]));
		const nextRevisions: typeof previous.revisions = { ...previous.revisions };
		for (const [key, entries] of Object.entries(incoming.revisions)) {
			nextRevisions[key] = [...new Map([...(nextRevisions[key] ?? []), ...entries].map(e => [`${e.at}|${e.text}`, e])).values()]
				.sort((a, b) => b.at - a.at)
				.slice(0, 30);
		}
		store.research.value = {
			...previous,
			rows: [...unique.values()],
			views: { ...incoming.views, ...previous.views },
			revisions: nextRevisions,
		};
		if (!await store.research.save()) {
			store.research.value = previous;
			fail();
		}
	}
	win.alert(t('所选模块已恢复','Selected modules restored'));
}

export async function restoreRevision(win: Window, store: WorkspaceStateStore) {
	const item = (win as unknown as { ZoteroPane?: { getSelectedItems(): { id: number; libraryID: number; key: string }[] } }).ZoteroPane?.getSelectedItems()[0];
	const list = item && store.research.value.revisions[itemRef(item)];
	const t = (zh: string,en: string) => tLocale(zh,en,win.document);
	if (!item || !list?.length) return win.alert(t('请选择有简记历史的文献','Select an item with note history'));
	const choice = win.prompt(list.map((r,i) => (i+1) + ' · ' + new Date(r.at).toLocaleString() + ' · ' + r.text.slice(0,48)).join('\n'),'1');
	const record = list[Number(choice)-1];
	if (record && win.confirm(t('恢复以下简记？','Restore this revision?') + '\n' + record.text)) {
		store.setItemRemark(item.id, record.text);
		if (!await store.persistBriefNotes()) throw new Error(t('简记未写入磁盘','Note not saved to disk'));
	}
}
