// Prompt cache warming on a real session's worker (`cache-warming.ts` under `worker.ts`), with a model provider kind
// whose model warms (the cached provider probe): its session lists it and a turn on it runs, and archiving the session
// while a run is armed
// lets the worker exit cleanly (its close publishes nothing to its withdrawn busy count). When a warmed conversation's
// run ends, a subagent's stops warming at once (nobody answers it) while the top-level one warms on, idle.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type SessionId, sessionOf, until } from "@earendil-works/pi-roam/v1";
import { THINKING_LEVELS } from "@earendil-works/pi-roam/v1/harness";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	owner,
	type TestServer,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import {
	CACHED_MODEL,
	CACHED_MODELS,
	CachedProvider,
	CachedRequests,
} from "../../../test/plugins/cached-provider/contract.ts";
import { WorkerSleepProbe } from "../../../test/plugins/worker-sleep/contract.ts";
import { asAgents } from "../../../test/sessions-server.ts";
import { alive } from "../../../test/support.ts";
import { eventually } from "../../../test/until.ts";
import type { ProviderId } from "../contract.ts";

/** The probe's model with 5-minute entries. */
const SLOW_MODEL = CACHED_MODELS[1]!;

const PROBES = ["cached-provider", "worker-sleep"].map((name) =>
	fileURLToPath(new URL(`../../../test/plugins/${name}`, import.meta.url)),
);

/** A server with the probes, and a session in Pi with a cached provider. */
type Rig = { t: TestServer; session: SessionId; cached: ProviderId };

async function rig(): Promise<Rig> {
	// Without search: its indexing of the new transcript entries counts in `WorkerBusy` too while a pass runs, so the
	// worker's busy count would be warming's only once that pass ended, which nothing here shows.
	const t = await testServer({ plugins: PROBES, leaveOut: ["search"] }, context);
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
		// The kind implements the model provider interface: its things are model providers.
		const cached = (await makeThing(things, CachedProvider, input("Cached"), ctx)).thing as ProviderId;
		return { t, session, cached };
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

	it("lists the kind's provider", async () => {
		const models = await r.t.host.get(SessionModels, { workspace: r.session, agents: "own" }, context);
		try {
			await until(models.complete, (complete) => complete, within("the session's models", context));
			assert.deepEqual(models.providers.value, [r.cached]);
			// #13464: the probe's rows must stay without `thinkingLevels`, as an older plugin's: filled in here.
			const listed = (await models.list!({}, context)).flatMap((row) => row.models);
			assert.deepEqual(
				listed.map(({ thinkingLevels }) => thinkingLevels),
				[["off"], [...THINKING_LEVELS]],
			);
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

describe("a warmed conversation's run ending, on a session's worker", () => {
	let t: TestServer;
	after(async () => {
		await t.close(context);
	});

	it("ends a subagent's warming at once; the top-level conversation warms on while idle", async () => {
		t = await testServer({ plugins: PROBES }, context);
		const by = await owner(t, context);
		const store = await thingsStore(t.host, context);
		const person = { kind: "person" as const, person: by.person };
		const session = await t.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const made = (name: string, script: readonly string[]) =>
				makeThing(
					things,
					CachedProvider,
					{ workspace: store.pi, name, input: { script: [...script] }, by: person },
					ctx,
				);
			// Both kinds' things are model providers.
			const other = (await made("Other", ["Reviewed."])).thing as ProviderId;
			const reviewerModel = { provider: other, model: SLOW_MODEL.id, thinking: "off" };
			const spawn = callAnswer("codemode", {
				code: `return await tools.pi__subagents__tools__spawn({ name: "reviewer", task: "Review the diff", model: ${JSON.stringify(reviewerModel)} })`,
			});
			const main = (await made("Main", [spawn, "Spawned.", "Noted."])).thing as ProviderId;
			const model = { provider: main, model: CACHED_MODEL.id, thinking: "off" } as const;
			const input = { workspace: store.pi, name: "Spawner", input: { model }, by: person };
			return sessionOf((await makeWorkspace(things, SessionWorkspace, input, ctx)).workspace);
		}, context);
		const probe = await t.host.get(WorkerSleepProbe, { session }, context);
		const requests = await t.host.get(CachedRequests, { session }, context);
		try {
			/** The refreshes the probe's models got for the conversation whose first message says `first`. */
			const refreshes = async (first: string) =>
				(await requests.requests({}, context)).filter(
					(request) => request.maxTokens === 1 && request.first.includes(first),
				).length;
			await probe.submit({}, context);
			// The subagent answered on its model (5-minute entries: its refresh would be 4.5 minutes out) and its run
			// ended: its warming ends with it, only the main conversation's run is counted.
			await eventually(
				async () => {
					const answered = (await requests.requests({}, context)).some(
						(request) => request.maxTokens !== 1 && request.first.includes("Review the diff"),
					);
					const state = JSON.parse(await probe.inspect({}, context));
					return { answered, running: state.live?.run !== undefined, busy: state.busy };
				},
				({ answered, running, busy }) => answered && !running && busy === 1,
			);
			// The main conversation idles and warms on (12-second entries: a refresh every 2 seconds).
			const before = await refreshes("hello");
			await eventually(
				() => refreshes("hello"),
				(count) => count >= before + 2,
			);
			assert.equal(await refreshes("Review the diff"), 0, "no refresh for the subagent");
			assert.equal(JSON.parse(await probe.inspect({}, context)).busy, 1);
		} finally {
			probe.release();
			requests.release();
		}
	});
});
