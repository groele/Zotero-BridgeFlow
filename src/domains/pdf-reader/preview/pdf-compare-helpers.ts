import { isChineseLocale } from '../../../kernel/locale.ts';
import type { ReaderNeighborRef, ReaderNeighborsPayload } from '../../../kernel/types.ts';
import { applyStatusMessage, createXhtmlEl, syncCompareBar } from './pdf-preview-ui.ts';
import { isPdfAttachment, pickCompareAttachment } from './pdf-renderer.ts';
import { disposePreviewDocument, loadAttachmentPreviewDoc, type PreviewState } from './pdf-viewport-manager.ts';

export type NeighborSide = 'left' | 'right';

export interface NeighborCompareControls {
	leftBtn: HTMLButtonElement;
	rightBtn: HTMLButtonElement;
	tabSelect: HTMLSelectElement;
	lockBtn: HTMLButtonElement;
	activeSide: NeighborSide | null;
	activeReaderTabID: string | null;
	lockedAttachmentID: number | null;
	lockedTitle: string;
}

type PendingComparison = {
	ref: ReaderNeighborRef;
	side: NeighborSide | null;
	activeTabID?: string;
	generation: number;
};

const pendingComparisons = new WeakMap<NeighborCompareControls, PendingComparison>();
const activeComparisons = new WeakMap<NeighborCompareControls, PendingComparison & {
	state: PreviewState;
	onError: (err: unknown) => void;
}>();

export function cancelPendingComparison(controls: NeighborCompareControls): void {
	if (pendingComparisons.delete(controls)) controls.tabSelect.value = controls.activeReaderTabID || '';
}

export function clearReaderComparison(controls: NeighborCompareControls): void {
	controls.activeSide = null;
	controls.activeReaderTabID = null;
	activeComparisons.delete(controls);
	cancelPendingComparison(controls);
}

export function restoreSameItemPreview(state: PreviewState, onError: (err: unknown) => void): void {
	const { compare, attachments } = state;
	const fallback = pickCompareAttachment(
		{ ownerID: state.ownerID, currentAttachmentID: compare.currentAttachmentID, entries: attachments },
		compare.mode, compare.pickedAttachmentID, compare.tabType === 'reader' ? 'reader' : 'library',
	);
	syncCompareBar(state.compareUI, compare, attachments, fallback?.id || 0);
	if (!fallback) {
		disposePreviewDocument(state);
		applyStatusMessage(state.statusEl, 'zbf-pdf-preview-unavailable');
	} else if (fallback.attachment !== state.attachment) {
		void loadAttachmentPreviewDoc(state, fallback.attachment, onError);
	}
}

function matchesReader(request: PendingComparison, neighbors: ReaderNeighborsPayload | null): boolean {
	const target = request.side ? neighbors?.[request.side]
		: neighbors?.openReaders?.find(reader => reader.tabID === request.ref.tabID);
	return neighbors?.activeTabID === request.activeTabID
		&& target?.tabID === request.ref.tabID && target.itemID === request.ref.itemID;
}

function reconcileComparison(controls: NeighborCompareControls, neighbors: ReaderNeighborsPayload | null): void {
	const pending = pendingComparisons.get(controls);
	if (pending && !matchesReader(pending, neighbors)) cancelPendingComparison(controls);
	const active = activeComparisons.get(controls);
	if (!active) return;
	const { state, ref, onError } = active;
	const current = state.generation === active.generation && state.attachment?.id === ref.itemID;
	if (current && matchesReader(active, neighbors)) return;
	controls.activeSide = null;
	// A lock keeps the original attachment, never the new occupant of its tab.
	if (current && controls.lockedAttachmentID === ref.itemID) return;
	activeComparisons.delete(controls);
	controls.activeReaderTabID = null;
	controls.tabSelect.value = '';
	if (!current || state.body.isConnected === false) return;
	restoreSameItemPreview(state, onError);
	// The fallback invalidates the outgoing PDF, not a newer, still valid choice.
	if (pending && pendingComparisons.get(controls) === pending && pending.generation === active.generation) {
		pending.generation = state.generation;
	}
}

