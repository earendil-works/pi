// Prompt cache warming on a real session's worker (`cache-warming.ts` under `worker.ts`), with a kind born on the model
// provider interface's current version whose model warms (the cached provider probe): its session lists it and a turn
// on it runs, a kind that stops at an older version is not offered, and archiving the session while a run is armed
// lets the worker exit cleanly (its close publishes nothing to its withdrawn busy count).

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type SessionId, sessionOf, until } from "@earendil-works/p4/v1";
import { SessionModels } from "@earendil-works/p4/v1/providers";
import { makeThing, Things } from "@earendil-works/p4/v1/server";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { owner, type TestServer, testServer, thingsStore, within } from "@earendil-works/p4/v1/testing";
import { CACHED_MODEL, CachedProvider, OldProvider } from "../../../test/plugins/cached-provider/contract.ts";
import { WorkerSleepProbe } from "../../../test/plugins/worker-sleep/contract.ts";
import { asAgents } from "../../../test/sessions-server.ts";
import { alive } from "../../../test/support.ts";
import { eventually } from "../../../test/until.ts";
import type { ProviderId } from "../contract.ts";

const PROBES = ["cached-provider", "worker-sleep"].map((name) =>
	fileURLToPath(new URL(`../../../test/plugins/${name}`, import.meta.url)),
);

/** A server with the probes, and a session in Pi with a thing of each probe kind. */
type Rig = { t: TestServer; session: SessionId; cached: ProviderId; old: ProviderId };

async function rig(): Promise<Rig> {
	const t = await testServer({ plugins: PROBES }, context);
	const by = await owner(t, context);
	const store = await thingsStore(t.host, context);
	const made = await store.makeWorkspace(
		{
			kind: SessionWorkspace.name,
			workspace: store.pi,
			name: "Warm",
			input: {},
			by: { kind: "person", person: by.person },
		},
		context,
	);
	const session = sessionOf(made);
	const input = (name: string) => ({
		workspace: session,
		name,
		input: {},
		by: { kind: "person" as const, person: by.person },
	});
	return t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		// Both kinds implement the model provider interface: their things are model providers.
		const cached = (await makeThing(things, CachedProvider, input("Cached"), ctx)).thing as ProviderId;
		const old = (await makeThing(things, OldProvider, input("Old"), ctx)).thing as ProviderId;
		return { t, session, cached, old };
	}, context);
}

describe("warming on a session's worker", () => {
	let r: Rig;
	before(async () => {
		r = await rig();
	});
	after(async () => {
		await r.t.close(context);
	});

	it("lists a kind born on the current interface version, not one that stops at an older one", async () => {
		const models = await r.t.host.get(SessionModels, { workspace: r.session, agents: "own" }, context);
		try {
			await until(models.complete, (complete) => complete, within("the session's models", context));
			assert.deepEqual(models.providers.value, [r.cached]);
		} finally {
			models.release();
		}
	});

	it("runs a turn on it, arms a refresh, and the worker exits cleanly when the session is archived", async () => {
		const model = { provider: r.cached, model: CACHED_MODEL.id, thinking: "off" } as const;
		await asAgents(r.t.host, r.session, (agent, ctx) => agent.setModel!({ model }, ctx), context);
		const probe = await r.t.host.get(WorkerSleepProbe, { session: r.session }, context);
		const pid = probe.pid.value;
		await probe.submit({}, context);
		const state = await eventually(
			async () => JSON.parse(await probe.inspect({}, context)),
			(now) =>
				now.live?.run === undefined && now.entries.some(({ kind }: { kind: string }) => kind === "pi.assistant"),
		);
		assert.equal(state.live?.runFailure, undefined);
		assert.equal(state.busy, 1, "the answer armed a refresh, which keeps the worker alive");
		probe.release();
		const store = await thingsStore(r.t.host, context);
		await store.setArchived({ parent: store.pi, workspace: r.session, archived: true }, context);
		await eventually(
			async () => alive(pid),
			(running) => !running,
		);
		const ended = await eventually(
			async () => (await r.t.workers(context))[r.session],
			(worker) => worker?.status !== "running" && worker?.status !== "stopping",
		);
		assert.equal(ended, undefined, `the worker's exit: ${JSON.stringify(ended)}`);
	});
});
