import { isChineseLocale } from '../../../kernel/locale.ts';
import type { ReaderNeighborRef, ReaderNeighborsPayload } from '../../../kernel/types.ts';
import { createXhtmlEl } from './pdf-preview-ui.ts';
import { resolveAllPdfAttachments, type PdfAttachmentEntry } from './pdf-renderer.ts';
import { loadAttachmentPreviewDoc, type PreviewState } from './pdf-viewport-manager.ts';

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
		controls.tabSelect.value = controls.activeReaderTabID && otherOpen.some((r) => r.tabID === controls.activeReaderTabID)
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

export async function resolveNeighborPdfEntries(ref: ReaderNeighborRef): Promise<PdfAttachmentEntry[]> {
	const hostItems = (globalThis as unknown as { Zotero?: { Items?: { get?: (id: number) => any; getAsync?: (id: number) => Promise<any> } } }).Zotero?.Items;
	const targetID = ref.parentItemID || ref.itemID;
	let item = targetID > 0
		? (hostItems?.get?.(targetID) || (hostItems?.getAsync ? await hostItems.getAsync(targetID).catch(() => null) : null))
		: null;
	if (!item && ref.itemID > 0 && ref.itemID !== targetID) {
		item = hostItems?.get?.(ref.itemID) || (hostItems?.getAsync ? await hostItems.getAsync(ref.itemID).catch(() => null) : null);
	}
	if (!item) return [];
	const entries = await resolveAllPdfAttachments(item);
	if (ref.itemID > 0) {
		const exact = entries.find((e) => e.id === ref.itemID);
		if (exact) return [exact, ...entries.filter((e) => e.id !== ref.itemID)];
	}
	return entries;
}

export async function activateOpenReaderComparison(
	state: PreviewState,
	controls: NeighborCompareControls,
	ref: ReaderNeighborRef,
	neighbors: ReaderNeighborsPayload | null,
	onError: (err: unknown) => void,
	side: NeighborSide | null = null,
): Promise<boolean> {
	const prevGen = state.generation;
	const entries = await resolveNeighborPdfEntries(ref);
	if (prevGen !== state.generation || state.body.isConnected === false) return false;
	const chosen = entries[0];
	if (!chosen?.attachment) return false;
	controls.activeSide = side;
	controls.activeReaderTabID = ref.tabID;
	state.compareUI.selfBtn?.removeAttribute?.('data-active');
	syncNeighborCompareButtons(controls, state.compareUI.bar, state.compare.tabType, state.attachments.length, neighbors);
	await loadAttachmentPreviewDoc(state, chosen.attachment, onError);
	return true;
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
