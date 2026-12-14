// One eval run, in a process of its own that `run.ts` starts in macOS's sandbox: a fresh Pi (p4's real server on a
// temporary data directory, its built-in plugins a temporary copy the agent may change), a model provider signed in
// with the credential the parent hands over on stdin, a project working in a temporary folder, and a session on the
// model. It sends the task's inputs one after another as the machine's owner, each once the run before it ended (or
// stops it after the time limit), then writes what happened to the run's folder: `result.json` (the checks, the calls,
// tokens and cost) and `transcript.md`.

import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	type P4Principal,
	type SessionId,
	sessionOf,
	ThingKindsView,
	ThingsList,
	until,
	uuidv7,
	withTicks,
} from "@earendil-works/p4/v1";
import { flowOf } from "@earendil-works/p4/v1/auth";
import { Project } from "@earendil-works/p4/v1/coding";
import { ControlPlugins } from "@earendil-works/p4/v1/control";
import { builtInKindOf, ModelProviderV1 } from "@earendil-works/p4/v1/providers";
import { FileVaultKind } from "@earendil-works/p4/v1/secrets";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/p4/v1/server";
import { CredentialSignIns } from "@earendil-works/p4/v1/server/auth";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { ids, owner as machineOwner, type TestServer, testServer, within } from "@earendil-works/p4/v1/testing";
import type { ConversationView, EntryRecord, LiveState } from "@earendil-works/p4/v1/web";
import { observe, transcriptMarkdown } from "./observed.ts";
import { type Check, TASKS } from "./tasks.ts";

/** What the parent hands over on stdin. */
export type RunInput = {
	readonly providerType: string;
	readonly model: string;
	readonly thinking: "off" | "minimal" | "low" | "medium" | "high";
	readonly credential: unknown;
	readonly task: string;
	readonly out: string;
	readonly timeoutMs: number;
};

/** What a run wrote to `result.json`. */
export type RunResult = {
	readonly providerType: string;
	readonly model: string;
	readonly task: string;
	/** The whole run, the Pi's start included. */
	readonly durationMs: number;
	/** The agent's part: from the first input to the end of the last run. */
	readonly agentMs?: number;
	readonly timedOut: boolean;
	readonly failure?: string;
	readonly checks: readonly Check[];
	readonly observed?: ReturnType<typeof observe>;
};

/** p4's built-in plugins: copied for each run, so an agent changing them changes only its copy. */
const PLUGINS = fileURLToPath(new URL("../plugins/", import.meta.url));

/** How long a run's worker idles before it stops: past any pause of a run. */
const IDLE_MS = 30 * 60_000;

/** The run: the Pi set up, the inputs sent, the result written; then the process ends. */
async function main(): Promise<never> {
	const input = JSON.parse(await readStdin()) as RunInput;
	const task = TASKS.find(({ id }) => id === input.task);
	if (task === undefined) throw new Error(`eval: no task ${input.task}`);
	await mkdir(input.out, { recursive: true });
	const started = Date.now();
	let result: RunResult;
	let t: TestServer | undefined;
	let builtIn: string | undefined;
	try {
		builtIn = join(process.env.TMPDIR ?? "/tmp", `p4-eval-plugins-${uuidv7()}`);
		await cp(PLUGINS, builtIn, { recursive: true, filter: (path) => !/[/\\](test|node_modules)$/.test(path) });
		t = await testServer({ builtIn, idleMs: IDLE_MS }, context);
		result = await run(t, input, task.inputs, task.checks, started);
	} catch (error) {
		result = {
			providerType: input.providerType,
			model: input.model,
			task: input.task,
			durationMs: Date.now() - started,
			timedOut: false,
			failure: error instanceof Error ? (error.stack ?? error.message) : String(error),
			checks: [],
		};
	} finally {
		await t?.close(context).catch(() => {});
		if (builtIn !== undefined) await rm(builtIn, { recursive: true, force: true });
	}
	await writeFile(join(input.out, "result.json"), `${JSON.stringify(result, null, 2)}\n`);
	// The server's workers and pi-env's daemon may keep handles open: the run is over.
	process.exit(0);
}

