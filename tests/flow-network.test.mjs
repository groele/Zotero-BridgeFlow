import test from 'node:test';
import assert from 'node:assert/strict';
import * as bridge from '../src/services/flowNetwork.ts';
import * as peer from '../src/services/flowNetwork.ts?peer';

const origin = 'https://provider.invalid';
const run = (client, send, privacy = false, gate) =>
	client.runFlowNetwork(origin, undefined, Date.now() + 5000, send, privacy, gate);

test.afterEach(() => {
	bridge.disconnectFlowNetwork();
	peer.disconnectFlowNetwork();
});

test('foreign or incomplete registries stay untouched while local limits remain in force', async () => {
	for (const foreign of [{protocol: 2}, {protocol: 1, clients: [], pending: []}, null]) {
		const host = {ZoteroFlowNetworkV1: foreign};
		bridge.connectFlowNetwork(host, 'BridgeFlow');
		await run(bridge, async defer => defer(503, 30000));
		await assert.rejects(run(bridge, async () => 1), {status: 503});
		bridge.disconnectFlowNetwork();
		assert.equal(host.ZoteroFlowNetworkV1, foreign);
		assert.deepEqual(foreign?.clients || [], []);
	}
});

test('a rate limit frees blocked public tickets immediately but preserves private callers', async () => {
	const host = {};
	bridge.connectFlowNetwork(host, 'BridgeFlow');
	peer.connectFlowNetwork(host, 'RefFlow');
	const state = host.ZoteroFlowNetworkV1;
	const lane = {waiting: 0, limit: 3};
	const gate = {lane, ready: () => false};
	const a = run(peer, async () => assert.fail(), false, gate).catch(e => e.status);
	const b = run(peer, async () => assert.fail(), true, gate).catch(e => e.status);
	await run(bridge, async defer => defer(429, 30000));
	assert.equal(lane.waiting, 1);
	assert.equal(await a, 429);
	await run(bridge, async defer => defer(503, 30000), true);
	assert.equal(state.pending.length, 0);
	assert.equal(lane.waiting, 0);
	assert.equal(await b, 503);
});

test('late responses from a disconnected client cannot throttle a surviving peer', async () => {
	const host = {};
	bridge.connectFlowNetwork(host, 'BridgeFlow');
	peer.connectFlowNetwork(host, 'MetaFlow');
	const hold = Promise.withResolvers();
	const late = run(bridge, async defer => { await hold.promise; defer(503, 60000); });
	bridge.disconnectFlowNetwork();
	hold.resolve();
	await late;
	assert.equal(await run(peer, async () => 7), 7);
	assert.deepEqual(host.ZoteroFlowNetworkV1.clients, ['MetaFlow']);
});

test('a stale registration cannot splice the last remaining peer', () => {
	const host = {};
	bridge.connectFlowNetwork(host, 'BridgeFlow');
	peer.connectFlowNetwork(host, 'MetaFlow');
	host.ZoteroFlowNetworkV1.clients.shift();
	bridge.disconnectFlowNetwork();
	assert.deepEqual(host.ZoteroFlowNetworkV1.clients, ['MetaFlow']);
});