export function attachNeighborCompareButtons(
	doc: Document,
	bar: HTMLDivElement,
	signal: AbortSignal,
	onPickNeighbor: (side: NeighborSide) => void,
	onPickOpenReader?: (tabID: string) => void,
	onToggleLock?: () => void,
): NeighborCompareControls {
	const zh = isChineseLocale(doc);
	const leftBtn = createXhtmlEl(doc, 'button');
	leftBtn.type = 'button';
	leftBtn.className = 'ztf-pdf-btn ztf-pdf-compare-btn ztf-pdf-neighbor-left';
	leftBtn.textContent = zh ? '◀ 左标签' : '◀ Prev';
	leftBtn.style.display = 'none';

	const rightBtn = createXhtmlEl(doc, 'button');
	rightBtn.type = 'button';
	rightBtn.className = 'ztf-pdf-btn ztf-pdf-compare-btn ztf-pdf-neighbor-right';
	rightBtn.textContent = zh ? '右标签 ▶' : 'Next ▶';
	rightBtn.style.display = 'none';

	const tabSelect = createXhtmlEl(doc, 'select');
	tabSelect.className = 'ztf-pdf-btn ztf-pdf-tab-select';
	tabSelect.style.display = 'none';
	tabSelect.title = zh ? '选择任意已开阅读器 PDF 进行对照' : 'Compare against any open reader PDF';

	const lockBtn = createXhtmlEl(doc, 'button');
	lockBtn.type = 'button';
	lockBtn.className = 'ztf-pdf-btn ztf-pdf-compare-btn ztf-pdf-lock-btn';
	lockBtn.textContent = '🔓';
	lockBtn.title = zh ? '锁定当前预览 PDF（切换主标签页时保持不动）' : 'Lock current PDF preview across tab switches';

	const controls: NeighborCompareControls = {
		leftBtn, rightBtn, tabSelect, lockBtn,
		activeSide: null, activeReaderTabID: null, lockedAttachmentID: null, lockedTitle: '',
	};
	leftBtn.addEventListener('click', () => onPickNeighbor('left'), { signal });
	rightBtn.addEventListener('click', () => onPickNeighbor('right'), { signal });
	tabSelect.addEventListener('change', () => {
		const tabID = tabSelect.value;
		if (tabID) onPickOpenReader?.(tabID);
	}, { signal });
	lockBtn.addEventListener('click', () => onToggleLock?.(), { signal });
	bar.append(leftBtn, rightBtn, tabSelect, lockBtn);
	return controls;
}

export function syncLockButtonState(controls: NeighborCompareControls, doc: Document): void {
	const zh = isChineseLocale(doc);
	const locked = Boolean(controls.lockedAttachmentID);
	controls.lockBtn.textContent = locked ? (zh ? '🔒 已锁定' : '🔒 Locked') : '🔓';
	if (locked) {
		controls.lockBtn.setAttribute('data-active', 'true');
		controls.lockBtn.title = zh
			? `已锁定「${controls.lockedTitle || 'PDF'}」：切换标签页时保持当前对照与页码（点击解锁）`
			: `Locked "${controls.lockedTitle || 'PDF'}" across tab switches (click to unlock)`;
	} else {
		controls.lockBtn.removeAttribute('data-active');
		controls.lockBtn.title = zh
			? '锁定当前预览 PDF（切换主标签页时保持不动）'
			: 'Lock current PDF preview across tab switches';
	}
}

export function syncNeighborCompareButtons(
	controls: NeighborCompareControls,
	bar: HTMLDivElement,
	tabType: string,
	sameItemCount: number,
	neighbors: ReaderNeighborsPayload | null,
): void {
	const doc = bar.ownerDocument;
	const zh = isChineseLocale(doc);
	const isReader = tabType === 'reader';
	reconcileComparison(controls, isReader ? neighbors : null);
	const hasLeft = isReader && Boolean(neighbors?.left);
	const hasRight = isReader && Boolean(neighbors?.right);
	const otherOpen = (neighbors?.openReaders || []).filter((r) => r.tabID !== neighbors?.activeTabID);
	const hasOtherPicker = isReader && otherOpen.length > 0;

	controls.leftBtn.style.display = hasLeft ? 'inline-flex' : 'none';
	controls.rightBtn.style.display = hasRight ? 'inline-flex' : 'none';
	if (neighbors?.left) {
		const shortLeft = neighbors.left.title.slice(0, 8);
		controls.leftBtn.textContent = `◀ ${shortLeft}`;
		controls.leftBtn.title = zh ? `对照左侧标签页：${neighbors.left.title}` : `Compare left tab: ${neighbors.left.title}`;
	}
	if (neighbors?.right) {
		const shortRight = neighbors.right.title.slice(0, 8);
		controls.rightBtn.textContent = `${shortRight} ▶`;
		controls.rightBtn.title = zh ? `对照右侧标签页：${neighbors.right.title}` : `Compare right tab: ${neighbors.right.title}`;
	}

	controls.tabSelect.style.display = hasOtherPicker ? 'inline-flex' : 'none';
	if (hasOtherPicker && doc) {
		const sig = otherOpen.map((r) => `${r.tabID}:${r.title}`).join('|');
		if (controls.tabSelect.getAttribute('data-sig') !== sig) {
			controls.tabSelect.setAttribute('data-sig', sig);
			controls.tabSelect.textContent = '';
			const ph = createXhtmlEl(doc, 'option');
			ph.value = '';
			ph.textContent = zh ? `对照已开 (${otherOpen.length}) ▾` : `Compare tab (${otherOpen.length}) ▾`;
			controls.tabSelect.appendChild(ph);
			for (const ref of otherOpen) {
				const opt = createXhtmlEl(doc, 'option');
				opt.value = ref.tabID;
				opt.textContent = ref.title.slice(0, 24);
				controls.tabSelect.appendChild(opt);
			}
		}
		const active = activeComparisons.get(controls);
		controls.tabSelect.value = controls.activeReaderTabID && otherOpen.some((r) => r.tabID === controls.activeReaderTabID
			&& (!active || r.itemID === active.ref.itemID))
			? controls.activeReaderTabID
			: '';
	}

	if (controls.activeSide === 'left' && hasLeft) controls.leftBtn.setAttribute('data-active', 'true');
	else controls.leftBtn.removeAttribute('data-active');

	if (controls.activeSide === 'right' && hasRight) controls.rightBtn.setAttribute('data-active', 'true');
	else controls.rightBtn.removeAttribute('data-active');

	if (doc) syncLockButtonState(controls, doc);
	const isLocked = Boolean(controls.lockedAttachmentID);
	if (isLocked || sameItemCount > 1 || (isReader && (sameItemCount >= 1 || hasLeft || hasRight || hasOtherPicker))) {
		bar.style.display = 'flex';
	} else {
		bar.style.display = 'none';
	}
}

