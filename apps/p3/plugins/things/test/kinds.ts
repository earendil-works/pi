// The things plugin's tests' kinds: a board with the prototype's four ticks (read, write, draw, moderate: for everyone,
// so any grant the random tests write is accepted), a tick only for agents (`bash`) and one only for people (`look`);
// and its plugin's facet, which serves it with `serveThing` (the object members as the ticks give them; hooks that
// record what they were called with).

import { constant, defineFacet, method, obj, type P3Principal, type PluginFacet, str } from "@earendil-works/p3/v1";
import type { CreateAnswer } from "../contract.server.ts";
import { MAKE_ANY, type Source } from "../contract.ts";
import { defineThing, defineWorkspace } from "../kind.ts";
import { serveThing } from "../serve.ts";

/** What the test kind's hooks were called with, in order. */
export const HOOKS: string[] = [];

/** The callers the test kind's object was built for, in order (a rebuild adds one). */
export const BUILDS: string[] = [];

/** Whether the test kind's `create` hook throws. */
export const FAIL = { create: false };

const label = (key: string) => ({ namespace: "test", key, params: [] });

/**
 * The test kind: one method per tick (`doRead` for Read, ...: a name is a member or a tick, Chord D149), a state member
 * Moderate gives, and a plain one.
 */
export const Board = defineThing("test.board", {
	version: 1,
	makers: "anyone",
	// `notes` is given by Moderate: a grantable state member (its type must stay nameable when exported).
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

/** The test kind's plugin name: the source of its default grants. */
export const BOARD_PLUGIN = "p3-test-board";

/** The test kind's plugin: `Board` served, its members answering their names. */
export const boardFacet = defineFacet((host) => {
	serveThing(host, Board, {
		implement: ({ thing }, { caller }) => {
			BUILDS.push(caller.kind === "person" ? caller.person : caller.kind === "agent" ? caller.session : "server");
			return {
				title: constant(thing),
				notes: () => constant({ text: "" }),
				doRead: async () => `${caller.kind}`,
				doWrite: async () => null,
				doDraw: async () => null,
				doModerate: async () => null,
				doBash: async () => null,
				doLook: async () => null,
			};
		},
		create: async ({ thing }) => {
			HOOKS.push(`create ${thing}`);
			if (FAIL.create) throw new Error("the board could not be made");
		},
		delete: async (thing) => void HOOKS.push(`delete ${thing}`),
	});
});

/** The test kind's plugin as a host loads it. */
export const BOARD: PluginFacet<P3Principal> = { name: BOARD_PLUGIN, facet: boardFacet };

/** What the test session kind's `create` hook answers (a private session: `CreateAnswer`), and was called with. */
export const SESSION = {
	answer: undefined as CreateAnswer | undefined,
	made: [] as string[],
	/** Each `create` call's `Made`, as the hook was told. */
	told: [] as { thing: string; workspace: string; by: Source }[],
	gone: [] as string[],
	/** How many more `workspaceGone` calls throw. */
	goneFails: 0,
};

/**
 * A leaf workspace kind like the session kind (ERNDL-704): Read and Send, the agents `MAKE_ANY` in it (R6), everyone
 * Read; made by anyone.
 */
export const TestSession = defineWorkspace("test.session", {
	version: 1,
	leaf: true,
	makers: "anyone",
	state: { title: str() },
	ticks: {
		read: { label: label("sessionRead") },
		send: { label: label("sessionSend"), for: "people" },
	},
	defaultGrants: { agents: [MAKE_ANY], everyone: ["read", "send"] },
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

/** The plugin of the workspace tests' kinds. */
export const SPACES_PLUGIN = "p3-test-spaces";

/** The workspace tests' kinds served: the session kind with hooks that record, the login, the defaults. */
export const spacesFacet = defineFacet((host) => {
	serveThing(host, TestSession, {
		implement: ({ thing }) => ({ title: constant(thing) }),
		create: async ({ thing, workspace, by }) => {
			SESSION.made.push(thing);
			SESSION.told.push({ thing, workspace, by });
			return SESSION.answer;
		},
		workspaceGone: async (workspace) => {
			if (SESSION.goneFails > 0) {
				SESSION.goneFails--;
				throw new Error("the session's cleanup failed");
			}
			SESSION.gone.push(workspace);
		},
	});
	serveThing(host, Login, { implement: () => ({}) });
	serveThing(host, Defaults, {
		implement: () => ({}),
		create: async ({ thing, workspace, by }) => {
			SESSION.told.push({ thing, workspace, by });
			return SESSION.answer;
		},
	});
});

/** The workspace tests' kinds' plugin as a host loads it. */
export const SPACES: PluginFacet<P3Principal> = { name: SPACES_PLUGIN, facet: spacesFacet };
