// Flow network protocol v1. The three packages ship the same independent module.
// Only a waiting ticket can wake its own caller. Never share request headers,
// paths, bodies, transport objects, response data or a credential fingerprint.
type Client = "RefFlow" | "MetaFlow" | "BridgeFlow";
interface Ticket { client: Client; origin: string; ready: () => boolean; wake: () => void; drop: () => void; checkPressure?: () => void }
interface Lane { waiting: number; limit: number }
interface Cooldown { until: number; status: number }
interface State {
  protocol: 1;
  clients: Client[];
  active: string[];
  pending: Ticket[];
  draining?: boolean;
  last: Record<Client, number>;
  turn: number;
  cooldowns: Map<string, Cooldown>;
  started: number;
  rejected: number;
  peak: number;
  originPeak: number;
}
interface Registry { ZoteroFlowNetworkV1?: State }
interface Connection { host: Registry; state: State; client: Client; waiting: Set<Ticket> }
let connection: Connection | undefined;
let stopped = false;

function empty(): State {
  return {
    protocol: 1,
    clients: [],
    active: [],
    pending: [],
    last: { RefFlow: 0, MetaFlow: 0, BridgeFlow: 0 },
    turn: 0,
    cooldowns: new Map(),
    started: 0,
    rejected: 0,
    peak: 0,
    originPeak: 0,
  };
}

// Another add-on version may own this property. Keep a bounded local queue
// if that registry cannot be joined, without replacing another client's state.
function join(host: Registry, client: Client): Connection {
  const state = host.ZoteroFlowNetworkV1;
  if (state === undefined) {
    const fresh = empty();
    Object.defineProperty(host, "ZoteroFlowNetworkV1", { value: fresh, configurable: true });
    fresh.clients.push(client);
    return { host, state: fresh, client, waiting: new Set() };
  }
  const mutableList = (list: unknown) => Array.isArray(list) && Object.isExtensible(list);
  if (state?.protocol !== 1 || ![state.clients, state.active, state.pending].every(mutableList)
    || !state.last || !Number.isFinite(state.last[client]) || !Number.isFinite(state.turn)
    || Object.isFrozen(state) || Object.isFrozen(state.last)
    || typeof state.cooldowns?.get !== "function" || typeof state.cooldowns.set !== "function"
    || typeof state.cooldowns.delete !== "function" || typeof state.cooldowns.keys !== "function") {
    throw new Error("Incompatible Flow network registry");
  }
  state.clients.push(client);
  return { host, state, client, waiting: new Set() };
}

export function connectFlowNetwork(host: object, client: Client) {
  if (connection?.host === host && connection.client === client)
    return;
  disconnectFlowNetwork();
  try {
    connection = join(host, client);
  }
  catch {
    connection = { ...join({}, client), host };
  }
  stopped = false;
}

function retire({ state, host }: Connection) {
  if (state.clients.length || state.active.length || state.pending.length)
    return;
  try {
    if (host.ZoteroFlowNetworkV1 === state)
      delete host.ZoteroFlowNetworkV1;
  }
  catch { /* A foreign host property can become inaccessible during shutdown. */ }
}

export function cancelFlowQueue() {
  if (connection) {
    for (const ticket of [...connection.waiting])
      ticket.drop();
  }
}

export function disconnectFlowNetwork() {
  if (!connection)
    return;
  const entry = connection;
  stopped = true;
  cancelFlowQueue();
  const index = entry.state.clients.indexOf(entry.client);
  if (index >= 0)
    entry.state.clients.splice(index, 1);
  connection = undefined;
  retire(entry);
}

function sameOrigin(state: State, origin: string) {
  let total = 0;
  for (const key of state.active) {
    if (key === origin)
      total++;
  }
  return total;
}

// A window or extension can unload between admission and dispatch. Its
// callbacks may be invalid across compartments. Isolate only that ticket.
function discard(state: State, ticket: Ticket) {
  try {
    ticket.drop();
  }
  catch { /* Detached realm: the shared queue still needs to make progress. */ }
  const pos = state.pending.indexOf(ticket);
  if (pos !== -1)
    state.pending.splice(pos, 1);
}

// Select the least recently served plugin, FIFO among its eligible tickets.
// A saturated provider never prevents work for a different provider.
function drain(state: State) {
  if (state.draining)
    return;
  state.draining = true;
  try {
    while (state.active.length < 12 && state.pending.length) {
      let next: Ticket | undefined;
      let oldest = Infinity;
      for (let i = 0; i < state.pending.length; i++) {
        const job = state.pending[i];
        try {
          const last = state.last[job.client];
          if (last >= oldest || sameOrigin(state, job.origin) >= 4 || !job.ready())
            continue;
          oldest = last;
          next = job;
          if (!last)
            break;
        }
        catch {
          discard(state, job);
          i--;
        }
      }
      if (!next)
        break;
      try {
        next.wake();
      }
      catch { discard(state, next); }
      // A stale no-op callback must not create an infinite dispatch loop.
      if (state.pending.includes(next))
        discard(state, next);
    }
  }
  finally { state.draining = false; }
}

