import { tLocale } from '../../../kernel/locale.ts';
import { readBackup, readReadingProgressBackup, readBriefNotesBackup } from './workspace-schema.ts';
import { parseResearch } from './research-data.ts';

const keys = ['layout', 'reading', 'notes', 'ratings', 'research'] as const;
export type Bundle = Record<typeof keys[number], string>;
const LEGACY_LIMIT = 32 * 1024 * 1024;
const MAX_BYTES = 128 * 1024 * 1024;
const BLOCK = 1024 * 1024;

export function checkBackupSize(bytes: number, win: Window): void {
	if (bytes > MAX_BYTES) throw new Error(tLocale(
		'工作区备份超过 128 MiB 安全上限，已停止操作，未写入数据。',
		'Workspace backup exceeds the 128 MiB safety limit. No data was written.', win.document));
}

// Split on code point boundaries so UTF-8 lengths and checksums include supplementary characters.
function* chunks(text: string) {
	for (let start = 0; start < text.length;) {
		let end = Math.min(start + BLOCK, text.length);
		if (end < text.length && /[\uD800-\uDBFF]/.test(text.charAt(end - 1))) end--;
		yield text.slice(start, end);
		start = end;
	}
}

function byteCount(text: string, win: Window): number {
	const encoder = new (win as Window & typeof globalThis).TextEncoder();
	checkBackupSize(text.length, win);
	let total = 0;
	for (const part of chunks(text)) {
		total += encoder.encode(part).byteLength;
		checkBackupSize(total, win);
	}
	return total;
}

async function digest(payload: string, win: Window) {
	const bytes = await win.crypto.subtle.digest('SHA-256', new (win as Window & typeof globalThis).TextEncoder().encode(payload));
	return Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2,'0')).join('');
}

// Large files keep the five modules separate. Bind their names, order and block counts to the checksum.
async function moduleDigest(data: Bundle, win: Window) {
	const index = [];
	for (const key of keys) {
		const blocks = [];
		for (const part of chunks(data[key])) blocks.push(await digest(JSON.stringify(part), win));
		index.push([key, blocks]);
	}
	return digest(JSON.stringify(index), win);
}

export async function encodeBundle(bundle: Bundle, win: Window): Promise<string> {
	let total = 0;
	for (const key of keys) {
		if (typeof bundle[key] !== 'string') throw new Error('Invalid backup modules');
		total += byteCount(bundle[key], win);
		checkBackupSize(total, win);
	}
	if (total <= LEGACY_LIMIT) {
		const payload = JSON.stringify(bundle);
		if (byteCount(payload, win) <= LEGACY_LIMIT) {
			const raw = JSON.stringify({ format: 'bridgeflow-local', version: 1, payload, sha256: await digest(payload, win) });
			if (byteCount(raw, win) <= LEGACY_LIMIT) return raw;
		}
	}
	const raw = JSON.stringify({ format: 'bridgeflow-local', version: 2, modules: bundle, sha256: await moduleDigest(bundle, win) });
	byteCount(raw, win);
	return raw;
}

export async function decodeBundle(raw: string, win: Window): Promise<Bundle> {
	const bytes = byteCount(raw, win);
	const box = JSON.parse(raw);
	if (box?.format !== 'bridgeflow-local' || typeof box.sha256 !== 'string') throw new Error('Invalid backup');
	let data: Bundle;
	if (box.version === 1 && bytes <= LEGACY_LIMIT && typeof box.payload === 'string') {
		if (await digest(box.payload, win) !== box.sha256) throw new Error('Invalid backup checksum');
		data = JSON.parse(box.payload);
	} else if (box.version === 2) {
		data = box.modules;
	} else throw new Error('Unsupported backup format or size');
	if (!data || typeof data !== 'object' || Object.keys(data).length !== keys.length ||
		keys.some(key => typeof data[key] !== 'string')) throw new Error('Invalid backup modules');
	if (box.version === 2 && await moduleDigest(data, win) !== box.sha256) throw new Error('Invalid backup checksum');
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