// Native reader tab IDs identify a particular attachment. Resolving its parent
// would scan all siblings and could silently substitute e.g. the main paper for SI.
async function resolveReaderAttachment(ref: ReaderNeighborRef) {
	const items = (globalThis as { Zotero?: { Items?: {
		get?(id: number): unknown; getAsync?(id: number): Promise<unknown>;
	} } }).Zotero?.Items;
	if (!items || !Number.isSafeInteger(ref.itemID) || ref.itemID <= 0) return null;
	let item: unknown;
	try { item = items.get?.(ref.itemID); }
	catch (error) { if (!items.getAsync) throw error; }
	if (!item) item = await items.getAsync?.(ref.itemID);
	return (item as { id?: number } | null)?.id === ref.itemID && isPdfAttachment(item) ? item : null;
}

export async function activateOpenReaderComparison(
	state: PreviewState,
	controls: NeighborCompareControls,
	ref: ReaderNeighborRef,
	neighbors: ReaderNeighborsPayload | null,
	onError: (err: unknown) => void,
	side: NeighborSide | null = null,
): Promise<boolean> {
	const request = { ref, side, activeTabID: neighbors?.activeTabID, generation: state.generation };
	pendingComparisons.set(controls, request);
	const current = () => pendingComparisons.get(controls) === request && state.generation === request.generation
		&& state.body.isConnected !== false;
	try {
		const attachment = await resolveReaderAttachment(ref);
		if (!current() || !attachment) return false;
		pendingComparisons.delete(controls);
		controls.activeSide = side;
		controls.activeReaderTabID = ref.tabID;
		state.compareUI.selfBtn?.removeAttribute?.('data-active');
		// Loading starts by disposing the previous PDF and incrementing generation.
		// Register before the synchronous attachment-selected event can refresh tabs.
		const active = { ...request, generation: state.generation + 1, state, onError };
		activeComparisons.set(controls, active);
		const loading = loadAttachmentPreviewDoc(state, attachment, onError);
		syncNeighborCompareButtons(controls, state.compareUI.bar, state.compare.tabType, state.attachments.length, neighbors);
		await loading;
		return activeComparisons.get(controls) === active && state.generation === active.generation
			&& state.attachment === attachment && state.body.isConnected !== false;
	} catch (error) {
		if (current() || controls.activeReaderTabID === ref.tabID) onError(error);
		return false;
	} finally {
		if (pendingComparisons.get(controls) === request) cancelPendingComparison(controls);
	}
}

export async function activateNeighborComparison(
	state: PreviewState,
	controls: NeighborCompareControls,
	side: NeighborSide,
	neighbors: ReaderNeighborsPayload | null,
	onError: (err: unknown) => void,
): Promise<boolean> {
	const ref = side === 'left' ? neighbors?.left : neighbors?.right;
	if (!ref) return false;
	return activateOpenReaderComparison(state, controls, ref, neighbors, onError, side);
}
