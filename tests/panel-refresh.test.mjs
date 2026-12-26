import test from 'node:test';
import assert from 'node:assert/strict';
import { setPanelText, setPanelProperty, setPanelAttribute } from '../src/domains/word-cite/word-panel/panel-text.ts';
import { ItemPanePositionCoordinator } from '../src/services/pane-positioner.ts';

test('unchanged labels retain the text node while changed and empty labels propagate', () => {
  let value = '', writes = 0;
  const label = { get textContent() { return value; }, set textContent(v) { writes++; value = v; } };
  for (const text of ['A','A','B','B','','']) setPanelText(label, text);
  assert.equal(writes, 3);
  assert.equal(value, '');
});
test('pane ordering coalesces within one turn, across neither windows nor disposal', async () => {
  const c = new ItemPanePositionCoordinator(), calls = [];
  c.queue = owner => calls.push(owner);
  const pane = () => ({ getPanes: () => [], isConnected: true });
  const a = pane(), b = pane();
  const visit = owner => c.observeAndQueue({closest: () => owner});
  visit(a); visit(a); visit(b);
  await Promise.resolve();
  assert.deepEqual(calls, [a,b]);
  visit(b); b.isConnected = false; visit(a);
  await Promise.resolve();
  assert.deepEqual(calls, [a,b,a]);
  visit(a); c.dispose(); await Promise.resolve();
  assert.equal(calls.length, 3);
});

test('reflected button state only writes changes and repairs native edits', () => {
  let writes = 0, disabled = false, role = null;
  const button = {
    get disabled() { return disabled; }, set disabled(v) { writes++; disabled = v; },
    getAttribute: () => role, setAttribute(_, value) { writes++; role = value; },
    removeAttribute() { writes++; role = null; }
  };
  for (const value of [true, true, false, false]) {
    setPanelProperty(button, 'disabled', value);
    setPanelAttribute(button, 'role', value ? 'button' : null);
  }
  assert.equal(writes, 4);
  disabled = true;
  setPanelProperty(button, 'disabled', false);
  assert.equal(disabled, false);
  assert.equal(writes, 5);
});
