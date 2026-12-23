// Contracts for the tests of the page's own hooks (`test/held-hooks.test.tsx`, `test/remount.test.tsx`), whose rules are
// about any object: a journal with a paged list, a contract of many members, a row a case changes, an object per id with
// an info, and one whose holding counts beside one that lingers.

import {
	allow,
	bool,
	constant,
	EpochMs,
	editor,
	int,
	listOf,
	method,
	obj,
	opt,
	participant,
	Server,
	type Static,
	str,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { hookContractsPlugin } from "./plugin.ts";

/** An entry of a journal: its id, its text, when it was written (unique in its journal). */
export const Entry = obj({ entry: str(), text: str(), writtenAt: EpochMs });
export type Entry = Static<typeof Entry>;

const label = (key: string) => ({ namespace: hookContractsPlugin.name, key, params: [] });

/**
 * A thing with a paged list a reader follows (`list`, loaded by `more`) beside a plain state member (`order`): Read gives
 * both, Write includes Read and adds an entry. One made with `failsOnce` can't read its entries
 * the first time.
 */
export const Journal = hookContractsPlugin.thing("journal", {
	version: 1,
	make: { atLeast: editor },
	input: obj({ failsOnce: opt(bool()) }),
	state: { order: str(), list: listOf(Entry) },
	methods: { more: method(), add: method(obj({ text: str() })) },
	ticks: {
		read: { label: label("read"), gives: ["order", "list", "more"], atLeast: viewer },
		write: { label: label("write"), gives: ["read", "add"], atLeast: participant },
	},
});

/** Seven members of one contract: a reader's read set any subset of them. */
export const MEMBERS = Array.from({ length: 7 }, (_, at) => `n${at}`);

/** A contract of `MEMBERS`, each a constant. */
export const Many = hookContractsPlugin.remote("many", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: Object.fromEntries(MEMBERS.map((name) => [name, int()])),
});

/** A contract of one member, a row whose `n` a case sets. */
export const Moving = hookContractsPlugin.remote("moving", {
	version: 1,
	params: { row: str() },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { row: obj({ n: int() }) },
	methods: { set: method(obj({ n: int() })) },
});

/** An object per `id`, named by it. */
export const Numbered = hookContractsPlugin.remote("numbered", {
	version: 1,
	params: { id: str() },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { info: obj({ name: str() }) },
});

/** A contract whose holding counts (a session's presence's kind): its page references never linger. */
export const Counted = hookContractsPlugin.remote(
	"counted",
	{ version: 1, params: {}, hostAddress: () => Server(), admission: obj({}), state: { n: int() } },
	{ linger: false },
);

/** The same contract lingering as any. */
export const Kept = hookContractsPlugin.remote("kept", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { n: int() },
});

/** Everyone is let in: a test's contracts. */
export const ADMIT = { admit: () => constant(allow({})) };
