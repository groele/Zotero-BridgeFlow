import test from 'node:test';
import assert from 'node:assert/strict';
import {
	sanitizeMarginDisplayText,
	shouldCollapseMarginComment,
} from '../src/services/annotations/margin-text-sanitize.ts';
import {
	computeResponsivePageLayout,
	renderPageLeaderLines,
	resolveScrolledCardAnchor,
} from '../src/domains/visual-notes/reader/margin-peek-and-leaders.ts';

function makeCard(overrides = {}) {
	return {
		item: {
			id: 1,
			key: 'ANN00001',
			pageIndex: 0,
			pageLabel: '1',
			type: 'highlight',
			color: '#ffd400',
			colorLabel: '重点',
			text: 'sample',
			comment: 'note',
			tags: [],
			rect: { x1: 0.1, y1: 0.2, x2: 0.4, y2: 0.25 },
		},
		side: 'left',
		anchorY: 160,
		top: 164,
		height: 96,
		...overrides,
	};
}

function makeFakeSvgDocument() {
	class FakeEl {
		constructor(tag) {
			this.tag = tag;
			this.attrs = new Map();
			this.children = [];
		}
		setAttribute(k, v) { this.attrs.set(k, String(v)); }
		getAttribute(k) { return this.attrs.get(k) ?? null; }
		appendChild(child) { this.children.push(child); return child; }
		append(...nodes) { this.children.push(...nodes); }
		removeChild(child) {
			const idx = this.children.indexOf(child);
			if (idx >= 0) this.children.splice(idx, 1);
			return child;
		}
		get firstChild() { return this.children[0] ?? null; }
	}
	return {
		createElementNS(_ns, tag) { return new FakeEl(tag); },
		FakeEl,
	};
}

test('sanitizeMarginDisplayText strips PUA boxes, zero-width chars, translation markers and excess blank lines', () => {
	const dirty = '  \uFEFF\uE001核心结论\u200B\u200D 🔤 \uFFFC  \r\n\r\n\r\n\r\n第二段\uF8FF   \n\n\n[Supports · P.2](zotero://open-pdf/library/items/ABCD1234?page=2&annotation=ANN00002)  ';
	const cleaned = sanitizeMarginDisplayText(dirty);
	assert.equal(
		cleaned,
		'核心结论\n\n第二段\n\n[Supports · P.2](zotero://open-pdf/library/items/ABCD1234?page=2&annotation=ANN00002)',
	);
	assert.equal(sanitizeMarginDisplayText(''), '');
});

test('shouldCollapseMarginComment triggers when length > 110 or line count > 4', () => {
	assert.equal(shouldCollapseMarginComment(''), false);
	assert.equal(shouldCollapseMarginComment('短评注\n第二行\n第三行\n第四行'), false);
	assert.equal(shouldCollapseMarginComment('a'.repeat(110)), false);
	assert.equal(shouldCollapseMarginComment('a'.repeat(111)), true);
	assert.equal(shouldCollapseMarginComment('L1\nL2\nL3\nL4\nL5'), true);
});

test('resolveScrolledCardAnchor offsets Y by side scrollTop and clips cards outside page bounds', () => {
	const leftCard = makeCard({ side: 'left', top: 200, height: 90 });
	const rightCard = makeCard({ side: 'right', top: 200, height: 90 });

	// Unscrolled: visible at top + 22
	const base = resolveScrolledCardAnchor(leftCard, 800, { left: 0, right: 0 });
	assert.equal(base.visible, true);
	assert.equal(base.cardAnchorY, 222);

	// Scroll left rail down by 120px: left shifts up, right is untouched
	const leftScrolled = resolveScrolledCardAnchor(leftCard, 800, { left: 120, right: 0 });
	assert.equal(leftScrolled.visible, true);
	assert.equal(leftScrolled.cardAnchorY, 102);

	const rightUntouched = resolveScrolledCardAnchor(rightCard, 800, { left: 120, right: 0 });
	assert.equal(rightUntouched.visible, true);
	assert.equal(rightUntouched.cardAnchorY, 222);

	// Scroll left rail past card anchor -> clipped (hidden)
	const clippedTop = resolveScrolledCardAnchor(leftCard, 800, { left: 260, right: 0 });
	assert.equal(clippedTop.visible, false);

	// Card positioned below page height before scrolling -> clipped; after scrolling down -> visible
	const lowerCard = makeCard({ side: 'left', top: 920, height: 90 });
	assert.equal(resolveScrolledCardAnchor(lowerCard, 800, { left: 0, right: 0 }).visible, false);
	const broughtIntoView = resolveScrolledCardAnchor(lowerCard, 800, { left: 200, right: 0 });
	assert.equal(broughtIntoView.visible, true);
	assert.equal(broughtIntoView.cardAnchorY, 742);
});

test('renderPageLeaderLines omits clipped cards and updates endDot Y on local scroll', () => {
	const doc = makeFakeSvgDocument();
	const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
	const cards = [
		makeCard({ item: { ...makeCard().item, key: 'TOP1' }, side: 'left', top: 40, height: 80 }),
		makeCard({ item: { ...makeCard().item, key: 'MID1' }, side: 'left', top: 300, height: 80 }),
		makeCard({ item: { ...makeCard().item, key: 'BOT1' }, side: 'left', top: 900, height: 80 }),
	];

	renderPageLeaderLines({
		doc,
		svg,
		pageWidth: 600,
		pageHeight: 800,
		cards,
		activeKey: null,
		scrollOffsetBySide: { left: 150, right: 0 },
	});

	const endDots = svg.children.filter((el) => el.getAttribute('class') === 'zbf-margin-dot-end');
	assert.deepEqual(
		endDots.map((d) => ({ key: d.getAttribute('data-ann-key'), cy: Number(d.getAttribute('cy')) })),
		[
			{ key: 'MID1', cy: 172 },
			{ key: 'BOT1', cy: 772 },
		],
	);
});

test('computeResponsivePageLayout clamps rail widths and routes cards away from narrow side unless avoidRight wins', () => {
	const itemLeft = makeCard().item;
	const itemRight = { ...makeCard().item, id: 2, key: 'ANN00002', rect: { x1: 0.6, y1: 0.3, x2: 0.9, y2: 0.35 } };

	// Narrow left (< 148), ample right (>= 170) -> route all to right
	const narrowLeft = computeResponsivePageLayout({
		pageItems: [itemLeft, itemRight],
		pageHeight: 800,
		scale: 1,
		avoidRight: false,
		pageRect: { left: 100, right: 700 },
		viewRect: { left: 0, right: 920 },
	});
	assert.equal(narrowLeft.routing, 'force-right');
	assert.equal(narrowLeft.leftRailW, 156);
	assert.equal(narrowLeft.rightRailW, 196);
	assert.equal(narrowLeft.layout.left.cards.length, 0);
	assert.equal(narrowLeft.layout.right.cards.length, 2);

	// Widened margin avoidRight overrides narrow-left routing
	const widened = computeResponsivePageLayout({
		pageItems: [itemLeft, itemRight],
		pageHeight: 800,
		scale: 1,
		avoidRight: true,
		pageRect: { left: 100, right: 700 },
		viewRect: { left: 0, right: 920 },
	});
	assert.equal(widened.routing, 'force-left');
	assert.equal(widened.layout.left.cards.length, 2);
	assert.equal(widened.layout.right.cards.length, 0);
});
