import { setPanelText, setPanelProperty, setPanelAttribute } from './panel-text.ts';
import { createCitationKeywords } from './word-cite-keywords.ts';
import { buildCitationTiles, updateCitationTiles } from './word-cite-tiles.ts';
import type { WorkspaceGroupSummary } from '../../../kernel/types.ts';
import {
	buildOrphanBannerModel,
	formatRecoverReceipt,
	isOrphanRecoverable,
	OrphanSelectionState,
	type OrphanCardViewModel,
	type ReceiptAction,
	type ReceiptState,
} from './word-cite-orphan-model.ts';
import {
	createOrphanAccordionDom,
	ORPHAN_AND_RECEIPT_CSS,
	renderOrphanCardDom,
	renderReceiptDom,
	type OrphanAccordionDomRefs,
	type OrphanDomCallbacks,
} from './word-cite-orphan-ui.ts';
import {
	assembleWordCiteViewModel,
	buildCurrentCiteDisplay,
	buildWordCiteSectionSummary,
	buildWordStatStrip,
	formatIgnoreReminderReceipt,
	formatInsertReceipt,
	formatPendingReceipt,
	formatRefreshReceipt,
	type CurrentCiteCardDisplay,
	type WordCiteViewModel,
	type WordStatStripModel,
} from './word-cite-panel-model.ts';
import {
	createReminderCardDom,
	REMINDERS_CARD_CSS,
	renderReminderCardDom,
	type ReminderCardDomRefs,
	type ReminderDomCallbacks,
} from './word-cite-reminders-ui.ts';
import { createWordCiteSvgIcon, WORD_CITE_SCHEME_C_CSS } from './word-cite-styles.ts';

export {
	assembleWordCiteViewModel,
	buildCurrentCiteDisplay,
	buildOrphanBannerModel,
	buildWordCiteSectionSummary,
	buildWordStatStrip,
	formatIgnoreReminderReceipt,
	formatInsertReceipt,
	formatPendingReceipt,
	formatRecoverReceipt,
	formatRefreshReceipt,
	isOrphanRecoverable,
	OrphanSelectionState,
};
export type {
	CurrentCiteCardDisplay,
	OrphanCardViewModel,
	OrphanDomCallbacks,
	ReceiptAction,
	ReceiptState,
	WordCiteViewModel,
	WordStatStripModel,
};

export interface WordCiteBodyState {
	root: HTMLElement;
	mainView: HTMLElement;
	docCard: HTMLElement;
	docRow: HTMLElement;
	overviewBtn: HTMLButtonElement;
	wBadge: HTMLSpanElement;
	docNameEl: HTMLElement;
	docStemEl: HTMLSpanElement;
	docExtEl: HTMLSpanElement;
	docDot: HTMLSpanElement;
	docStatusEl: HTMLElement;
	colSepEl: HTMLSpanElement;
	colBtn: HTMLButtonElement;
	docSwitchBtn: HTMLButtonElement;
	docSwitchLbl: HTMLSpanElement;
	statStrip: HTMLElement;
	citedCell: HTMLElement;
	citedValEl: HTMLElement;
	citedLblEl: HTMLSpanElement;
	inTextValEl: HTMLElement;
	inTextLblEl: HTMLSpanElement;
	orphanCell: HTMLElement;
	orphanValEl: HTMLElement;
	orphanLblEl: HTMLSpanElement;
	citeCard: HTMLElement;
	citeKickerEl: HTMLSpanElement;
	citeFreqEl: HTMLSpanElement;
	keywords: ReturnType<typeof createCitationKeywords>;
	citeTitleEl: HTMLSpanElement;
	citeSubEl: HTMLElement;
	synergyEl: HTMLElement;
	groupBtn: HTMLButtonElement;
	uncitedGroupBtn: HTMLButtonElement;
	groupMatrixBtn: HTMLButtonElement;
	openWorkspaceBtn: HTMLButtonElement;
	actionsEl: HTMLElement;
	insertBtn: HTMLButtonElement;
	refreshBtn: HTMLButtonElement;
	receiptEl: HTMLElement;
	orphanRefs: OrphanAccordionDomRefs;
	reminderRefs: ReminderCardDomRefs;
	activeItem: any;
	lastItemIDs: number[];
	lastGroup: WorkspaceGroupSummary | null;
	lastUncitedGroupIDs: readonly number[];
	setSectionSummary?: (s: string) => void;
}

