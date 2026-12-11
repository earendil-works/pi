// The counter kind (`acme.counter.counter`): a number. Read sees it; Write adds one and includes Read. An Editor of a
// place may make one there. Data only: every facet imports it.
import { editor, type IdOf, int, method, participant, str, viewer } from "@earendil-works/p4/v1";
import { messages } from "./messages.ts";
import { counterPlugin } from "./plugin.ts";

/** A counter's one view (`acme.counter.counter`). */
export const CounterView = counterPlugin.view("counter");

/** A counter: its count and a method adding one. */
export const CounterKind = counterPlugin.thing("counter", {
	version: 1,
	make: { atLeast: editor },
	views: [CounterView],
	state: { count: int() },
	methods: {
		/** Adds one to the count. */
		increment: method(),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["count"], atLeast: viewer },
		write: { label: messages.message("tickWrite"), gives: ["read", "increment"], atLeast: participant },
	},
});

/** A counter's id. */
export type CounterId = IdOf<typeof CounterKind>;
export const CounterId = str<CounterId>();
