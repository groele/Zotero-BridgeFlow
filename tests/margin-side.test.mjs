import test from 'node:test';
import assert from 'node:assert/strict';
import { UnifiedPrefService, normalizePrefValue } from '../src/kernel/pref-service.ts';
import { PREF_PREFIX } from '../src/kernel/pref-schema.ts';
import { computeResponsivePageLayout } from '../src/domains/pdf-reader/margin-peek-and-leaders.ts';

const key = 'visualNotes.marginComments.side';
const old = PREF_PREFIX + 'visualNotes.marginComments.reserveRight';
const host = new Map();
function service() {
  return new UnifiedPrefService({ adapter: {
    get: k => host.get(k), set: (k, v) => host.set(k, v),
  } });
}

test('manual placement is stable across horizontal scrolling, assigns once, and respects handwriting protection', () => {
  const pageItems = [0.1, 0.7].map((x, i) => ({
    id: i + 1, key: 'note' + i, text: 'quote', comment: 'note', tags: [],
    rect: { x1: x, x2: x + 0.1, y1: 0.2, y2: 0.24 },
  }));
  for (const left of [-210, 10, 370]) {
    for (const [side, expected] of [['left', [[1, 2], []]], ['right', [[], [1, 2]]], ['both', [[1], [2]]]]) {
      const args = { side, pageItems, pageHeight: 800, scale: 1, pageRect: { left, right: left + 600 }, viewRect: { left: 0, right: 950 } };
      const { layout } = computeResponsivePageLayout(args);
      assert.deepEqual([layout.left, layout.right].map(c => c.cards.map(card => card.item.id)), expected);
      assert.equal(computeResponsivePageLayout({ ...args, avoidRight: true }).routing, 'force-left');
    }
  }
});

test('right-only preference migrates once and cannot override later changes or reset', () => {
  host.clear();
  host.set(old, true);
  const prefs = service();
  prefs.seedDefaults();
  assert.equal(prefs.get(key), 'right');
  prefs.set(key, 'left');
  const reloaded = service();
  reloaded.seedDefaults();
  assert.equal(reloaded.get(key), 'left');
  reloaded.resetAllDefaults();
  const reset = service();
  reset.seedDefaults();
  assert.equal(reset.get(key), 'both');
  assert.equal(normalizePrefValue(key, 'unknown'), 'both');
});

test('fresh installs and old profiles without a reserved right margin use both sides', () => {
  for (const value of [undefined, false]) {
    host.clear();
    if (value !== undefined) host.set(old, value);
    const prefs = service();
    prefs.seedDefaults();
    assert.equal(prefs.get(key), 'both');
  }
});