const STYLE_ID = 'zbf-word-cite-styles';
const XHTML_NS = 'http://www.w3.org/1999/xhtml';

function createXhtmlEl<T extends keyof HTMLElementTagNameMap>(doc: Document, tag: T): HTMLElementTagNameMap[T] {
	return typeof doc.createElementNS === 'function'
		? (doc.createElementNS(XHTML_NS, tag) as HTMLElementTagNameMap[T])
		: doc.createElement(tag);
}

export function ensureWordCitePanelStyles(doc: Document): void {
	if (!doc?.getElementById) return;
	let style = doc.getElementById(STYLE_ID) as HTMLStyleElement | null;
	if (!style) {
		style = createXhtmlEl(doc, 'style');
		style.id = STYLE_ID;
		(doc.head || doc.documentElement)?.appendChild(style);
	}
	const css = `${WORD_CITE_SCHEME_C_CSS}\n${ORPHAN_AND_RECEIPT_CSS}\n${REMINDERS_CARD_CSS}`;
	if (style.textContent !== css) style.textContent = css;
}

export function createWordCiteBodyState(
	doc: Document,
	body: HTMLElement,
	reminderHeadCb: Pick<ReminderDomCallbacks, 'onToggleAccordion' | 'onSelectFilter'>,
	signal: AbortSignal,
): WordCiteBodyState {
	ensureWordCitePanelStyles(doc);
	const el = <T extends keyof HTMLElementTagNameMap>(tag: T, cls: string): HTMLElementTagNameMap[T] => {
		const node = createXhtmlEl(doc, tag);
		node.className = cls;
		return node;
	};

	const root = el('div', 'zbf-word-cite-wrap');
	const mainView = el('div', 'zbf-wc-main-view');

	// 1. Document connection
	const docCard = el('div', 'zbf-wc-card zbf-wc-doc-card');
	const docRow = el('div', 'zbf-wc-doc-row');
	const wBadge = el('span', 'zbf-wc-w');
	wBadge.appendChild(createWordCiteSvgIcon(doc, 'word', 'zbf-wc-word-svg'));
	const docMeta = el('div', 'zbf-wc-doc-meta');
	const docNameEl = el('strong', 'zbf-wc-docname');
	const docStemEl = el('span', 'zbf-wc-doc-stem');
	const docExtEl = el('span', 'zbf-wc-doc-ext');
	docNameEl.append(docStemEl, docExtEl);
	const docSub = el('div', 'zbf-wc-doc-sub');
	const docDot = el('span', 'zbf-wc-dot');
	const docStatusEl = el('span', 'zbf-wc-doc-status');
	const colSepEl = el('span', 'zbf-wc-inline-sep');
	colSepEl.textContent = '·';
	const colBtn = el('button', 'zbf-wc-col-inline zbf-word-col-action');
	colBtn.type = 'button';
	docSub.append(docDot, docStatusEl, colSepEl, colBtn);
	docMeta.append(docNameEl, docSub);
	const docSwitchBtn = el('button', 'zbf-wc-doc-switch');
	docSwitchBtn.type = 'button';
	const docSwitchLbl = el('span', 'zbf-wc-switch-lbl');
	docSwitchBtn.append(createWordCiteSvgIcon(doc, 'switch'), docSwitchLbl);
	docRow.append(wBadge, docMeta, docSwitchBtn);
	docCard.appendChild(docRow);

	// 2. Document counts
	const statStrip = el('div', 'zbf-wc-stat-strip');
	const mkCell = () => {
		const cell = el('div', 'zbf-wc-stat-cell');
		const val = el('b', 'zbf-wc-stat-val');
		const lbl = el('span', 'zbf-wc-stat-lbl');
		cell.append(val, lbl);
		return { cell, val, lbl };
	};
	const c1 = mkCell();
	const c2 = mkCell();
	const c3 = mkCell();
	statStrip.append(c1.cell, c2.cell, c3.cell);

	// 3. Selected item and editable keywords
	const citeCard = el('div', 'zbf-wc-card zbf-wc-cite-card');
	const citeHeadEl = el('div', 'zbf-wc-cite-head');
	const citeKickerEl = el('span', 'zbf-wc-cite-kicker');
	const citeFreqEl = el('span', 'zbf-wc-cite-freq');
	citeHeadEl.append(citeKickerEl, citeFreqEl);
	const citeTitleRow = el('div', 'zbf-wc-cite-title-row');
	const keywords = createCitationKeywords(doc, signal);
	const citeTitleEl = el('span', 'zbf-wc-cite-title');
	citeTitleRow.append(citeTitleEl);
	const citeSubEl = el('div', 'zbf-wc-cite-sub');
	const synergyEl = el('div', 'zbf-wc-synergy');
	const groupBtn = el('button', 'zbf-wc-link zbf-word-group-action');
	groupBtn.type = 'button';
	const uncitedGroupBtn = el('button', 'zbf-wc-link zbf-word-uncited-action');
	uncitedGroupBtn.type = 'button';
	const groupMatrixBtn = el('button', 'zbf-wc-link zbf-word-matrix-action');
	groupMatrixBtn.type = 'button';
	const openWorkspaceBtn = el('button', 'zbf-wc-link zbf-word-open-ws-action');
	openWorkspaceBtn.type = 'button';
	synergyEl.append(groupBtn, uncitedGroupBtn, groupMatrixBtn, openWorkspaceBtn);
	const citeFootEl = el('div', 'zbf-wc-cite-foot');
	citeFootEl.append(keywords.root, synergyEl);
	citeCard.append(citeHeadEl, citeTitleRow, citeSubEl, citeFootEl);

	// 4. Standalone Action Bar
	const actionsEl = el('div', 'zbf-wc-actions');
	const insertBtn = el('button', 'zbf-word-cite-action');
	insertBtn.type = 'button';
	const refreshBtn = el('button', 'zbf-word-refresh-action');
	refreshBtn.type = 'button';
	const refreshIcon = buildCitationTiles(doc, insertBtn, refreshBtn);
	refreshBtn.addEventListener('click', () => {
		refreshIcon.classList?.remove?.('is-spinning');
		void (refreshIcon as unknown as { offsetWidth?: number }).offsetWidth;
		refreshIcon.classList?.add?.('is-spinning');
	}, { signal });
	actionsEl.append(insertBtn, refreshBtn);
	const overviewBtn = el('button', 'zbf-wc-overview');
	overviewBtn.type = 'button';

	// 5. Governance Cards Below Action Bar (Orphan Recovery -> Metadata Reminders)
	const orphanRefs = createOrphanAccordionDom(doc);
	const reminderRefs = createReminderCardDom(doc, reminderHeadCb, signal);
	mainView.append(docCard, statStrip, citeCard, actionsEl, overviewBtn, orphanRefs.box, reminderRefs.root);

	const receiptEl = el('div', 'zbf-wc-receipt');
	receiptEl.hidden = true;
	receiptEl.setAttribute('role', 'status');

	root.append(mainView, receiptEl);
	body.appendChild(root);

	return {
		root, mainView, docCard, docRow, overviewBtn, wBadge, docNameEl, docStemEl, docExtEl, docDot, docStatusEl, colSepEl, colBtn, docSwitchBtn, docSwitchLbl,
		statStrip, citedCell: c1.cell, citedValEl: c1.val, citedLblEl: c1.lbl, inTextValEl: c2.val, inTextLblEl: c2.lbl,
		orphanCell: c3.cell, orphanValEl: c3.val, orphanLblEl: c3.lbl,
		citeCard, citeKickerEl, citeFreqEl, keywords, citeTitleEl, citeSubEl, synergyEl, groupBtn, uncitedGroupBtn, groupMatrixBtn, openWorkspaceBtn,
		actionsEl, insertBtn, refreshBtn, receiptEl, orphanRefs, reminderRefs,
		activeItem: null, lastItemIDs: [], lastGroup: null, lastUncitedGroupIDs: [],
	};
}

