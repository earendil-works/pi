// The code-mode bench on a session's worker (see `contract.ts`): what the sessions plugin gives the harness, stood in
// for (a holding with one model provider and the session's real objects, held as the worker; the session's settings
// choosing its model), a model-provider kind whose part gives pi-ai's faux provider, answering every request from what
// it asks (a user message `script:<code>` is a `codemode` call of that code, anything else a plain answer, a script's
// result checked first), a kind with two tools (`thingTools`: `cmbench__bench__hold` parks until it is stopped, a
// gate's wait; `cmbench__bench__mark` marks a script's first call), and the bench's object, which submits through
// `SessionHarness`.

import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import {
	type Context,
	constant,
	contribute,
	defineFacet,
	idOf,
	obj,
	str,
	type ThingId,
	ThingsList,
	until,
	Workspace,
} from "@earendil-works/p4/v1";
import { conversationKey } from "@earendil-works/p4/v1/harness";
import type { ModelId, ProviderId } from "@earendil-works/p4/v1/providers";
import { AgentKind } from "@earendil-works/p4/v1/sessions";
import {
	type Conversation,
	fauxAssistantMessage,
	fauxProvider,
	fauxText,
	fauxToolCall,
	ROOT_CONVERSATION_ID,
	WorkerRuntime,
} from "@earendil-works/p4/v1/worker";
import {
	defineTool,
	type HeldThing,
	HeldThings,
	type Holding,
	type OpenHarness,
	SessionHarness,
	SessionSettings,
	thingHarness,
	thingTools,
} from "@earendil-works/p4/v1/worker/harness";
import { CmBench } from "./contract.ts";
import { cmbenchPlugin } from "./plugin.ts";
import { scriptGave, textOf } from "./result.ts";

/** The bench's model-provider kind and its one thing, under whose id its provider is registered. */
const ModelProvider = cmbenchPlugin.thing("model-provider", { version: 1, ticks: {}, input: obj({}) });
// A bench plugin mints its fixture ids (it can't use `ids`): this one names the bench's model-provider thing.
const PROVIDER = "provider-1" as ProviderId;
/** The same thing as any thing: the bench's kind implements no model provider interface, so its held things compare so. */
const PROVIDER_THING: ThingId = PROVIDER;

/** The bench provider's one model (a fixture id). */
const MODEL = "m1" as ModelId;

/** The bench's kind: its tools, in the namespace `cmbench__bench`. */
const Bench = cmbenchPlugin.thing("bench", { version: 1, ticks: {}, input: obj({}) });

/** The prefix of a user message the faux model runs as a script. */
const SCRIPT = "script:";

/** A request's last message, as the faux model reads it: its role, its content, and for a tool result its error. */
type Last = { readonly role: string; readonly content: unknown; readonly isError?: boolean };

/** The scripts `start` runs: one computing until stopped, one waiting on the parked tool until stopped. */
const STARTED = { spin: "for (;;) {}", wait: "return await tools.cmbench__bench__hold({});" } as const;

