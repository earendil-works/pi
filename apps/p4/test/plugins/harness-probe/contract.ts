// The harness probe's kind (`test/plugins/harness-probe/`, a plugin as a third party writes one: it imports only
// `/v1*`): a counter, whose Read tick gives its value and who counted last, and whose Count tick adds to it. People
// and the agents get Count by default. Data only: every facet imports it.

import { Caller, type IdOf, int, method, nul, obj, str, union } from "@earendil-works/p4/v1";
import { harnessProbePlugin } from "./plugin.ts";

/** The probe's texts. */
export const messages = harnessProbePlugin.messages({ en: { tickRead: "Read", tickCount: "Count" } });

/** A counter: its value and its last counter, and a method to count up. */
export const CounterKind = harnessProbePlugin.thing("counter", {
	version: 1,
	makers: "anyone",
	state: { value: int(), lastBy: union([Caller, nul()]) },
	methods: {
		/** Adds `by` to the value; answers the new value. */
		add: method(obj({ by: int({ min: 1, max: 1_000 }) }), int()),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["value", "lastBy"] },
		count: { label: messages.message("tickCount"), gives: ["read", "add"] },
	},
	defaultTicks: { everyone: ["count"], agents: ["count"], guests: ["read"] },
	input: obj({}),
});

/** A counter's id. */
export type CounterId = IdOf<typeof CounterKind>;
export const CounterId = str<CounterId>();
