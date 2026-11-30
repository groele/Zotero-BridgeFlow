import assert from 'node:assert/strict';
import test from 'node:test';
import { createEmptyWorkspaceState } from '../src/domains/workspace/store/state-backup-ops.ts';
import { WorkspaceDiskCache } from '../src/domains/workspace/store/workspace-disk-cache.ts';

function session(id, name, extra = {}) {
	return {
		id,
		name,
		createdAt: extra.createdAt ?? 10,
		...(extra.isTemplate ? { isTemplate: true } : {}),
		groups: [],
		pinnedKeys: [],
		openKeys: [...(extra.openKeys || [])],
		remarks: {},
		collapsed: [],
		virtualMembers: { ...(extra.virtualMembers || {}) },
		remarkModes: {},
	};
}

function stateWith(sessions) {
	return { ...createEmptyWorkspaceState(), sessions };
}

test('durable session merge matches ids and keeps same-name sessions apart', () => {
	const cache = new WorkspaceDiskCache();
	const current = stateWith([
		session('a', 'Read', {
			createdAt: 20,
			openKeys: ['item:1'],
			virtualMembers: { 'item:1': { key: 'item:1' } },
		}),
	]);
	const disk = stateWith([
		session('b', 'Read', {
			createdAt: 30,
			openKeys: ['item:2'],
			virtualMembers: { 'item:2': { key: 'item:2' } },
		}),
	]);

	assert.equal(cache.mergeDurableState(current, disk), true);
	assert.deepEqual(current.sessions.map((item) => item.id).sort(), ['a', 'b']);
	const kept = current.sessions.find((item) => item.id === 'a');
	const added = current.sessions.find((item) => item.id === 'b');
	assert.deepEqual(kept.openKeys, ['item:1']);
	assert.deepEqual(added.openKeys, ['item:2']);
	assert.deepEqual(Object.keys(kept.virtualMembers), ['item:1']);
	assert.deepEqual(Object.keys(added.virtualMembers), ['item:2']);
	cache.dispose();
});

test('durable session merge still unions open keys when the session id matches', () => {
	const cache = new WorkspaceDiskCache();
	const current = stateWith([
		session('a', 'Read', {
			openKeys: ['item:1'],
			virtualMembers: { 'item:1': { key: 'item:1' } },
		}),
	]);
	const disk = stateWith([
		session('a', 'Renamed', {
			openKeys: ['item:2'],
			virtualMembers: { 'item:2': { key: 'item:2' } },
		}),
	]);

	assert.equal(cache.mergeDurableState(current, disk), true);
	assert.equal(current.sessions.length, 1);
	assert.equal(current.sessions[0].name, 'Read');
	assert.deepEqual([...current.sessions[0].openKeys].sort(), ['item:1', 'item:2']);
	assert.deepEqual(Object.keys(current.sessions[0].virtualMembers).sort(), ['item:1', 'item:2']);
	cache.dispose();
});

test('template sessions with the same name and different ids both stay templates', () => {
	const cache = new WorkspaceDiskCache();
	const current = stateWith([
		session('t1', 'Weekly', { isTemplate: true, createdAt: 5 }),
	]);
	const disk = stateWith([
		session('t2', 'Weekly', {
			isTemplate: true,
			createdAt: 8,
			openKeys: ['item:9'],
			virtualMembers: { 'item:9': { key: 'item:9' } },
		}),
	]);

	assert.equal(cache.mergeDurableState(current, disk), true);
	assert.equal(current.sessions.length, 2);
	assert.equal(current.sessions.every((item) => item.isTemplate === true), true);
	const original = current.sessions.find((item) => item.id === 't1');
	const incoming = current.sessions.find((item) => item.id === 't2');
	assert.deepEqual(original.openKeys, []);
	assert.deepEqual(original.virtualMembers, {});
	assert.deepEqual(incoming.openKeys, ['item:9']);
	assert.deepEqual(Object.keys(incoming.virtualMembers), ['item:9']);
	cache.dispose();
});