export default defineFacet((host, facet) => {
	/** The faux model, answering requests as `answer` says; each request takes one queued step. */
	const faux = fauxProvider({ provider: PROVIDER, models: [{ id: "m1" }] });
	/**
	 * What the script under way must answer (`script` and `first` run one at a time per worker), and the failures the
	 * faux model saw in the script's result: a failed script must fail the bench, never count as a fast one.
	 */
	let expected = "";
	const failures: string[] = [];
	/**
	 * Each request's answer, from its last message: a script's call for `script:<code>`; after the script's result, a
	 * plain answer, the result checked first: completed with `expected` as its whole output (`scriptGave`; only the one
	 * preceding result: no history walked).
	 */
	const answer = (context: { readonly messages: readonly Last[] }) => {
		const last = context.messages.at(-1);
		const text = textOf(last?.content);
		if (last?.role === "user" && text.startsWith(SCRIPT)) {
			const code = text.slice(SCRIPT.length);
			return fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" });
		}
		// Only `run`'s scripts get a request after their result: `start`'s end by Stop.
		if (last?.role === "toolResult" && !scriptGave(last, expected)) failures.push(text);
		return fauxAssistantMessage([fauxText("done")]);
	};
	/** Resolved by `cmbench__bench__mark` when a script calls it: the first script's first call. */
	let marked: PromiseWithResolvers<number> | undefined;
	const mark = defineTool({
		name: "mark",
		description: "Marks that a script made its first call.",
		parameters: obj({}),
		structuredOutputSchema: str(),
		execute: async () => {
			marked?.resolve(performance.now());
			return { output: [{ type: "text", text: "marked" }], structuredOutput: "marked" };
		},
	});
	thingHarness(facet, ModelProvider, (things) => ({
		providers: things.some(({ thing }) => thing === PROVIDER_THING) ? [faux.provider] : [],
	}));
	const hold = defineTool({
		name: "hold",
		description: "Waits until it is stopped.",
		parameters: obj({}),
		structuredOutputSchema: str(),
		execute: async () => ({ kind: "sleep", signals: [], until: Number.MAX_SAFE_INTEGER }),
	});
	thingTools(facet, Bench, { description: "The bench's tools.", tools: () => [hold, mark] });
	contribute(host, "cmbench.session", (self) => {
		// The parts read only a held thing's id.
		const held = { thing: PROVIDER } as unknown as HeldThing;
		const runtime = self.registry(WorkerRuntime);
		const holding = self.writable<Holding | undefined>(undefined);
		// Published once the session's objects are live, as the sessions plugin's holding publishes.
		self.open(
			async (context) => {
				const pair = await sessionPair(runtime.value, context);
				holding.set({
					...pair,
					things: new Map([[ModelProvider.name, [held]]]),
				});
				return pair;
			},
			({ here, agent }) => {
				here.release();
				agent.release();
			},
		);
		self.contribute(HeldThings, holding);
		self.contribute(SessionSettings, {
			known: true,
			ended: false,
			main: conversationKey(ROOT_CONVERSATION_ID),
			model: { provider: PROVIDER, model: MODEL, thinking: "off" },
			location: null,
			conversations: new Map(),
		});
	});
	host.serve(CmBench, (_params, _principal, self) => {
		const harness = self.registry(SessionHarness);
		const opened = (ctx: Context) => until(harness, (value) => value !== undefined, ctx) as Promise<OpenHarness>;
		/** The conversations `start` started, which `stop` stops. */
		let started: Conversation[] = [];
		let other: Conversation | undefined;
		/** Submits `content` to `conversation`, queueing an answer step for each of the `requests` it makes. */
		const ask = async (conversation: Conversation, content: string, requests: number, ctx: Context) => {
			faux.appendResponses(Array.from({ length: requests }, () => answer));
			return conversation.submit({ type: "input", content, requestId: randomUUID() }, ctx);
		};
		/** Runs `code` in the main conversation until settled; throws unless it answered and its output was `value`. */
		const run = async (code: string, value: string, ctx: Context) => {
			const open = await opened(ctx);
			const root = (await open.durable.conversation(ROOT_CONVERSATION_ID, ctx))!;
			expected = value;
			failures.length = 0;
			const submitted = await ask(root, `${SCRIPT}${code}`, 2, ctx);
			const { status } = await submitted.wait(ctx);
			if (status !== "done" || failures.length > 0) throw new Error(`cmbench: the script ${status}: ${failures}`);
		};
		return {
			pid: constant(process.pid),
			resumed: async (_args, ctx) => {
				const open = await opened(ctx);
				// Durable has no watchable of its scheduling: polled, each 5 ms.
				while ((await open.durable.inspect(ctx)).scheduling !== "running") await sleep(5);
				return null;
			},
			script: async ({ code, value }, ctx) => {
				await run(code, value, ctx);
				return null;
			},
			first: async (_args, ctx) => {
				marked = Promise.withResolvers<number>();
				const began = performance.now();
				await run("await tools.cmbench__bench__mark({}); return 'first';", "first", ctx);
				const settled = performance.now();
				return { call: (await marked.promise) - began, settled: settled - began };
			},
			start: async ({ count, kind }, ctx) => {
				const open = await opened(ctx);
				const { durable } = open;
				const code = STARTED[kind];
				for (let i = 0; i < count; i++) {
					const conversation =
						i === 0
							? (await durable.conversation(ROOT_CONVERSATION_ID, ctx))!
							: await durable.createConversation({ ownership: { kind: "ownerless" } }, ctx);
					started.push(conversation);
					// One request: the script's call; Stop ends the run before another.
					await ask(conversation, `${SCRIPT}${code}`, 1, ctx);
				}
				// A computing script's `codemode` call runs; a waiting one's nested call sleeps. Polled, each 5 ms.
				const status = kind === "wait" ? "sleeping" : "running";
				for (;;) {
					const { tasks } = await durable.inspect(ctx);
					const under = tasks.filter(({ record, state }) => record.kind === "pi.tool" && state.kind === status);
					if (under.length >= count) return null;
					await sleep(5);
				}
			},
			stop: async (_args, ctx) => {
				await Promise.all(started.map((conversation) => conversation.abort(ctx)));
				started = [];
				return null;
			},
			ping: async (_args, ctx) => {
				const open = await opened(ctx);
				other ??= await open.durable.createConversation({ ownership: { kind: "ownerless" } }, ctx);
				const began = performance.now();
				const { status } = await (await ask(other, "ping", 1, ctx)).wait(ctx);
				if (status !== "done") throw new Error(`cmbench: ping ${status}`);
				return performance.now() - began;
			},
		};
	});
});

/**
 * The session's objects, held as its worker for `context`'s life once both are live (the harness gives parts nothing
 * without them): its `Workspace` and its agent thing, the agent kind's thing living in the session (the row the
 * sessions plugin's holding takes from `AgentThings` at depth 0, which no `/v1` entry serves a plugin). The same as
 * `hbench`'s: each bench plugin is copied alone into a server's user root (`support/fleet.ts`), so it can't import a
 * file beside it.
 */
async function sessionPair(runtime: WorkerRuntime, context: Context): Promise<Pick<Holding, "here" | "agent">> {
	const { host, session } = runtime;
	const here = host.hold(Workspace, { workspace: session }, context);
	const list = await host.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "here" }, context);
	const watch = await list.list.watch(context);
	const row = watch.value.rows.find((each) => each.kind === AgentKind.name);
	await watch.stop();
	list.release();
	if (row === undefined) throw new Error(`bench: session ${session} has no agent thing`);
	const agent = host.hold(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row)! }, context);
	await until(here.state, (state) => state.kind === "live", context);
	await until(agent.state, (state) => state.kind === "live", context);
	return { here, agent };
}
