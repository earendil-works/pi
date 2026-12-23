// The page's calls into the test process (`stage.ts` answers them): over a DevTools binding, one JSON message a call.

declare global {
	var __piCall: (message: string) => void;
	var __piAnswer: (id: number, ok: boolean, value: unknown) => void;
}

const waiting = new Map<number, PromiseWithResolvers<unknown>>();
// Numbered from a start of the document's own, so an answer to the document before it matches none.
let next = Math.floor(performance.timeOrigin * 1000) % 1_000_000_000_000;

globalThis.__piAnswer = (id, ok, value) => {
	const call = waiting.get(id);
	// A call of the document before this one: its answer has nobody.
	if (call === undefined) return;
	waiting.delete(id);
	if (ok) call.resolve(value);
	else call.reject(Object.assign(new Error(String((value as { message: string }).message)), value));
};

/** Calls `kind` in the test process with `args` (plain data); its answer. */
export type Caller = <T>(kind: string, ...args: readonly unknown[]) => Promise<T>;

/**
 * Calls from code no page owns (a `<name>.node.ts`'s function). One still under way as its case ends fails that case
 * (`pending`): nothing could tell it from the next one's.
 */
export const callNode: Caller = <T>(kind: string, ...args: readonly unknown[]) => {
	const id = ++next;
	const call = Promise.withResolvers<unknown>();
	waiting.set(id, call);
	__piCall(JSON.stringify({ id, kind, args }));
	return call.promise as Promise<T>;
};

/** How many calls wait for their answer. */
export function pending(): number {
	return waiting.size;
}

/** The calls of one case's page: refused once `end` ran, whoever kept its objects, with the case's name. */
export function callerOf(name: string): { readonly call: Caller; end(): void } {
	let ended = false;
	return {
		call: (kind, ...args) =>
			ended
				? Promise.reject(new Error(`${kind}: the case "${name}" has ended, and its page with it`))
				: callNode(kind, ...args),
		end: () => {
			ended = true;
		},
	};
}
