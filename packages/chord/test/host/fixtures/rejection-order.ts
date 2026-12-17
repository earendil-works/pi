// Run by attempt.test.ts in a process of its own (it listens for unhandled rejections): an activation whose own steps
// throw (a fault in Chord, stood in for here: a failed derive's start that throws a TypeError, as the conversion of a
// thrown value without a string form once did) rejects, unhandled; another rejection made a few turns after the hold
// must come first, as before the hot-path pass, where the activation's own steps were an async function whose
// rejection took the turns it takes. Prints the orders.
import { BACKGROUND_CONTEXT as context } from "../../../src/context/index.ts";
import { int, local } from "../../../src/contracts/index.ts";
import { createHost, defineFacet } from "../../../src/host/index.ts";
import { Derive } from "../../../src/state/internal.ts";

// The fault: own steps read a failed derive's start, which throws here (this process only).
const start = Derive.prototype.start;
Derive.prototype.start = function (this: Derive) {
	const begun = start.call(this);
	if (begun.kind === "failed") throw new TypeError("Cannot convert object to primitive value");
	return begun;
};

const Throwing = local("app.throwing", { version: 1, params: { id: int() }, members: { n: int() } });
const host = createHost({ onError: () => {} });
const facet = defineFacet((h) =>
	h.serve(Throwing, (_, self) => ({
		n: self.derive([], () => {
			throw new Error("compute failed");
		}),
	})),
);
await host.load([{ name: "@test/app", facet }], context);
let log: string[] = [];
process.on("unhandledRejection", (reason) => void log.push(reason === "other" ? "other" : String(reason)));
const traces: string[] = [];
for (const turns of [3, 4]) {
	log = [];
	host.hold(Throwing, { id: turns }, context);
	let left = turns;
	const other = (): void => {
		if (left-- <= 0) {
			void Promise.reject("other");
			return;
		}
		queueMicrotask(other);
	};
	other();
	await new Promise((resolve) => setImmediate(resolve));
	traces.push(log.join(" ; "));
}
await host.close(context);
console.log(JSON.stringify(traces));
