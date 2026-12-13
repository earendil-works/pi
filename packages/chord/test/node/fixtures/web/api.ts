// The web API of the browser tests (`@test/app/v1/web`): the `Panels` and `Parts` registries web plugins contribute,
// `Late`, a registry only a test's plugin serves, the page's counter and beats, local objects of the page, and the
// server's desk, read or edited by admission.

import { defineRegistry, event, hostKind, int, local, method, remote, str } from "../../../../src/index.ts";

/** Panel titles, in plugin-name order. */
export const Panels = defineRegistry<string, readonly string[]>("test.panels", { version: 1 });

/** Parts of the page: components (a function making an element), in plugin-name order. */
export const Parts = defineRegistry<() => unknown, readonly (() => unknown)[]>("test.parts", { version: 1 });

/** Titles in plugin-name order, served by no core facet: a test's plugin serves it once the page runs. */
export const Late = defineRegistry<string, readonly string[]>("test.late", { version: 1 });

/** The page's counter. */
export const Counter = local("test.counter", {
	version: 1,
	params: {},
	members: { count: int(), increment: method() },
});

/** The page's beats: two event members (`useEvents`). */
export const Beats = local("test.beats", { version: 1, params: {}, members: { a: event(int()), b: event(int()) } });

/**
 * A desk on the server, read by everyone admitted and written by those granted `writer` (it gives `write`) by their
 * admitted mode (`useLive`). A server plugin of the test serves it.
 */
export const Desk = remote("test.desk", {
	version: 1,
	params: {},
	hostAddress: () => hostKind("server")(),
	state: { text: str() },
	methods: { write: method(str()) },
	ticks: { writer: { gives: ["write"] } },
});
