// The things plugin's tests' kinds: a board with the prototype's four ticks (read, write, draw, moderate: for everyone,
// so any grant the random tests write is accepted), a tick only for agents (`bash`) and one only for people (`look`),
// served with `thingServer` (the members as the ticks give them; hooks that record what they were called with); and
// the workspace tests' kinds: a leaf workspace kind (a session's shape), one made only in a plain workspace, a kind
// only people make (a login), and one that stacks `nearest` (session defaults).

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
	plugin,
	str,
	untilAborted,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import type { WorkspaceMade, WorkspaceThing } from "../hooks.ts";
import type { ThingKind } from "../kind.ts";
import { catalogOf, MAKE_ANY } from "../makes.ts";
import type { Requirement } from "../requires.ts";
import { thingServer, workspaceServer } from "../thing-server.ts";

const testNames = plugin("test");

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
export const Board = testNames.thing("board", {
	version: 1,
	views: [ids.view("test.board"), ids.view("test.board.full")],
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

/** The board's declared plugin name (its kind `test.board`'s): the source of its default ticks and of what it makes. */
export const BOARD_PLUGIN = ids.plugin("test");

/** The board's plugin as the test host knows it (Chord's name of a plugin): what a reload names. */
export const BOARD_PATH = ids.pluginPath("p4-test-board");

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
export const BOARD_FACET: PluginFacet<P4Principal> = { name: BOARD_PATH, facet: boardFacet };

/** The board's plugin as a host loads it (the name the tests import). */
export const BOARD = BOARD_FACET;

/** What the leaf workspace kind's hooks were called with. */
export const LEAF = { made: [] as string[], gone: [] as string[], goneFails: 0 };

/** A leaf workspace kind, a session's shape: it holds things and people, never workspaces. */
export const TestLeaf = testNames.workspace("leaf", {
	leaf: true,
	makers: "anyone",
	input: obj({}),
});

/** A workspace kind made only in a plain workspace (`madeIn`), by anyone. */
export const TestArea = testNames.workspace("area", {
	leaf: false,
	makers: "anyone",
	madeIn: [ids.kind("p4.things.plain")],
	input: obj({}),
});

/**
 * What the session-shaped workspace kind's and the seeded kind's hooks were called with, and what they are told to do.
 */
export const MADE = {
	making: [] as string[],
	made: [] as string[],
	deleted: [] as string[],
	/** How many `made` calls fail before one succeeds, and how many there were. */
	madeFails: 0,
	calls: 0,
	/** What `making` waits for before it answers (`undefined`: nothing). */
	gate: undefined as Promise<void> | undefined,
	/**
	 * What the seeded kind's `made` waits for, once counted, before it goes on (`undefined`: nothing; a stop ends it).
	 */
	madeGate: undefined as Promise<void> | undefined,
};

/**
 * A session's shape (target §9): a leaf whose named agent party is put in at the make (`agent`), whose agents may make
 * anything there by default; its `making` answers its switches and view (no fixed things: `FIXED_FACET`'s kinds).
 */
export const TestSession = testNames.workspace("session", {
	leaf: true,
	agent: true,
	makers: "anyone",
	input: obj({ shared: opt(bool()) }),
	defaultTicks: { agents: [MAKE_ANY] },
});

/** A kind whose `making` may wait and whose `made` may fail (a seed's shape): Use, for everyone and the agents. */
export const Seeded = testNames.thing("seeded", {
	version: 1,
	makers: "anyone",
	ticks: { use: { label: label("use") } },
	defaultTicks: { everyone: ["use"], agents: ["use"] },
	input: obj({ text: opt(str()) }),
});

/** A kind only people make (a login): Use, for agents. */
export const Login = testNames.thing("login", {
	version: 1,
	makers: "people",
	ticks: { use: { label: label("use"), for: "agents" } },
	defaultTicks: { agents: ["use"] },
});

/** A kind that stacks `nearest` (session defaults, decision 75): Use. */
export const Defaults = testNames.thing("defaults", {
	version: 1,
	makers: "anyone",
	override: true,
	ticks: { use: { label: label("use") } },
	defaultTicks: { everyone: ["use"], agents: ["use"] },
});

/** A kind with no people tick (coding tools): nobody is let in on it as a person, the owner included. */
export const Tools = testNames.thing("tools", {
	version: 1,
	ticks: { run: { label: label("run"), for: "agents" } },
	defaultTicks: { agents: ["run"] },
});

/** A kind whose tick gives another tick (Chord's ticks giving ticks): Moderate gives Publish. No default ticks. */
export const Chained = testNames.thing("chained", {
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
				making: async ({ workspace }) => {
					MADE.making.push(workspace);
					await MADE.gate;
					return { showsThings: false, view: ids.view("test.view") };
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

/**
 * What the fixed things' fixtures record and how a test steers them (`FIXED_FACET`): each hook's calls (`making` and
 * `deleted` by id, `made` as `<thing> <workspace>`), what the room's `making` and the fixture's wait for, the room's
 * requirements, the things it answers in place of its own (`undefined`: its agent-shaped fixed fixture), and the
 * studio's `made`: what each call got, how many of them throw first, and what each waits for.
 */
export const FIXED = {
	making: [] as string[],
	made: [] as string[],
	deleted: [] as string[],
	gate: undefined as Promise<void> | undefined,
	fixtureGate: undefined as Promise<void> | undefined,
	requires: [] as Requirement[],
	things: undefined as readonly WorkspaceThing[] | undefined,
	studioMade: [] as WorkspaceMade[],
	studioMadeFails: 0,
	studioMadeGate: undefined as Promise<void> | undefined,
};

/** Resets `FIXED` between cases. */
export function resetFixed(): void {
	FIXED.making.length = 0;
	FIXED.made.length = 0;
	FIXED.deleted.length = 0;
	FIXED.gate = undefined;
	FIXED.fixtureGate = undefined;
	FIXED.requires = [];
	FIXED.things = undefined;
	FIXED.studioMade.length = 0;
	FIXED.studioMadeFails = 0;
	FIXED.studioMadeGate = undefined;
}

/** A fixed thing's kind, only a plugin makes it (an agent thing's shape): Use, for everyone and the agents. */
export const Fixture = testNames.thing("fixture", {
	version: 1,
	makers: "plugin",
	ticks: { use: { label: label("use") } },
	defaultTicks: { everyone: ["use"], agents: ["use"] },
	input: obj({ text: opt(str()) }),
});

/** A second fixed thing's kind, without hooks: Use, for everyone. */
export const Badge = testNames.thing("badge", {
	version: 1,
	makers: "plugin",
	ticks: { use: { label: label("use") } },
	defaultTicks: { everyone: ["use"] },
});

/**
 * A session's shape with its agent-shaped fixed thing (target §8, §9): a leaf with its named agent party; `shared:
 * false` makes it privately (people from above hidden, Everyone's defaults left out, its fixture's too).
 */
export const TestRoom = testNames.workspace("room", {
	leaf: true,
	agent: true,
	makers: "anyone",
	input: obj({ shared: opt(bool()) }),
	defaultTicks: { everyone: ["link"], agents: [MAKE_ANY] },
});

/** A workspace that holds workspaces, made with a fixed board-shaped fixture (a team's or Coding's shape). */
export const TestCrew = testNames.workspace("crew", {
	leaf: false,
	makers: "people",
	input: obj({}),
});

/**
 * A workspace made with a starter thing (an ordinary badge, not fixed) and with a `made` after its commit (a project's
 * shape: what it starts with, then work that must come after).
 */
export const TestStudio = testNames.workspace("studio", {
	leaf: false,
	makers: "people",
	input: obj({}),
});

/** The fixed things' fixtures' plugin. */
export const FIXED_PLUGIN = "p4-test-fixed";

/** The fixed things' fixtures served: the room, the crew, the studio, the fixture with hooks that record, the badge. */
export const fixedFacet = defineFacet((host) => {
	workspaceServer(host, TestRoom, {
		making: async ({ workspace, input }) => {
			FIXED.making.push(workspace);
			await FIXED.gate;
			const shared = input.shared ?? true;
			return {
				...(shared ? {} : { showsPeople: false, without: { everyone: "all" as const } }),
				requires: FIXED.requires,
				things: FIXED.things ?? [
					{
						kind: Fixture,
						name: "Agent",
						input: { text: "a" },
						fixed: true,
						...(shared ? {} : { without: { everyone: "all" } }),
					},
				],
			};
		},
		deleted: async (workspace) => void FIXED.deleted.push(workspace),
	});
	workspaceServer(host, TestCrew, {
		making: async () => ({ things: [{ kind: Fixture, name: "Board", input: {}, fixed: true }] }),
	});
	workspaceServer(host, TestStudio, {
		making: async () => ({ things: [{ kind: Badge, name: "Starter", input: {}, fixed: false }] }),
		made: async (made, ctx) => {
			// Waited for until it opens, or until its run is aborted (the store stops, the workspace is removed).
			await Promise.race([FIXED.studioMadeGate, untilAborted(ctx)]);
			ctx.abortSignal?.throwIfAborted();
			if (FIXED.studioMadeFails > 0) {
				FIXED.studioMadeFails--;
				throw new Error("the studio's work after its make failed");
			}
			FIXED.studioMade.push(made);
		},
	});
	thingServer(host, Fixture, {
		implement: () => ({}),
		making: async ({ thing }) => {
			FIXED.making.push(thing);
			await FIXED.fixtureGate;
		},
		made: async ({ thing, workspace }) => void FIXED.made.push(`${thing} ${workspace}`),
		deleted: async (thing) => void FIXED.deleted.push(thing),
	});
	thingServer(host, Badge, { implement: () => ({}) });
});

/** The fixed things' fixtures' plugin as a host loads it. */
export const FIXED_FACET: PluginFacet<P4Principal> = { name: FIXED_PLUGIN, facet: fixedFacet };