function pressure(state: State, origin: string, privateRequest: boolean) {
  const now = Date.now();
  let limit: Cooldown | undefined;
  for (const code of privateRequest ? [503] : [429, 503]) {
    const key = `${code}:${origin}`;
    const entry = state.cooldowns.get(key);
    if (entry && entry.until <= now)
      state.cooldowns.delete(key);
    else if (entry && (!limit || entry.until > limit.until))
      limit = entry;
  }
  if (limit)
    return Object.assign(new Error("Flow service cooldown"), { status: limit.status, retryAfterMs: limit.until - now });
}

export function runFlowNetwork<T>(
  origin: string,
  signal: AbortSignal | undefined,
  deadline: number,
  send: (defer: (status: number, ms: number) => void) => Promise<T>,
  privateRequest = false,
  gate?: { ready: () => boolean; lane: Lane },
): Promise<T> {
  const owner = connection;
  if (signal?.aborted || stopped)
    return Promise.reject(signal?.reason ?? new Error("Flow request cancelled"));
  if (!owner)
    return send(() => {});
  const { state, client } = owner;
  const defer = (status: number, ms: number) => {
    if (owner !== connection || (status !== 503 && (status !== 429 || privateRequest)) || !(ms > 0) || !Number.isFinite(ms))
      return;
    const until = Math.min(Number.MAX_SAFE_INTEGER, Date.now() + ms);
    const key = `${status}:${origin}`;
    if ((state.cooldowns.get(key)?.until ?? 0) >= until)
      return;
    state.cooldowns.delete(key);
    if (state.cooldowns.size >= 128) {
      const now = Date.now();
      for (const [name, value] of state.cooldowns) {
        if (value.until <= now)
          state.cooldowns.delete(name);
      }
    }
    if (state.cooldowns.size >= 128)
      state.cooldowns.delete(state.cooldowns.keys().next().value!);
    state.cooldowns.set(key, { status, until });
    // Release blocked lanes even if no slot is available to wake them. Older
    // v1 tickets still check the cooldown when they start.
    for (let i = state.pending.length - 1; i >= 0; i--) {
      const job = state.pending[i];
      try {
        if (job.origin === origin)
          job.checkPressure?.();
      }
      catch { discard(state, job); }
    }
  };
  return new Promise<T>((resolve, reject) => {
    let timer: ReturnType<typeof globalThis.setTimeout> | undefined;
    let ticket: Ticket;
    const remove = () => {
      if (!owner.waiting.delete(ticket))
        return false;
      const pos = state.pending.indexOf(ticket);
      if (pos >= 0)
        state.pending.splice(pos, 1);
      // Losing a window must still settle the promise after unlinking it.
      try {
        if (gate)
          gate.lane.waiting--;
        globalThis.clearTimeout(timer);
        signal?.removeEventListener("abort", ticket.drop);
      }
      catch (error) {
        reject(error);
        return false;
      }
      return true;
    };
    const drop = () => {
      if (!remove())
        return;
      try {
        reject(signal?.reason ?? new Error("Flow request cancelled"));
      }
      catch (error) { reject(error); }
    };
    const start = () => {
      const blocked = pressure(state, origin, privateRequest);
      if (signal?.aborted || connection !== owner || Date.now() >= deadline || blocked) {
        state.rejected++;
        reject(signal?.reason ?? blocked ?? new Error("Flow queue timed out"));
        return;
      }
      state.active.push(origin);
      state.last[client] = ++state.turn;
      state.started++;
      state.peak = Math.max(state.peak, state.active.length);
      state.originPeak = Math.max(state.originPeak, sameOrigin(state, origin));
      const execute = async () => {
        try {
          resolve(await send(defer));
        }
        catch (error) {
          reject(error);
        }
        finally {
          state.active.splice(state.active.indexOf(origin), 1);
          drain(state);
          retire(owner);
        }
      };
      void execute();
    };
    const ready = () => gate?.ready() ?? true;
    const wake = () => {
      if (owner.waiting.has(ticket) && state.active.length < 12 && sameOrigin(state, origin) < 4 && ready() && remove()) {
        try {
          start();
        }
        catch (error) { reject(error); }
      }
    };
    const checkPressure = () => {
      const blocked = pressure(state, origin, privateRequest);
      if (blocked && remove()) {
        state.rejected++;
        reject(blocked);
      }
    };
    ticket = { origin, client, ready, wake, drop, checkPressure };
    if (state.active.length < 12 && sameOrigin(state, origin) < 4 && ready()) {
      start();
      return;
    }
    const blocked = pressure(state, origin, privateRequest);
    const delay = Math.min(15_000, deadline - Date.now());
    let waiting = 0;
    for (let i = state.pending.length - 1; i >= 0; i--) {
      const job = state.pending[i];
      try {
        if (job.origin === origin && ++waiting >= 32)
          break;
      }
      catch { discard(state, job); }
    }
    if (blocked || delay <= 0 || state.pending.length >= 128 || (gate && gate.lane.waiting >= gate.lane.limit)
      || waiting >= 32) {
      state.rejected++;
      reject(blocked ?? new Error(delay <= 0 ? "Flow queue timed out" : "Flow queue full"));
      return;
    }
    owner.waiting.add(ticket);
    if (gate)
      gate.lane.waiting++;
    state.pending.push(ticket);
    try {
      timer = globalThis.setTimeout(() => {
        if (remove()) {
          state.rejected++;
          reject(new Error("Flow queue timed out"));
        }
      }, delay);
      signal?.addEventListener("abort", drop, { once: true });
    }
    catch (error) {
      remove();
      reject(error);
    }
  });
}
