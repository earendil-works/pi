// The world the Share, invite, group and hide tools' tests share (`share-tools.test.ts`, `invite-tools.test.ts`,
// `group-tools.test.ts`, `hide-tools.test.ts`): one test server with the places test plugin and the agent kit (a kind
// offering a plugin role for agents), one session's worker on a faux model, and what a case sets up as the owner's
// server code: places, the session's agents' role there, people, other sessions. Each case makes its own places and
// people, so the cases of a file share the server safely. A script runs as the agents' next turn.

import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type Rung, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	owner as machineOwner,
	type PagePerson,
	Place,
	person,
	TEST_MODEL_PROVIDER,
	TEST_PLACES,
	type TestHarness,
	type TestServer,
	type TestThings,
	testHarness,
	testServer,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";

/** The agent kit test plugin: a kit's Run tick is for agents at Admin or its Operator role. */
export const AGENT_KIT = fileURLToPath(new URL("../../../test/plugins/agent-kit/", import.meta.url));

/** The kit's plugin role, by name. */
export const OPERATOR = "roam-test-agent-kit.operator";

/** A test's server and session, and the owner's helpers over them. */
export type ShareWorld = {
	readonly t: TestServer;
	readonly h: TestHarness;
	readonly pi: WorkspaceId;
	readonly store: TestThings;
	/** The owner as a source: who made and set what a case sets up. */
	by(): { readonly kind: "person"; readonly person: PagePerson["person"] };
	/** The session's agents as a party. */
	agents(): { readonly kind: "agent"; readonly session: ReturnType<typeof sessionOf> };
	/** A place named `name` right below `parent` (Pi when left out), made by the owner. */
	place(name: string, parent?: WorkspaceId): Promise<WorkspaceId>;
	/** A place right below Pi where the session's agents have role `role`. */
	placeWithAgents(name: string, role: Rung): Promise<WorkspaceId>;
	/** A new person with role `role` at `at` (none: no role). */
	someone(name: string, at?: WorkspaceId, role?: Rung): Promise<PagePerson>;
	/** Another session made by the owner right below `at`, its agents with role `role` there. */
	otherSession(at: WorkspaceId, role: Rung): Promise<WorkspaceId>;
	/** Runs `code` as a script of the agents' next turn: its result's JSON value. */
	script(code: string): Promise<Record<string, unknown>>;
	close(): Promise<void>;
};

/** Starts a test's world (see the file's head). */
export async function shareWorld(): Promise<ShareWorld> {
	const t = await testServer({ plugins: [TEST_PLACES, TEST_MODEL_PROVIDER, AGENT_KIT] }, context);
	const h = await testHarness(t, { plugins: [TEST_PLACES] }, context);
	const owner = await machineOwner(t, context);
	const pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const store = await thingsStore(t.host, context);
	const by = () => ({ kind: "person", person: owner.person }) as const;
	/** Place `name` right below `parent`, made by the owner. */
	const madePlace = (parent: WorkspaceId, name: string) =>
		t.host.root(
			async (ctx) =>
				(
					await makeWorkspace(
						await ctx.get(Things, {}),
						Place,
						{ workspace: parent, name, input: {}, by: by() },
						ctx,
					)
				).workspace,
			context,
		);
	/** A session named `name` right below `parent`, made by the owner. */
	const madeSession = (parent: WorkspaceId, name: string) =>
		t.host.root(async (ctx) => {
			const input = { model: null, location: null };
			const things = await ctx.get(Things, {});
			return (await makeWorkspace(things, SessionWorkspace, { workspace: parent, name, input, by: by() }, ctx))
				.workspace;
		}, context);
	const world: ShareWorld = {
		t,
		h,
		pi,
		store,
		by,
		agents: () => ({ kind: "agent", session: sessionOf(h.workspace) }),
		place: (name, parent = pi) => madePlace(parent, name),
		placeWithAgents: async (name, role) => {
			const at = await world.place(name);
			await store.setRole({ workspace: at, party: world.agents(), role, source: by(), by: by() }, context);
			return at;
		},
		someone: (name, at, role = "viewer") =>
			person(t, { name, ...(at === undefined ? {} : { in: [at], role }) }, context),
		otherSession: async (at, role) => {
			const session = await madeSession(at, "Other");
			const party = { kind: "agent", session: sessionOf(session) } as const;
			await store.setRole({ workspace: at, party, role, source: by(), by: by() }, context);
			return session;
		},
		script: async (code) => {
			h.respond([
				fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
				fauxAssistantMessage([fauxText("ok")]),
			]);
			assert.equal((await h.ask("go", context)).status, "done");
			const { isError, text } = h
				.results()
				.filter(({ tool }) => tool === "codemode")
				.at(-1)!;
			assert.equal(isError, false, text);
			return JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
		},
		close: async () => {
			try {
				await h.close(context);
			} finally {
				await t.close(context);
			}
		},
	};
	return world;
}
