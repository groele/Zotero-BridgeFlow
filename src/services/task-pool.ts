export class TaskPool {
	private running = 0;
	private readonly pending = new Map<number, Set<() => void>>();
	private readonly order = new Map<() => void, number>();
	private dispatched = 0;
	get usage() { return { active: this.running, waiting: this.order.size }; }
	private readonly concurrency: number;
	constructor(concurrency = 3) {
		this.concurrency = concurrency;
		if (!Number.isSafeInteger(concurrency) || concurrency < 1) throw new RangeError('Invalid concurrency');
	}
	submit<T>(task: () => Promise<T>, priority = 0, signal?: AbortSignal): Promise<T> {
		return new Promise((resolve, reject) => {
			if (signal?.aborted) { reject(new Error('Cancelled')); return; }
			if (this.order.size >= 1024) { reject(new Error('Task queue full')); return; }
			const rank = Number.isFinite(priority) ? priority : 0;
			const queue = this.pending.get(rank) ?? new Set<() => void>();
			const cancel = () => {
				this.order.delete(run);
				queue.delete(run);
				if (!queue.size) this.pending.delete(rank);
				reject(new Error('Cancelled'));
			};
			const run = () => {
				signal?.removeEventListener('abort', cancel);
				this.running++;
				void Promise.resolve().then(() => {
					// The window may have closed between reservation and dispatch.
					if (signal?.aborted) throw new Error('Cancelled');
					return task();
				}).then(resolve, reject).finally(() => {
					this.running--;
					this.drain();
				});
			};
			queue.add(run);
			this.order.set(run, rank);
			this.pending.set(rank, queue);
			signal?.addEventListener('abort', cancel, { once: true });
			this.drain();
		});
	}
	private drain(): void {
		while (this.running < this.concurrency && this.pending.size) {
			// Reserve every sixteenth dispatch for the oldest outstanding ticket.
			let highest = -Infinity;
			if (++this.dispatched % 16 === 0) highest = this.order.values().next().value!;
			else for (const rank of this.pending.keys()) if (rank > highest) highest = rank;
			const queue = this.pending.get(highest)!;
			const run = queue.values().next().value!;
			queue.delete(run);
			this.order.delete(run);
			if (!queue.size) this.pending.delete(highest);
			run();
		}
	}
}
export const backgroundPool = new TaskPool();
