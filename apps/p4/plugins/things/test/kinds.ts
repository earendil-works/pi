// The things plugin's tests' kinds: a board with the prototype's four ticks (read, write, draw, moderate: for everyone,
// so any grant the random tests write is accepted), a tick only for agents (`bash`) and one only for people (`look`),
// served with `thingServer` (the members as the ticks give them; hooks that record what they were called with); and
// the workspace tests' kinds: a leaf workspace kind (a session's shape), one with an app view, a kind only people make
// (a login), and one that stacks `nearest` (session defaults).

import {
	bool,
	constant,
	defineFacet,
	memberNames,
	method,
	obj,
	opt,
	type P4Principal,
	type PluginFacet,
	str,
	untilAborted,
} from "@earendil-works/p4/v1";
import { defineThing, type ThingKind } from "../kind.ts";
import { catalogOf, MAKE_ANY } from "../makes.ts";
import { thingServer, workspaceServer } from "../thing-server.ts";
import { defineWorkspace } from "../workspace.ts";

/** What the test kinds' hooks were called with, in order. */
export const HOOKS: string[] = [];

/** The callers the board's object was built for, in order (a rebuild adds one). */
export const BUILDS: string[] = [];

/** Whether the board's `making` throws. */
export const FAIL = { making: false };

/** What the board's `doWrite` waits for before it answers (`undefined`: nothing): a call kept running. */
export const GATE: { wait: Promise<void> | undefined } = { wait: undefined };

const label = (key: string) => ({ namespace: "test", key, params: [] });

/**
 * The board: one method per tick (`doRead` for Read, ...: a name is a member or a tick, decision 173), a state member
 * Moderate gives, and a plain one.
 */
export const Board = defineThing("test.board", {
	version: 1,
	views: ["test.board", "test.board.full"],
	makers: "anyone",
	state: { title: str(), notes: obj({ text: str() }) },
	methods: {
		doRead: method(undefined, str()),
		doWrite: method(),
		doDraw: method(),
		doModerate: method(),
		doBash: method(),
		doLook: method(),
	},
	ticks: {
		read: { label: label("read"), gives: ["doRead"] },
		// An editing tick gives the reading one (things-decisions 190): every answer carries it.
		write: { label: label("write"), gives: ["doWrite", "read"] },
		draw: { label: label("draw"), gives: ["doDraw"] },
		moderate: { label: label("moderate"), gives: ["doModerate", "notes"] },
		bash: { label: label("bash"), for: "agents", gives: ["doBash"] },
		look: { label: label("look"), for: "people", gives: ["doLook"] },
	},
	defaultTicks: { everyone: ["read"], agents: ["read"], guests: ["read"] },
});

/** The board's plugin name: the source of its default ticks. */
export const BOARD_PLUGIN = "p4-test-board";

/** The board's plugin: `Board` served, its members answering their names. */
export const boardFacet = defineFacet((host) => {
	thingServer(host, Board, {
		implement: ({ thing, caller }) => {
			BUILDS.push(caller.kind === "person" ? caller.person : caller.kind === "agent" ? caller.session : "server");
			return {
				title: constant(thing),
				notes: () => constant({ text: "" }),
				doRead: async () => `${caller.kind}`,
				doWrite: async () => {
					await GATE.wait;
					return null;
				},
				doDraw: async () => null,
				doModerate: async () => null,
				doBash: async () => null,
				doLook: async () => null,
			};
		},
		making: async ({ thing }) => {
			HOOKS.push(`making ${thing}`);
			if (FAIL.making) throw new Error("the board could not be made");
		},
		deleted: async (thing) => void HOOKS.push(`deleted ${thing}`),
	});
});

/**
 * A facet serving `kind`, a later version of the board (its state members `title` and `notes` kept), every method
 * answering nothing: what the version tests reload the board's plugin with.
 */
export function boardFacetOf(kind: ThingKind) {
	const methods = Object.fromEntries(memberNames(kind.contract).methods.map((name) => [name, async () => null]));
	return defineFacet((host) =>
		thingServer(host, kind, {
			// A generic kind's members cannot be typed here; the contract checks them at activation.
			implement: () => ({ ...methods, title: constant(""), notes: () => constant({ text: "" }) }) as never,
		}),
	);
}

/** The board's plugin as a host loads it. */
export const BOARD_FACET: PluginFacet<P4Principal> = { name: BOARD_PLUGIN, facet: boardFacet };

/** The board's plugin as a host loads it (the name the tests import). */
export const BOARD = BOARD_FACET;

/** What the leaf workspace kind's hooks were called with. */
export const LEAF = { made: [] as string[], gone: [] as string[], goneFails: 0 };

/** A leaf workspace kind, a session's shape: it holds things and people, never workspaces. */
export const TestLeaf = defineWorkspace("test.leaf", {
	leaf: true,
	makers: "anyone",
	input: obj({}),
});

/**
 * A workspace kind with an app view (an app's own workspace, the coding app's shape): made only in a plain workspace
 * (`madeIn`), by anyone; the workspaces below inherit its app.
 */
export const TestArea = defineWorkspace("test.area", {
	leaf: false,
	makers: "anyone",
	madeIn: ["things.plain"],
	input: obj({}),
	app: "test.app",
});

