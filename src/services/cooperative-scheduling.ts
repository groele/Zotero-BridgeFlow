export const monotonicNow = (): number => globalThis.performance?.now?.() ?? Date.now();

/** Resume on a new task so native input, cancellation and paint can run between batches. */
export function yieldToHost(): Promise<void> {
	const thread = (globalThis as any).Services?.tm;
	if (typeof thread?.dispatchToMainThread === 'function') return new Promise(resolve => thread.dispatchToMainThread(resolve));
	if (typeof globalThis.MessageChannel !== 'function') return new Promise(resolve => setTimeout(resolve, 0));
	return new Promise(resolve => {
		const { port1, port2 } = new MessageChannel();
		port1.onmessage = () => {
			port1.close();
			port2.close();
			resolve();
		};
		port2.postMessage(null);
	});
}
