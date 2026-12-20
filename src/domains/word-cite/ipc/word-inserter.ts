import type { WordInsertResultPayload } from '../../../kernel/types.ts';
import type { PluginKernel } from '../../../kernel/plugin-kernel.ts';
import { normalizeToRegularItem } from '../../../services/item-resolution.ts';
import type { Win32BridgeService } from '../../../services/win32-bridge.ts';
import { runWordCommand } from './word-command.ts';

function isTransientComError(error: unknown): boolean {
	const msg = (error instanceof Error ? error.message : String(error || '')).toLowerCase();
	return msg.includes('0x80010001') || msg.includes('rpc_e_call_rejected') || msg.includes('call was rejected');
}

async function retryComCall<T>(fn: () => Promise<T>): Promise<T> {
	const delays = [0, 30, 80];
	let lastErr: unknown;
	for (let i = 0; i < delays.length; i++) {
		if (delays[i] > 0) await new Promise<void>((r) => setTimeout(r, delays[i]));
		try {
			return await fn();
		} catch (err) {
			lastErr = err;
			if (!isTransientComError(err) || i === delays.length - 1) throw err;
		}
	}
	throw lastErr;
}

interface NativeField {
	type?: number;
	_field?: NativeField;
	unserialize(): Promise<unknown>;
	getNoteIndex(): Promise<number>;
	equals(other: NativeField | undefined): Promise<boolean>;
	delete?(): Promise<void>;
	getCode(): Promise<string>;
}

interface NativeCitation {
	citationItems: Array<{ id: number | string }>;
	fieldIndex?: number;
	_fieldIndex?: number;
	field?: NativeField;
	_field?: NativeField;
	prepareForEditing(): Promise<void>;
}

interface NativeSession {
	_insertCitingResult(index: number, field: NativeField, citation: NativeCitation): Promise<NativeCitation[]>;
	addCitation(index: number, note: number, citation: NativeCitation): Promise<void>;
	addField(flag: boolean): Promise<NativeField>;
	getFields(refresh?: boolean): Promise<NativeField[]>;
	updateFromDocument(index: number): Promise<void>;
	citationsByItemID: Record<string, unknown>;
	data: { prefs: { delayCitationUpdates: boolean; fieldType?: string } };
	_doc?: { canInsertField?: (fieldType?: string) => Promise<boolean> };
	progressBar?: { dontDisplay?: boolean; hide?: (fast?: boolean) => Promise<void> | void };
	cite(field: NativeField | null): Promise<NativeCitation[]>;
}

export type WordInsertResult = WordInsertResultPayload['status'];

// A cached Zotero field may be the exact same object. COM proxies still require equals().
export async function findCitationFieldIndex(
	fields: readonly NativeField[], raw: NativeField | undefined, newlyAdded: boolean,
): Promise<number> {
	if (!raw || !fields.length) return -1;
	const cached = fields.indexOf(raw);
	if (cached >= 0) return cached;
	const end = fields.length - 1;
	if (newlyAdded) {
		try {
			if (await fields[end].equals(raw)) return end;
		} catch { /* ignore corrupted field proxy */ }
	}
	for (let i = 0; i < (newlyAdded ? end : fields.length); i++) {
		try {
			if (await fields[i].equals(raw)) return i;
		} catch { /* ignore corrupted field proxy */ }
	}
	return -1;
}

export function resolveWordCitationIDs(rawItems: readonly any[]): number[] {
	const ids = new Set<number>();
	for (const raw of rawItems) {
		const item = normalizeToRegularItem(raw);
		const id = Number(item?.id);
		if (!Number.isSafeInteger(id) || id <= 0) return [];
		ids.add(id);
	}
	return [...ids];
}

export function resolveActiveSelectionForWord(win?: Window): any[] {
	const zotero = (globalThis as any).Zotero;
	const targetWin = win || zotero?.getMainWindow?.() || zotero?.getMainWindows?.()?.[0];
	const tabs = (targetWin as any)?.Zotero_Tabs;
	const pane = (targetWin as any)?.ZoteroPane;
	if (!tabs || !pane) return [];

	if (tabs.selectedID === 'zotero-pane' || tabs.selectedIndex === 0) {
		return pane.getSelectedItems?.() || [];
	}
	const reader = zotero?.Reader?.getByTabID?.(tabs.selectedID);
	const attachment = reader && zotero?.Items?.get?.(reader.itemID);
	return attachment ? [attachment] : [];
}

/**
 * Inserts real Zotero native Word field codes (`ADDIN ZOTERO_ITEM CSL_CITATION`)
 * at the active Word cursor through the native citation command and session writer.
 */
