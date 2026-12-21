export const MAIN_TOOLBAR_SLOT_IDS = [
	'zbf-items-tb-group',
	'zbf-tb-palette-library',
	'zbf-tb-figure-library',
	'zbf-daily-folder-btn',
] as const;

export type MainToolbarSlotId = (typeof MAIN_TOOLBAR_SLOT_IDS)[number];

function findDirectChildById(doc: Document, toolbar: Element, id: string, exclude: Element): Element | null {
	const byId = doc.getElementById?.(id);
	if (byId && byId !== exclude) {
		if (byId.parentElement === toolbar) return byId;
		if (toolbar.children) {
			for (let i = 0; i < toolbar.children.length; i++) {
				if (toolbar.children[i] === byId) return byId;
			}
		}
	}
	if (toolbar.children) {
		for (let i = 0; i < toolbar.children.length; i++) {
			const child = toolbar.children[i];
			if (child && child !== exclude && child.id === id) return child;
		}
	}
	return null;
}

function nextSiblingInToolbar(toolbar: Element, node: Element): Node | null {
	if ('nextSibling' in node && node.nextSibling !== undefined) {
		return node.nextSibling;
	}
	if (toolbar.children) {
		for (let i = 0; i < toolbar.children.length; i++) {
			if (toolbar.children[i] === node) return toolbar.children[i + 1] ?? null;
		}
	}
	return null;
}

function insertAfter(toolbar: Element, node: Element, target: Element): void {
	const next = nextSiblingInToolbar(toolbar, target);
	if (next && next !== node) toolbar.insertBefore(node, next);
	else toolbar.appendChild(node);
}

/**
 * Inserts a BridgeFlow main-toolbar button/group in canonical order before the
 * flexible spacer regardless of module start or hot-toggle sequence:
 *   [Gallery/Notes group] -> [Color Studio] -> [Figure Library] -> [Daily Folder] -> <spacer>
 */
export function insertInMainToolbarSlot(
	doc: Document,
	toolbar: Element,
	node: Element,
	slotId: MainToolbarSlotId,
): void {
	const idx = MAIN_TOOLBAR_SLOT_IDS.indexOf(slotId);
	if (slotId === 'zbf-tb-figure-library') {
		const palette = findDirectChildById(doc, toolbar, 'zbf-tb-palette-library', node);
		if (palette) { insertAfter(toolbar, node, palette); return; }
		const daily = findDirectChildById(doc, toolbar, 'zbf-daily-folder-btn', node);
		if (daily) { toolbar.insertBefore(node, daily); return; }
		const group = findDirectChildById(doc, toolbar, 'zbf-items-tb-group', node);
		if (group) { insertAfter(toolbar, node, group); return; }
	} else if (idx >= 0) {
		for (let i = idx + 1; i < MAIN_TOOLBAR_SLOT_IDS.length; i++) {
			const after = findDirectChildById(doc, toolbar, MAIN_TOOLBAR_SLOT_IDS[i], node);
			if (after) { toolbar.insertBefore(node, after); return; }
		}
		for (let i = idx - 1; i >= 0; i--) {
			const before = findDirectChildById(doc, toolbar, MAIN_TOOLBAR_SLOT_IDS[i], node);
			if (before) { insertAfter(toolbar, node, before); return; }
		}
	}
	const anchor = toolbar.querySelector?.(':scope > spacer[flex="1"]') || toolbar.lastElementChild || null;
	if (anchor && anchor !== node) toolbar.insertBefore(node, anchor);
	else toolbar.appendChild(node);
}
