// The worker sleep probe's worker facet: the tools `gated` (direct, a gate parks it until its request is answered) and
// `prior` (direct, runs at once), each answering `<label>:<pid>` so a test sees which worker ran it; the gate, which
// raises its call's request in the server's mailbox (keyed by the call's task and label: idempotent on every pass) and
// sleeps on the decision; and the probe the test drives the worker with.

import {
	allow,
	bool,
	constant,
	contribute,
	defineFacet,
	deny,
	obj,
	opt,
	type PersonId,
	str,
	until,
	type Writable,
} from "@earendil-works/pi-roam/v1";
import {
	defineExtension,
	defineSignal,
	hold,
	hook,
	LiveDoc,
	ROOT_CONVERSATION_ID,
	type TaskId,
	ToolTask,
	WorkerBusy,
} from "@earendil-works/pi-roam/v1/worker";
import { defineTool, HarnessPlugins, SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { Mailbox, WorkerSleepProbe } from "./contract.ts";
import { workerSleepPlugin } from "./plugin.ts";

/** A person's decision on a gated call's request, under the request's ID. */
const Decision = defineSignal({ name: workerSleepPlugin.id("decision"), version: 1, schema: bool() });

/** The mailbox key of a gated call: its task and label, so two calls with equal arguments are two requests. */
const keyOf = (task: TaskId, label: string | undefined) => `${task}:${label ?? ""}`;

export default defineFacet((host, self) => {
	/** The gate's passes, `<task>:<request>:<value|park>`, and the tools' runs by label, in this worker. */
	const passes: string[] = [];
	const runs: string[] = [];
	/** Runs `fn` with the server's mailbox held. */
	const mailbox = async <T>(
		fn: (book: ReturnType<typeof hold<typeof Mailbox>>) => Promise<T>,
		ctx: Parameters<typeof hold>[2],
	) => {
		const book = hold(Mailbox, {}, ctx);
		try {
			await until(book.state, (state) => state.kind === "live", ctx);
			return await fn(book);
		} finally {
			book.release();
		}
	};
	const tools = ["gated", "prior"].map((name) =>
		defineTool({
			name,
			direct: true,
			description: `The ${name} test tool.`,
			parameters: obj({ label: opt(str()) }),
			execute: async ({ label }) => {
				runs.push(label ?? name);
				return { output: [{ type: "text", text: `${label ?? name}:${process.pid}` }] };
			},
		}),
	);
	const gate = hook(ToolTask, {
		beforeTool: async (call, api, ctx) => {
			if (call.name !== "gated") return undefined;
			const label = call.arguments.label as string | undefined;
			const request = await mailbox((book) => book.raise(keyOf(api.taskId, label), ctx), ctx);
			const state = await api.readSignal(Decision, request, ctx);
			passes.push(`${api.taskId}:${request}:${state?.kind ?? "park"}`);
			if (state === undefined) return { sleep: { signals: [Decision.key(request)] } };
			return state.kind === "value" && state.value ? undefined : { block: "denied" };
		},
		afterTool: async (call, result, api, ctx) => {
			// The call ended without running (denied, aborted): its request is withdrawn.
			if (call.name === "gated" && result.isError === true)
				await mailbox(
					(book) => book.close(keyOf(api.taskId, call.arguments.label as string | undefined), ctx),
					ctx,
				);
			return undefined;
		},
	});
	self.contribute(HarnessPlugins, [defineExtension({ name: workerSleepPlugin.id("gates"), tools, hooks: [gate] })]);
	// The runner's short idle time must not race the first hold on its way from the server. Keep the worker
	// until the probe is live; from then on only the real holds and the worker's own work keep it alive.
	let starting: Writable<number>;
	contribute(host, workerSleepPlugin.id("starting"), (object) => {
		starting = object.writable(1);
		object.contribute(WorkerBusy, starting);
	});
	host.serve(
		WorkerSleepProbe,
		(_params, _principal, _admitted, object) => {
			object.onLive(async () => starting.set(0));
			const harnesses = object.registry(SessionHarness);
			const busy = object.registry(WorkerBusy);
			const harness = (ctx: Parameters<typeof until>[2]) => until(harnesses, (value) => value !== undefined, ctx);
			return {
				pid: constant(process.pid),
				submit: async (_args, ctx) =>
					(await harness(ctx))!.submit(
						undefined,
						{
							text: "hello",
							requestId: "first",
							author: { kind: "person", person: "ann" as PersonId, name: "Ann" },
						},
						ctx,
					),
				answer: async ({ task, request, allow }, ctx) =>
					(await harness(ctx))!.durable.commit((tx) => tx.signal(task as TaskId, Decision, request, allow), ctx),
				signal: async ({ task, request, allow }, ctx) =>
					(await harness(ctx))!.durable.signal(task as TaskId, Decision, request, allow, ctx),
				inspect: async (_args, ctx) => {
					const durable = (await harness(ctx))!.durable;
					const root = (await durable.root(ctx))!;
					const tasks = await durable.commit(
						async (tx) =>
							(await tx.scanTasks({}, 1000)).items.map(({ id, kind, state }) => ({ id, kind, state })),
						ctx,
					);
					const entries = (await root.entries({ order: "ascending" }, 100, undefined, ctx)).items;
					return JSON.stringify({
						pid: process.pid,
						wake: durable.wake(),
						busy: busy.value,
						live: await durable.snapshot(LiveDoc, ROOT_CONVERSATION_ID, ctx),
						tasks,
						passes,
						runs,
						entries: entries
							.filter(({ kind }) => kind !== "pi.system")
							.map(({ kind, model }) => ({ kind, model })),
					});
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "server" ? allow({}) : deny("probe: the server only")),
		},
	);
});
