// The page's calls into the test process (`stage.ts` answers them): over a DevTools binding, one JSON message a call.

import { waited } from "./page-tests.ts";

declare global {
	var __piCall: (message: string) => void;
	var __piAnswer: (id: number, ok: boolean, value: unknown) => void;
}

const waiting = new Map<number, PromiseWithResolvers<unknown>>();
let next = 0;

globalThis.__piAnswer = (id, ok, value) => {
	const call = waiting.get(id);
	if (call === undefined) return;
	waiting.delete(id);
	if (ok) call.resolve(value);
	else call.reject(Object.assign(new Error(String((value as { message: string }).message)), value));
};

/** Calls `kind` in the test process with `args` (plain data); its answer. */
export function callNode<T>(kind: string, ...args: readonly unknown[]): Promise<T> {
	return waited(`the test process's ${kind}`, () => {
		const id = ++next;
		const call = Promise.withResolvers<unknown>();
		waiting.set(id, call);
		__piCall(JSON.stringify({ id, kind, args }));
		return call.promise as Promise<T>;
	});
}