/** Sets the Pi up, sends `inputs` in turn, and grades what the agent did. */
async function run(
	t: TestServer,
	input: RunInput,
	inputs: readonly string[],
	checks: (observed: ReturnType<typeof observe>) => readonly Check[],
	started: number,
): Promise<RunResult> {
	const owner = await machineOwner(t, context);
	const as = <T>(fn: (ctx: Ctx<P4Principal>) => Promise<T>) => t.host.root(fn, context, { principal: owner });
	const kindsBefore = await kindNames(t);
	const work = join(t.home, "work");
	await mkdir(work, { recursive: true });
	const session = await t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const by = { kind: "person", person: owner.person } as const;
		// A sign-in's credential goes into the built-in key vault, which the secrets plugin seeds after the start.
		const vault = await ctx.get(OneThing, { kind: FileVaultKind.name });
		await until(vault.thing, (thing) => thing !== "", within("the key vault", ctx));
		const Kind = builtInKindOf(input.providerType);
		if (Kind === undefined) throw new Error(`eval: no built-in model provider ${input.providerType}`);
		const signIns = await ctx.get(CredentialSignIns, { person: owner.person });
		const attempt = await signIns.hold({ flow: flowOf(Kind), credential: input.credential }, ctx);
		const made = await makeThing(things, Kind, { workspace: pi, name: Kind.name, input: { attempt }, by }, ctx);
		const provider = ids.thing(made.thing, ModelProviderV1);
		// The model must be one the provider offers: a spec naming another says which ones are near it.
		const models = (await ctx.get(Kind.contract, { workspace: pi, thing: made.thing })).models;
		const offered = (await until(models, (value) => value.rows.length > 0, within("the models", ctx))).rows;
		if (!offered.some(({ model }) => model === input.model)) {
			const vendor = input.model.includes("/")
				? input.model.slice(0, input.model.indexOf("/") + 1)
				: input.model.slice(0, 6);
			const near = offered.map(({ model }) => model).filter((model) => model.includes(vendor));
			throw new Error(`eval: ${input.providerType} offers no ${input.model}; near it: ${near.join(", ")}`);
		}
		const { workspace: project } = await makeWorkspace(
			things,
			Project,
			{ workspace: pi, name: "Eval", input: { folder: ids.folder(work) }, by },
			ctx,
		);
		const model = { provider, model: ids.model(input.model), thinking: input.thinking } as const;
		const made2 = await makeWorkspace(
			things,
			SessionWorkspace,
			{ workspace: project, name: input.task, input: { model }, by },
			ctx,
		);
		return sessionOf(made2.workspace);
	}, context);
	let timedOut = false;
	let failure: string | undefined;
	let sentAt = 0;
	const entries = await as(async (ctx) => {
		const feed = await mainConversation(session, ctx);
		const send = withTicks(feed, "send")!;
		const read = withTicks(feed, "read")!;
		sentAt = Date.now();
		for (const text of inputs) {
			const before = newestId(read.view.value as ConversationView | null);
			await send.submit({ parts: [text], whenBusy: "followUp", requestId: uuidv7() }, ctx);
			const ended = until(
				read.view,
				(view) => settled(view as ConversationView | null, before),
				within("the run", ctx),
			);
			const timer = new Promise<"timeout">((resolve) =>
				setTimeout(() => resolve("timeout"), input.timeoutMs).unref(),
			);
			if ((await Promise.race([ended, timer])) === "timeout") {
				timedOut = true;
				await withTicks(feed, "stop")!.abort(ctx);
				await ended;
				break;
			}
			const live = liveOf(read.view.value as ConversationView | null);
			if (live?.runFailure !== undefined) {
				failure = JSON.stringify(live.runFailure);
				break;
			}
		}
		// Every entry, oldest first, a page at a time.
		const all: EntryRecord[] = [];
		for (;;) {
			const minEntry = ids.entry((all.at(-1)?.id ?? 0) + 1);
			const { items } = await read.entries({ minEntry, limit: 100, order: "ascending" }, ctx);
			all.push(...(items as EntryRecord[]));
			if (items.length < 100) return all;
		}
	});
	const agentMs = Date.now() - sentAt;
	const kindsAfter = await kindNames(t);
	const ownPlugins = await as(async (ctx) => {
		const plugins = await ctx.get(ControlPlugins, {});
		const listed = await plugins.plugins.watch(ctx);
		const rows = listed.value.rows;
		await listed.stop();
		return rows.filter(({ root }) => root === t.userRoot).map(({ plugin, state }) => ({ plugin, state: state.kind }));
	});
	const observed = observe(entries, {
		ownPlugins,
		newKinds: kindsAfter.filter((kind) => !kindsBefore.includes(kind)),
	});
	await writeFile(join(input.out, "transcript.md"), transcriptMarkdown(entries));
	return {
		providerType: input.providerType,
		model: input.model,
		task: input.task,
		durationMs: Date.now() - started,
		agentMs,
		timedOut,
		...(failure === undefined ? {} : { failure }),
		checks: checks(observed),
		observed,
	};
}

/**
 * How long the session's worker may take to start: its first start builds the worker plugins, minutes when several
 * runs build at once (the host's default wait is a minute).
 */
const WORKER_START_MS = 10 * 60_000;

/** The session's main conversation, held as the caller (the owner: Read, Send and Stop on it). */
async function mainConversation(session: SessionId, ctx: Ctx<P4Principal>) {
	const listed = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
	const [row] = (await until(listed.list, (list) => list.rows.length > 0, within("the agent thing", ctx))).rows;
	const agent = await ctx.get(
		AgentKind.contract,
		{ workspace: session, thing: idOf(AgentKind, row!)! },
		{ readyTimeout: WORKER_START_MS },
	);
	const main = (await until(agent.main, (key) => key !== null, within("the main conversation", ctx)))!;
	return ctx.get(AgentConversation, { session, conversation: main }, { readyTimeout: WORKER_START_MS });
}

/** The newest entry's id in a view, 0 before any. */
function newestId(view: ConversationView | null): number {
	return view?.entries.at(-1)?.id ?? 0;
}

/** The conversation's live document. */
function liveOf(view: ConversationView | null): LiveState | undefined {
	return view?.docs["pi.live"] as LiveState | undefined;
}

/** Whether the run an input started after entry `before` ended: no run, and an answer after it or a failure. */
function settled(view: ConversationView | null, before: number): boolean {
	const live = liveOf(view);
	if (live?.run !== undefined) return false;
	if (live?.runFailure !== undefined) return true;
	return view?.entries.some((entry) => entry.id > before && entry.kind === "pi.assistant") ?? false;
}

/** The kinds the server knows now, by name. */
async function kindNames(t: TestServer): Promise<string[]> {
	return t.host.root(async (ctx) => Object.keys((await ctx.get(ThingKindsView, {})).kinds.value), context);
}

/** Everything on stdin. */
async function readStdin(): Promise<string> {
	const chunks: Buffer[] = [];
	for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
	return Buffer.concat(chunks).toString("utf8");
}

await main();
