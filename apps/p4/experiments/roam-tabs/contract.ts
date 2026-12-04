// The roam-tabs plugin's contract (an experiment after the p4 mockup: sessions as tabs, `@` pills, `configure_session`):
// what a session is beside its workspace (a chat or a piece of work, whether its agent set it up yet, whom a piece of
// work reports to), the object that reads and changes it (`TabsSetup`), and the kind whose one thing in Pi gives the
// agents `configure_session` (`SetupKind`). Data only: every facet imports it.

import {
	arr,
	bool,
	defineThing,
	method,
	nul,
	obj,
	oneOf,
	opt,
	remote,
	Server,
	type Static,
	str,
	union,
} from "@earendil-works/p4/v1";
import { messages } from "./messages.ts";

/** What a session is to the person: a conversation, or a piece of work that reports back. */
export const SessionUse = oneOf("chat", "work");

/** What a session is to the person (see `SessionUse`). */
export type SessionUse = Static<typeof SessionUse>;

/**
 * A session's setup as this plugin keeps it: whether its agent (or a person) configured it yet, whether it is a chat or
 * a piece of work, and the session a piece of work reports to (`null`: none); `agent`, the session's agent thing (`""`
 * until known), so its own agent reaches it to change its model and folder.
 */
export const SessionSetup = obj({
	configured: bool(),
	use: SessionUse,
	reportTo: union([str(), nul()]),
	agent: str(),
});

/** A session's setup (see `SessionSetup`). */
export type SessionSetup = Static<typeof SessionSetup>;

/** One `configure` call: each field given is set, the others stay; `title` renames the session. */
export const SetupChange = obj({
	title: opt(str({ min: 1, max: 200 })),
	use: opt(SessionUse),
	reportTo: opt(union([str({ min: 1, max: 200 }), nul()])),
});

/** One `configure` call (see `SetupChange`). */
export type SetupChange = Static<typeof SetupChange>;

/** One field a configure changed: its name and its value before and after, in words. */
export const SetupDiff = obj({ field: str(), from: str(), to: str() });

/** One field a configure changed (see `SetupDiff`). */
export type SetupDiff = Static<typeof SetupDiff>;

/** What a configure changed, field by field (none: nothing changed). */
export const SetupAnswer = obj({ changes: arr(SetupDiff) });

/** What a configure changed (see `SetupAnswer`). */
export type SetupAnswer = Static<typeof SetupAnswer>;

/**
 * A session's setup on the server: read by everyone let in on the session's agent thing; changed by its own agent (its
 * worker), by whoever has Configure on the agent thing, and by the server. A title is written as server code (the
 * session's parent's Rename is no tick the agent has): the experiment's rule.
 */
export const TabsSetup = remote("roam-tabs.session-setup", {
	version: 1,
	params: { session: str() },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { setup: SessionSetup },
	methods: { configure: method(SetupChange, SetupAnswer) },
	ticks: { read: { gives: ["setup"] }, edit: { gives: ["setup", "configure"] } },
});

/**
 * The session setup kind: no members; its one thing in Pi gives the agents `configure_session` and the setup hint while
 * their session is unconfigured (a flag tick, as the coding tools'). A workspace hides it, or withholds the tick.
 */
export const SetupKind = defineThing("roam-tabs.setup", {
	version: 1,
	makers: "plugin",
	stacking: "nearest",
	ticks: { configure: { label: messages.message("tickConfigure"), for: "agents" } },
	defaultTicks: { agents: ["configure"] },
	one: { name: "Session setup", input: {} },
});