/** What the session-shaped workspace kind's and the seeded kind's hooks were called with, and what they are told to do. */
export const MADE = {
	making: [] as string[],
	made: [] as string[],
	deleted: [] as string[],
	/** How many `made` calls fail before one succeeds, and how many there were. */
	madeFails: 0,
	calls: 0,
	/** What `making` waits for before it answers (`undefined`: nothing). */
	gate: undefined as Promise<void> | undefined,
	/** What the seeded kind's `made` waits for, once counted, before it goes on (`undefined`: nothing; a stop ends it). */
	madeGate: undefined as Promise<void> | undefined,
};

/**
 * A session's shape (target §9): a leaf whose named agent party is put in at the make (`agent`), its input resolved
 * by `making` (`resolved`: what `made` gets), whose agents may make anything there by default.
 */
export const TestSession = defineWorkspace("test.session", {
	leaf: true,
	agent: true,
	makers: "anyone",
	input: obj({ shared: opt(bool()) }),
	resolved: obj({ shared: bool() }),
	defaultTicks: { agents: [MAKE_ANY] },
});

/** A kind whose `making` may wait and whose `made` may fail (a seed's shape): Use, for everyone and the agents. */
export const Seeded = defineThing("test.seeded", {
	version: 1,
	makers: "anyone",
	ticks: { use: { label: label("use") } },
	defaultTicks: { everyone: ["use"], agents: ["use"] },
	input: obj({ text: opt(str()) }),
});

/** A kind only people make (a login): Use, for agents. */
export const Login = defineThing("test.login", {
	version: 1,
	makers: "people",
	ticks: { use: { label: label("use"), for: "agents" } },
	defaultTicks: { agents: ["use"] },
});

/** A kind that stacks `nearest` (session defaults, decision 75): Use. */
export const Defaults = defineThing("test.defaults", {
	version: 1,
	makers: "anyone",
	stacking: "nearest",
	ticks: { use: { label: label("use") } },
	defaultTicks: { everyone: ["use"], agents: ["use"] },
});

/** A kind with no people tick (coding tools): nobody is let in on it as a person, the owner included. */
export const Tools = defineThing("test.tools", {
	version: 1,
	ticks: { run: { label: label("run"), for: "agents" } },
	defaultTicks: { agents: ["run"] },
});

/** A kind whose tick gives another tick (Chord's ticks giving ticks): Moderate gives Publish. No default ticks. */
export const Chained = defineThing("test.chained", {
	version: 1,
	makers: "anyone",
	methods: { doPublish: method() },
	ticks: {
		publish: { label: label("publish"), gives: ["doPublish"] },
		moderate: { label: label("moderate"), gives: ["publish"] },
	},
});

/** The chained kind's plugin as a host loads it (`world`'s `more`). */
export const CHAINED_FACET: PluginFacet<P4Principal> = {
	name: "p4-test-chained",
	facet: defineFacet((host) => thingServer(host, Chained, { implement: () => ({ doPublish: async () => null }) })),
};

/** The plugin of the workspace tests' kinds. */
export const SPACES_PLUGIN = "p4-test-spaces";

/**
 * The workspace tests' kinds served: the leaf workspace kind with hooks that record, the area, the session-shaped one
 * (unless `session` is false: as after its removal), the seeded kind, the login, the defaults, the tools.
 */
export function spacesFacetOf({ session }: { readonly session: boolean }) {
	return defineFacet((host) => {
		workspaceServer(host, TestLeaf, {
			making: async ({ thing }) => void LEAF.made.push(thing),
			workspaceGone: async (workspace) => {
				if (LEAF.goneFails > 0) {
					LEAF.goneFails--;
					throw new Error("the leaf's cleanup failed");
				}
				LEAF.gone.push(workspace);
			},
		});
		workspaceServer(host, TestArea, {});
		if (session)
			workspaceServer(host, TestSession, {
				making: async ({ workspace, input }) => {
					MADE.making.push(workspace);
					await MADE.gate;
					return { input: { shared: input.shared ?? true }, showsThings: false, view: "test.view" };
				},
				made: async ({ workspace, input }) => {
					MADE.calls++;
					if (MADE.madeFails > 0) {
						MADE.madeFails--;
						throw new Error("the session's seeds could not be made");
					}
					MADE.made.push(`${workspace} ${input.shared}`);
				},
				deleted: async (workspace) => void MADE.deleted.push(workspace),
			});
		thingServer(host, Seeded, {
			implement: () => ({}),
			making: async ({ thing }) => {
				MADE.making.push(thing);
				await MADE.gate;
			},
			made: async ({ thing, input }, ctx) => {
				MADE.calls++;
				// Waited for until it opens, or until the store stops (its context aborts).
				await Promise.race([MADE.madeGate, untilAborted(ctx)]);
				ctx.abortSignal?.throwIfAborted();
				if (MADE.madeFails > 0) {
					MADE.madeFails--;
					throw new Error("the seed could not be made");
				}
				MADE.made.push(`${thing} ${input.text ?? ""}`);
			},
			deleted: async (thing) => void MADE.deleted.push(thing),
		});
		thingServer(host, Login, { implement: () => ({}) });
		thingServer(host, Defaults, { implement: () => ({}) });
		thingServer(host, Tools, { implement: () => ({}) });
	});
}

/** The workspace tests' kinds served (see `spacesFacetOf`). */
export const spacesFacet = spacesFacetOf({ session: true });

/** The workspace tests' kinds' plugin as a host loads it. */
export const SPACES: PluginFacet<P4Principal> = { name: SPACES_PLUGIN, facet: spacesFacet };

/** No kinds and no workspace kinds: the make catalog of an index tested without kinds' data (`makes` empty). */
export const NO_CATALOG = () => catalogOf(new Map(), new Map(), new Map());
