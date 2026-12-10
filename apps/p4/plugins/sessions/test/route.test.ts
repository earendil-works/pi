// The route to a session's worker on the sessions plugin's real `SessionAccess` (target §9, "Reaching the worker";
// ERNDL-1250 tests 4 and 12), at the topology tier (`test/topology.ts` with the things and sessions plugins: the server
// and its workers as hosts in one process): a visitor present in the session without a tick on its agent thing can't
// wake its worker; a person given Send alone reaches it; a session's worker never reaches another session's worker;
// archiving the session cuts its readers off, and no route starts its worker again.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	isChordError,
	type P4Principal,
	PI_WORKSPACE,
	type Reference,
	type SessionId,
	sessionOf,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../../../src/things/contract.server.ts";
import { Probe } from "../../../test/plugins/probe/contract.ts";
import { type Topology, topology } from "../../../test/topology.ts";
import { within } from "../../../test/until.ts";
import { type AgentThingId, SessionWorkspace } from "../contract.ts";
import { AgentStore } from "../store.ts";

/** Who makes what a case sets up. */
const BY = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;

let t: Topology | undefined;

afterEach(async () => {
	await t?.close();
	t = undefined;
});

/** Runs `fn` with the things store, as the server. */
const asServer = <T>(fn: (store: Reference<typeof ThingsStore>) => Promise<T>) =>
	t!.server.root(async (ctx) => fn(await ctx.get(ThingsStore, {})), context);

/** A person named `name` present in `workspace`; their principal. */
async function person(name: string, workspace: WorkspaceId): Promise<Extract<P4Principal, { kind: "person" }>> {
	const id = await asServer(async (store) => {
		const made = await store.createPerson({ name, madeBy: BY }, context);
		await store.setRole(
			{ workspace, party: { kind: "person", person: made }, role: "editor", source: BY, by: BY },
			context,
		);
		return made;
	});
	return { kind: "person", person: id, name };
}

/**
 * A topology with a private session (unshared: rows from above stop there) in Pi: the session, its agent
 * thing, Pi.
 */
async function privateSession() {
	t = await topology(context, 60_000, "sessions");
	const pi = await asServer(
		async (store) => (await store.workspaces.children.page({ parent: PI_WORKSPACE }, 1, context)).items[0]!.workspace,
	);
	const session = sessionOf(
		await asServer((store) =>
			store.makeWorkspace(
				{ kind: SessionWorkspace.name, workspace: pi, name: "Robot", input: { shared: false }, by: BY },
				context,
			),
		),
	);
	const agent = await t.server.root(
		async (ctx) =>
			(await (await ctx.get(AgentStore, {})).agents.ofSession.page({ session }, 1, ctx)).items[0]!.agentThing,
		context,
	);
	return { pi, session, agent };
}

/** Sets `principal`'s row on the agent thing `agent` in `session` to `role`. */
const rowOn = (
	session: SessionId,
	agent: AgentThingId,
	principal: Extract<P4Principal, { kind: "person" }>,
	role: "none" | "participant",
) =>
	asServer((store) =>
		store.setRole(
			{
				workspace: session,
				thing: agent,
				party: { kind: "person", person: principal.person },
				role,
				source: BY,
				by: BY,
			},
			context,
		),
	);

/** Whether `promise` rejects with a ChordError of `code`. */
async function refused(promise: Promise<unknown>, code: string): Promise<void> {
	await assert.rejects(promise, (error: unknown) => isChordError(error) && error.code === code);
}

describe("the route on the sessions plugin's SessionAccess", () => {
	it("starts no worker for a visitor without a tick on the agent thing; a Participant row on it reaches it", async () => {
		const { session, agent } = await privateSession();
		// Present in the session, his own None row on its agent thing.
		const bob = await person("Bob", session);
		await rowOn(session, agent, bob, "none");
		await refused((await t!.client(bob)).get(Probe, { session }, context, { readyTimeout: 1000 }), "forbidden");
		assert.equal(t!.workers.has(session), false, "no worker started for a visitor");
		const ann = await person("Ann", session);
		await rowOn(session, agent, ann, "participant");
		const probe = await (await t!.client(ann)).get(Probe, { session }, context);
		assert.equal(probe.state.value.kind, "live");
		assert.equal(t!.workers.has(session), true);
	});

	it("never lets a session's worker reach another session's worker", async () => {
		const { pi, session } = await privateSession();
		const other = sessionOf(
			await asServer((store) =>
				store.makeWorkspace(
					{ kind: SessionWorkspace.name, workspace: pi, name: "Other", input: {}, by: BY },
					context,
				),
			),
		);
		const worker = await t!.client({ kind: "worker", session });
		await refused(worker.get(Probe, { session: other }, context, { readyTimeout: 1000 }), "forbidden");
		assert.equal(t!.workers.has(other), false);
	});

	it("cuts the session's readers off once it is archived, and starts no worker for them again", async () => {
		const { pi, session } = await privateSession();
		const ann = await person("Ann", session);
		const probe = await (await t!.client(ann)).get(Probe, { session }, context);
		assert.equal(probe.state.value.kind, "live");
		await asServer((store) => store.setArchived({ parent: pi, workspace: session, archived: true }, context));
		await until(probe.state, (state) => state.kind === "failed", within("Ann cut off", context));
		const started = t!.workers.get(session);
		await refused((await t!.client(ann)).get(Probe, { session }, context, { readyTimeout: 1000 }), "forbidden");
		assert.equal(t!.workers.get(session), started, "no worker started again");
	});
});
