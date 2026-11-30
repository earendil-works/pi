// The things plugin's tests' kinds: a board with the prototype's four ticks (read, write, draw, moderate: for everyone,
// so any grant the random tests write is accepted), a tick only for agents (`bash`) and one only for people (`look`),
// served with `thingServer` (the members as the ticks give them; hooks that record what they were called with); and
// the workspace tests' kinds: a leaf workspace family member (a session's shape), a kind only people make (a login),
// and one that stacks `nearest` (session defaults).

import {
	constant,
	defineFacet,
	memberNames,
	method,
	obj,
	type P4Principal,
	type PluginFacet,
	str,
} from "@earendil-works/p4/v1";
import { familyMembers } from "../family.ts";
import { defineThing, type ThingKind } from "../kind.ts";
import { thingServer } from "../thing-server.ts";
import { WorkspaceKind } from "../workspace.ts";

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
 * The board: one method per tick (`doRead` for Read, ...: a name is a member or a tick, D153 Q5), a state member
 * Moderate gives, and a plain one.
 */
export const Board = defineThing("test.board", {
	version: 1,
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
		write: { label: label("write"), gives: ["doWrite"] },
		draw: { label: label("draw"), gives: ["doDraw"] },
		moderate: { label: label("moderate"), gives: ["doModerate", "notes"] },
		bash: { label: label("bash"), for: "agents", gives: ["doBash"] },
		look: { label: label("look"), for: "people", gives: ["doLook"] },
	},
	defaultGrants: { everyone: ["read"], agents: ["read"] },
});

/** The board's plugin name: the source of its default grants. */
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

/** What the leaf family member's hooks were called with. */
export const LEAF = { made: [] as string[], gone: [] as string[], goneFails: 0 };

/** A leaf workspace family member, a session's shape: it holds things and people, never workspaces. */
export const TestLeaf = WorkspaceKind.familyMember("test.leaf", {
	version: 1,
	leaf: true,
	makers: "anyone",
	input: obj({}),
});

/** A kind only people make (a login): Use, for agents. */
export const Login = defineThing("test.login", {
	version: 1,
	makers: "people",
	ticks: { use: { label: label("use"), for: "agents" } },
	defaultGrants: { agents: ["use"] },
});

/** A kind that stacks `nearest` (session defaults, decision 75): Use. */
export const Defaults = defineThing("test.defaults", {
	version: 1,
	makers: "anyone",
	stacking: "nearest",
	ticks: { use: { label: label("use") } },
	defaultGrants: { everyone: ["use"], agents: ["use"] },
});

/** A kind with no people tick (coding tools): nobody is let in on it as a person, the owner included. */
export const Tools = defineThing("test.tools", {
	version: 1,
	ticks: { run: { label: label("run"), for: "agents" } },
	defaultGrants: { agents: ["run"] },
});

/** The plugin of the workspace tests' kinds. */
export const SPACES_PLUGIN = "p4-test-spaces";

/** The workspace tests' kinds served: the leaf family member with hooks that record, the login, the defaults, the tools. */
export const spacesFacet = defineFacet((host, self) => {
	familyMembers(self, WorkspaceKind.familyMembers.server, [
		TestLeaf.server({
			making: async ({ thing }) => void LEAF.made.push(thing),
			workspaceGone: async (workspace) => {
				if (LEAF.goneFails > 0) {
					LEAF.goneFails--;
					throw new Error("the leaf's cleanup failed");
				}
				LEAF.gone.push(workspace);
			},
		}),
	]);
	thingServer(host, Login, { implement: () => ({}) });
	thingServer(host, Defaults, { implement: () => ({}) });
	thingServer(host, Tools, { implement: () => ({}) });
});

/** The workspace tests' kinds' plugin as a host loads it. */
export const SPACES: PluginFacet<P4Principal> = { name: SPACES_PLUGIN, facet: spacesFacet };