export function renderWordCitePanel(
	st: WordCiteBodyState,
	vm: WordCiteViewModel,
	orphanCb: OrphanDomCallbacks,
	reminderCb: Pick<ReminderDomCallbacks, 'onLocateItem' | 'onOpenItem' | 'onIgnoreItem' | 'onRestoreItem'>,
): void {
	const doc = st.root.ownerDocument!;

	setPanelProperty(st.docRow, 'hidden', !vm.showDocSwitcher);
	setPanelProperty(st.docCard, 'hidden', !vm.showDocSwitcher);
	st.docCard.classList.toggle('is-live', vm.hasWordSession);
	st.wBadge.classList.toggle('is-live', vm.hasWordSession);
	st.docDot.classList.toggle('is-live', vm.hasWordSession && !vm.isDelayedUpdates);
	st.docDot.classList.toggle('is-delayed', vm.isDelayedUpdates);
	setPanelText(st.docStemEl, vm.docStem);
	setPanelText(st.docExtEl, vm.docExt);
	setPanelProperty(st.docNameEl, 'title', vm.docSwitchTitle);
	setPanelText(st.docStatusEl, vm.docStatusText);
	setPanelProperty(st.docStatusEl, 'title', vm.docStatusTitle);
	st.docStatusEl.classList.toggle('is-delayed', vm.isDelayedUpdates);
	setPanelProperty(st.colSepEl, 'hidden', !vm.showCollectionButton);
	setPanelProperty(st.colBtn, 'hidden', !vm.showCollectionButton);
	setPanelText(st.colBtn, vm.colButtonText);
	setPanelProperty(st.colBtn, 'title', vm.colButtonTitle);
	setPanelProperty(st.docSwitchBtn, 'hidden', !vm.isMultiSession);
	setPanelProperty(st.docSwitchBtn, 'disabled', !vm.isMultiSession);
	setPanelProperty(st.docSwitchBtn, 'title', vm.docSwitchTitle);
	setPanelText(st.docSwitchLbl, vm.sessionBadgeText);

	setPanelProperty(st.statStrip, 'hidden', !vm.showSummaryCounts);
	st.statStrip.classList.toggle('is-live', vm.hasWordSession);
	setPanelProperty(st.statStrip, 'title', vm.statStrip.tooltip);
	setPanelText(st.citedValEl, vm.statStrip.citedValue);
	setPanelText(st.citedLblEl, vm.statStrip.citedLabel);
	st.citedCell.classList.toggle('is-interactive', vm.showCollectionButton);
	setPanelProperty(st.citedCell, 'title', vm.showCollectionButton ? vm.colButtonTitle : vm.statStrip.tooltip);
	setPanelProperty(st.citedCell, 'tabIndex', vm.showCollectionButton ? 0 : -1);
	setPanelAttribute(st.citedCell, 'role', vm.showCollectionButton ? 'button' : null);
	setPanelText(st.inTextValEl, vm.statStrip.inTextValue);
	setPanelText(st.inTextLblEl, vm.statStrip.inTextLabel);
	setPanelText(st.orphanValEl, vm.statStrip.orphanValue);
	setPanelText(st.orphanLblEl, vm.statStrip.orphanLabel);
	st.orphanCell.classList.toggle('is-warn', vm.statStrip.orphanWarn);
	const orphanInteractive = vm.statStrip.orphanWarn && vm.orphanCard.visible;
	st.orphanCell.classList.toggle('is-interactive', orphanInteractive);
	setPanelProperty(st.orphanCell, 'tabIndex', orphanInteractive ? 0 : -1);
	setPanelAttribute(st.orphanCell, 'role', orphanInteractive ? 'button' : null);

	st.citeCard.classList.toggle('is-live', vm.hasWordSession);
	setPanelText(st.citeKickerEl, vm.currentCite.kicker);
	setPanelProperty(st.citeFreqEl, 'hidden', !vm.currentCite.freqText);
	setPanelText(st.citeFreqEl, vm.currentCite.freqText);
	st.citeFreqEl.classList.toggle('is-uncited', vm.currentCite.freqUncited);
	setPanelProperty(st.citeKickerEl, 'hidden', !vm.currentCite.kicker);
	setPanelText(st.citeTitleEl, vm.currentCite.title);
	setPanelProperty(st.citeTitleEl, 'title', vm.currentCite.tooltip);
	setPanelProperty(st.citeSubEl, 'hidden', !vm.currentCite.submeta);
	setPanelText(st.citeSubEl, vm.currentCite.submeta);

	setPanelProperty(st.groupBtn, 'hidden', !vm.groupButtonText);
	setPanelProperty(st.groupBtn, 'disabled', vm.refreshDisabled);
	setPanelText(st.groupBtn, vm.groupButtonText);
	setPanelProperty(st.groupBtn, 'title', vm.groupButtonTitle);
	setPanelProperty(st.uncitedGroupBtn, 'hidden', !vm.uncitedGroupButtonText);
	setPanelProperty(st.uncitedGroupBtn, 'disabled', vm.refreshDisabled);
	setPanelText(st.uncitedGroupBtn, vm.uncitedGroupButtonText);
	setPanelProperty(st.uncitedGroupBtn, 'title', vm.uncitedGroupButtonTitle);
	setPanelProperty(st.groupMatrixBtn, 'hidden', !vm.showGroupMatrixButton);
	setPanelText(st.groupMatrixBtn, vm.zh ? '对比矩阵' : 'Matrix');
	setPanelProperty(st.groupMatrixBtn, 'title', vm.groupMatrixTitle);
	setPanelProperty(st.openWorkspaceBtn, 'hidden', !vm.showOpenWorkspaceButton);
	setPanelText(st.openWorkspaceBtn, vm.zh ? '打开阅读 ↗' : 'Read ↗');
	setPanelProperty(st.openWorkspaceBtn, 'title', vm.zh ? '在 Workspace 中打开或聚焦当前文献阅读标签' : 'Open or focus this item in Workspace');
	setPanelProperty(st.synergyEl, 'hidden', st.groupBtn.hidden && st.uncitedGroupBtn.hidden && st.groupMatrixBtn.hidden && st.openWorkspaceBtn.hidden);

	updateCitationTiles(st.insertBtn, st.refreshBtn, vm, st.lastItemIDs.length);
	setPanelProperty(st.insertBtn, 'disabled', vm.insertDisabled);
	setPanelProperty(st.refreshBtn, 'disabled', vm.refreshDisabled);
	setPanelProperty(st.refreshBtn, 'lang', vm.zh ? 'zh-CN' : 'en');
	setPanelProperty(st.refreshBtn, 'title', vm.refreshTitle);
	setPanelAttribute(st.refreshBtn, 'aria-label', vm.refreshTitle);

	renderReceiptDom(doc, st.receiptEl, vm.receipt, orphanCb);
	renderOrphanCardDom(doc, st.orphanRefs, vm.orphanCard, vm.orphanDisabled, orphanCb);
	renderReminderCardDom(doc, st.reminderRefs, vm.reminders, vm.zh, reminderCb);
}