export async function insertItemsIntoWord(
	kernel: PluginKernel,
	win32: Win32BridgeService,
	rawItems: readonly any[],
	options: { isCurrent?: () => boolean; verifyCursor?: boolean; onCommitted?: (session?: unknown) => void } = {},
): Promise<WordInsertResult> {
	const selectedIDs = resolveWordCitationIDs(rawItems);
	if (!selectedIDs.length) return 'invalid-selection';

	const host = (globalThis as any).Zotero;
	const integration = host?.Integration;
	if (typeof integration?.CitationField !== 'function' || typeof integration?.Citation !== 'function'
		|| typeof integration?.Field?.loadExisting !== 'function') return 'unavailable';

	const verifyDrop = host.isMac !== true && options.verifyCursor;
	let rejection: WordInsertResult | null = null;
	let writeAttempted = false;
	let fieldVerified = false;
	const checkRequest = (): WordInsertResult | null => {
		if (options.isCurrent && !options.isCurrent()) return 'cancelled';
		if (verifyDrop && !win32.verifyDroppedWordTarget()) return 'non-word';
		const live = resolveWordCitationIDs(rawItems);
		return live.length === selectedIDs.length && live.every((id, i) => id === selectedIDs[i])
			? null : 'invalid-selection';
	};
	const guardWrite = () => {
		rejection = checkRequest();
		if (rejection) {
			const Cancel = host.Exception?.UserCancelled ?? Error;
			throw new Cancel('Word citation target changed');
		}
	};

	const insertCitation = async function (this: NativeSession, field: NativeField | null): Promise<NativeCitation[]> {
		let newField = false;
		let activeField: NativeField | null = field;
		let createdField: NativeField | undefined;
		let citation: NativeCitation;
		let committed = false;

		try {
			if (activeField) {
				activeField = await integration.Field.loadExisting(activeField);
				if (activeField && activeField.type === 2) {
					rejection = 'field-conflict';
					throw new host.Exception.Alert('integration.error.notInCitation');
				}
				if (activeField && activeField.type === 1) {
					citation = new integration.Citation(activeField, await activeField.unserialize(), await activeField.getNoteIndex());
				} else {
					rejection = 'field-conflict';
					throw new Error('Word cursor is in an unrecognized field');
				}
			} else {
				if (typeof this._doc?.canInsertField === 'function'
					&& !(await this._doc.canInsertField(this.data?.prefs?.fieldType))) {
					rejection = 'field-conflict';
					throw new Error('Word cannot insert a citation field at the current cursor');
				}
				newField = true;
				writeAttempted = true;
				const raw = await this.addField(true);
				// Zotero may return an existing field if the cursor moved during addField().
				// If the adapter cannot identify the returned field, leave it untouched.
				const code = (await raw.getCode()).trim();
				writeAttempted = false;
				if (code !== 'TEMP') {
					rejection = 'field-conflict';
					throw new Error('Word returned an existing field instead of a placeholder');
				}
				createdField = raw;
				activeField = new integration.CitationField(createdField);
				citation = new integration.Citation(activeField);
			}

			await citation.prepareForEditing();
			let fieldIndex = -1;
			if (!this.data?.prefs?.delayCitationUpdates || !Object.keys(this.citationsByItemID || {}).length) {
				const fields = await this.getFields();
				fieldIndex = await findCitationFieldIndex(fields, activeField?._field, newField);
				if (fieldIndex < 0) {
					rejection = 'field-conflict';
					throw new Error('Could not locate the Word citation field');
				}
				activeField = new integration.CitationField(fields[fieldIndex]);
				await this.updateFromDocument(0);
			}

			if (createdField && (await (activeField?._field ?? createdField).getCode()).trim() !== 'TEMP') {
				throw new Error('Word placeholder changed during citation preparation');
			}
			guardWrite();
			const existingIDs = new Set(citation.citationItems.map((item) => Number(item.id)));
			for (const id of selectedIDs) {
				if (!existingIDs.has(id)) citation.citationItems.push({ id });
			}
			const expectedIDs = citation.citationItems.map(item => String(item.id)).sort();
			writeAttempted = true;
			const citations = await this._insertCitingResult(fieldIndex, activeField!, citation);
			const actualIDs = citations[0]?.citationItems?.map(item => String(item.id)).sort();
			if (citations.length !== 1 || !actualIDs || actualIDs.length !== expectedIDs.length
				|| actualIDs.some((id, index) => id !== expectedIDs[index])) {
				throw new Error('Word returned a citation cluster with unexpected item identities');
			}
			const [result] = citations;
			const index = result.fieldIndex ?? result._fieldIndex;
			const resultField = result.field ?? result._field;
			if (!resultField || index === undefined || !Number.isInteger(index) || index !== fieldIndex || resultField !== activeField) {
				throw new Error('Word returned an invalid citation field');
			}
			if (!this.data?.prefs?.delayCitationUpdates) await this.updateFromDocument(0);
			const noteIndex = await resultField.getNoteIndex();
			guardWrite();
			await this.addCitation(index, noteIndex, result);
			committed = true;
			return citations;
		} catch (error) {
			if (newField && createdField && !committed) {
				try {
					// WinWord caches field codes on each proxy. Refresh before destructive cleanup.
					const fields = await this.getFields(true);
					const rollback = fields[await findCitationFieldIndex(fields, createdField, true)];
					if (!rollback || (await rollback.getCode()).trim() !== 'TEMP') {
						throw new Error('Citation field changed before rollback');
					}
					const removeField = rollback.delete;
					if (!removeField) throw new Error('Cannot remove temporary citation field');
					await retryComCall(() => removeField.call(rollback));
					await this.updateFromDocument(0);
					writeAttempted = false;
				} catch (cleanupErr) {
					writeAttempted = true;
					kernel.logger.error('word-cite:rollback', cleanupErr);
				}
			}
			throw error;
		}
	};

	let committedSession: NativeSession | undefined;
	try {
		if (verifyDrop) {
			const current = options.isCurrent ?? (() => true);
			const ready = await win32.prepareDropCommand(current);
			if (!current()) return 'cancelled';
			if (!ready) return 'non-word';
		}
		const result = await runWordCommand(kernel, 'addEditCitation', async (invoke, session: NativeSession) => {
			if (options.isCurrent && !options.isCurrent()) {
				rejection = 'cancelled';
				return;
			}
			if (typeof session?.cite !== 'function' || typeof session._insertCitingResult !== 'function'
				|| typeof session.addCitation !== 'function') throw new Error('Word citation API unavailable');
			let wroteCitation = false;
			let invoked = false;
			const current = options.isCurrent ?? (() => true);
			const patchDisposers: Array<() => void> = [];
			if (session.progressBar) {
				const pb = session.progressBar;
				const prevDontDisplay = pb.dontDisplay;
				pb.dontDisplay = true;
				try { void pb.hide?.(true); } catch { /* ignore */ }
				patchDisposers.push(() => { pb.dontDisplay = prevDontDisplay; });
			}
			if (typeof integration.displayDialog === 'function') {
				patchDisposers.push(kernel.runtime.patch(integration as unknown as Record<string, unknown>, 'displayDialog', 'Word doc prefs dialog',
					(orig) => async function (this: unknown, url: unknown, dialogOpts: unknown, io: unknown, windowType: unknown) {
						const baseOpts = typeof dialogOpts === 'string' ? dialogOpts : '';
						const nextOpts = /\balwaysRaised\b/i.test(baseOpts)
							? baseOpts
							: (baseOpts ? `${baseOpts},alwaysRaised` : 'alwaysRaised');
						const stopRaise = win32.watchAndRaiseProcessDialog();
						try {
							return await Reflect.apply(orig as (...a: unknown[]) => Promise<unknown>, this, [url, nextOpts, io, windowType]);
						} finally {
							stopRaise();
						}
					},
				));
			}
			if (verifyDrop && typeof (session as unknown as { setDocPrefs?: unknown }).setDocPrefs === 'function') {
				patchDisposers.push(kernel.runtime.patch(session as unknown as Record<string, unknown>, 'setDocPrefs', 'Word doc prefs focus',
					(orig) => async function (this: unknown, ...args: unknown[]) {
						const res = await Reflect.apply(orig as (...a: unknown[]) => Promise<unknown>, this, args);
						const restored = await win32.reactivateDroppedWordTarget(current);
						if (!restored) {
							rejection = current() ? 'non-word' : 'cancelled';
							const Cancel = host.Exception?.UserCancelled ?? Error;
							throw new Cancel('Word focus lost after document preferences');
						}
						return res;
					},
				));
			}
			patchDisposers.push(kernel.runtime.patch(session as unknown as Record<string, unknown>, 'cite', 'Word session',
				() => async (field) => {
					if (invoked) throw new Error('Repeated cite call in a single Word command');
					invoked = true;
					guardWrite();
					const citations = await insertCitation.call(session, field as NativeField | null);
					wroteCitation = true;
					fieldVerified = true;
					return citations;
				},
			));
			try {
				await invoke();
				if (!wroteCitation) throw new Error('The Word command did not insert a citation');
				committedSession = session;
			} finally {
				for (const d of patchDisposers.reverse()) d();
			}
		}, verifyDrop ? guardWrite : undefined);
		if (writeAttempted && (result !== 'completed' || !committedSession)) return 'uncertain-write';
		if (rejection) return rejection;
		if (result !== 'completed') return result;
		if (!fieldVerified) return 'unavailable';
		try { if (!options.isCurrent || options.isCurrent()) options.onCommitted?.(committedSession); } catch { /* Word has already completed */ }
		return 'inserted';
	} finally {
		if (verifyDrop) win32.clearLastDroppedWordTarget();
	}
}

export async function refreshActiveWordDocument(kernel: PluginKernel, expectedSessionID?: string): Promise<boolean> {
	let invoked = false;
	const result = await runWordCommand(kernel, 'refresh', async (invoke, session) => {
		if (expectedSessionID && session?.sessionID !== expectedSessionID) return;
		invoked = true;
		return invoke();
	});
	return invoked && result === 'completed';
}
