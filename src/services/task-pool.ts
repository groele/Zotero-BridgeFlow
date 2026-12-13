export class TaskPool {
	private running = 0;
	private pending: { priority: number; run(): void }[] = [];
	private readonly concurrency: number;
	constructor(concurrency = 3) {
		this.concurrency = concurrency;
		if (!Number.isSafeInteger(concurrency) || concurrency < 1) throw new RangeError('Invalid concurrency');
	}
	submit<T>(task: () => Promise<T>, priority = 0, signal?: AbortSignal): Promise<T> {
		return new Promise((resolve, reject) => {
			const cancel = () => {
				this.pending = this.pending.filter(entry => entry !== job);
				reject(new Error('Cancelled'));
			};
			const job = { priority, run: () => {
				signal?.removeEventListener('abort', cancel);
				this.running++;
				void Promise.resolve().then(task).then(resolve, reject).finally(() => {
					this.running--;
					this.drain();
				});
			} };
			if (signal?.aborted) { cancel(); return; }
			signal?.addEventListener('abort', cancel, { once: true });
			const pos = this.pending.findIndex(it => it.priority < priority);
			if (pos < 0) this.pending.push(job);
			else this.pending.splice(pos, 0, job);
			this.drain();
		});
	}
	private drain(): void {
		while (this.running < this.concurrency && this.pending.length) this.pending.shift()!.run();
	}
}
export const backgroundPool = new TaskPool();
