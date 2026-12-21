// The counter kind (`acme.hello.counter`): a number. Read sees it; Write adds one and includes Read. An Editor of a
// place may make one there. Data only: every facet imports it.
import { editor, int, method, participant, viewer } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { helloPlugin } from "./plugin.ts";

/** A counter's one view (`acme.hello.counter`). */
export const CounterView = helloPlugin.view("counter");

/** A counter: its count and a method adding one. */
export const CounterKind = helloPlugin.thing("counter", {
	version: 1,
	make: { atLeast: editor },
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
