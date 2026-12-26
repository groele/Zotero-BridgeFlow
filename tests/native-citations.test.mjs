import test from 'node:test';
import assert from 'node:assert/strict';
import { referenceQuery, reliableMatch } from '../src/domains/pdf-reader/native-citations.ts';
import { computeResponsivePageLayout } from '../src/domains/pdf-reader/margin-peek-and-leaders.ts';

test('native references use DOI links and retain a text fallback', () => {
  assert.equal(referenceQuery('[7] Wang', 'https://doi.org/10.1103%2Ffoo'), 'Wang');
  assert.equal(referenceQuery('[7] Wang', 'https://doi.org/10.1103/foo%28test%29?x=1'), '10.1103/foo(test)');
  assert.equal(referenceQuery('[7] Wang', 'https://example.com/doi.org/10.1103/foo'), 'Wang');
  assert.equal(referenceQuery('[7] Wang', 'https://doi.org/10.1103/%xy'), 'Wang');
});
test('ambiguous and fuzzy matches require manual lookup', () => {
  const a = { itemID: 1, source: 'doi' };
  assert.equal(reliableMatch([a]), a);
  assert.equal(reliableMatch([a, {...a, itemID: 2}]), undefined);
  assert.equal(reliableMatch([{ ...a, source: 'library-weighted' }]), undefined);
});
test('right margin respects widened pages and narrow screens', () => {
  const layout = (forceRight, avoidRight) => computeResponsivePageLayout({
    pageItems: [], pageHeight: 900, scale: 1, forceRight, avoidRight,
    pageRect: {left: 8, right: 950}, viewRect: {left: 0, right: 1000}
  });
  assert.equal(layout(true, false).routing, 'force-right');
  assert.equal(layout(false, false).routing, 'both');
  assert.equal(layout(true, true).routing, 'force-left');
});
