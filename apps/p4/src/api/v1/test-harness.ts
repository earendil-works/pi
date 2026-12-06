// One session's harness for a plugin's tests (`testHarness`, `/v1/testing`): the plugin's harness part run with an agent
// on a faux model, its tools called by the model and from code-mode scripts, its prompt sections sent, the worker
// reloaded and restarted. The worker is a host in the test's process, linked to a test server's host (in the same
// process) as the session's worker, as the route links one, and loads what a session's worker loads for the part: the
// base's facet, the things and harness plugins' worker facets, and the worker scripts the server ships of the plugins
// under test. Everything on the server is real (the things layer, the plugins' server facets, admission); on the worker
// the agent's held things come from the sessions plugin's own holding. Two things are fixtures: the session's settings
// (one value naming the faux model) and the model (a test model provider thing whose answers the test sets).
//
// The agent works in a plain workspace made for it, not a session workspace: no session row exists, so nothing on the
// server starts a worker of its own for it. Its session id is the workspace's id, as a session's is: the holding holds
// the agent's things where the session's id names its workspace (`AgentThings`).

import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
	type ChordStore,
	createHost,
	defineFacet,
	type Facet,
	type Host,
	type HostError,
	memoryLinkPair,
} from "@earendil-works/chord";
import type { Context } from "@earendil-works/chord/context";
import { createPluginRuntime, type PluginRuntime, type PluginScript } from "@earendil-works/chord/plugins/runtime";
import {
	Plain,
	type ProviderId,
	type RegistryValue,
	Session,
	type SessionId,
	sessionOf,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { makeWorkspace, ServerRuntime, Things } from "@earendil-works/p4/v1/server";
import {
	fauxProvider,
	type OpenHarness,
	ROOT_CONVERSATION_ID,
	SessionHarness,
	SessionSettings,
	type SettledSubmissionRecord,
	thingHarness,
} from "@earendil-works/p4/v1/worker";
import type { FauxResponseStep } from "@earendil-works/pi-ai";
import { createNodePiImages } from "@earendil-works/pi-durable/images/pi-images/node";
import harnessWorker from "../../../plugins/harness/worker.ts";
import { serveHolding } from "../../../plugins/sessions/holding.ts";
import { ThingsStore } from "../../../plugins/things/contract.server.ts";
import thingsWorker from "../../../plugins/things/worker.ts";
import { callerKey, type P4Principal, SERVER, workerPrincipal } from "../../app.ts";
import { openPrivateStore, privateDirectory } from "../../files.ts";
import { IDLE_MS } from "../../server.ts";
import { WORKER_MODULES, workerCoreFacet, workerRuntime } from "../../worker.ts";
import { FAUX_MODELS, FauxModelProvider } from "./faux-model-provider/contract.ts";
import type { PagePerson } from "./open-page.ts";
import { TEST_MODEL_PROVIDER, testModelProvider } from "./test-model-provider.ts";
import { owner } from "./test-people.ts";
import type { TestServer } from "./testing.ts";

/** What a test harness starts with. */
export type TestHarnessOptions = {
	/**
	 * The plugins under test whose worker facets the worker loads: their directories (a relative one from the working
	 * directory), each also among the test server's `plugins`.
	 */
	readonly plugins: readonly string[];
};

/** One tool result as the model got it: the tool's name, whether it is an error, its text. */
export type ToolResultText = { readonly tool: string; readonly isError: boolean; readonly text: string };

/** One session's worker in the test's process, linked to a test server, with a faux model the test drives. */
export type TestHarness = {
	/** The worker's session: its id is the agent's workspace's. */
	readonly session: SessionId;
	/**
	 * Where the agent is present: a plain workspace below Pi made for it (no session workspace). What it is given here,
	 * the worker holds (a thing made here, by its kind's default ticks for the agents).
	 */
	readonly workspace: WorkspaceId;
	/** The current worker's host: its registries (`HeldThings`, `SessionHarness`, ...). A restart makes a new one. */
	readonly host: Host<P4Principal>;
	/** What the worker hosts reported, the current one's and the earlier ones' (a restart's). */
	readonly errors: readonly HostError[];
	/** Sets the model's next answers, in order (pi-ai's faux steps: `fauxAssistantMessage`, ...); each request takes one. */
	respond(steps: readonly FauxResponseStep[]): void;
	/** The current worker's open harness, once it is open. */
	harness(context: Context): Promise<OpenHarness>;
	/**
	 * Submits `text` from the machine's owner to the main conversation, as a person's input (it waits until what the
	 * agent holds is applied and the parts are ready), then waits until its run settled: the submission's record.
	 */
	ask(text: string, context: Context): Promise<SettledSubmissionRecord>;
	/** The main conversation's tool results as the model got them, in order. */
	results(context: Context): Promise<readonly ToolResultText[]>;
	/**
	 * The main conversation's prompt sections as the model has them now (its system messages replayed), by key: a
	 * part's own and the harness's (`codemode`, `senders`), each as sent (a tagged one inside `<key>…</key>`).
	 */
	sections(context: Context): Promise<ReadonlyMap<string, string>>;
	/**
	 * Ships the test server's current worker scripts of the plugins under test to the worker, as an apply's workers step
	 * does (after `apply` built an edit): their objects restart on the new code.
	 */
	reload(context: Context): Promise<void>;
	/**
	 * Stops the worker (its host, then its store, as its process's exit) and starts the next one on the same store with
	 * the server's current scripts: Durable resumes the work under way.
	 */
	restart(context: Context): Promise<void>;
	/** Stops the worker and removes its directory; once (a second call waits for the first). */
	close(context: Context): Promise<void>;
};

/**
 * Starts session work for the plugins in `options.plugins` on `server` (a `testServer` loading them and
 * `TEST_MODEL_PROVIDER`): a plain workspace below Pi with the agent put in and a test model provider thing, and the
 * session's worker in this process. Rejects, leaving no worker and no directory, when a plugin is not among the
 * server's or the worker's load fails.
 */
export async function testHarness(
	server: Pick<TestServer, "host">,
	options: TestHarnessOptions,
	context: Context,
): Promise<TestHarness> {
	const runtime = await server.host.registry(ServerRuntime, context);
	const dirs = new Set(await Promise.all(options.plugins.map((plugin) => realpath(resolve(plugin)))));
	const scriptsNow = (ctx: Context) => scriptsOf(runtime.value, dirs, ctx);
	await scriptsNow(context);
	const providerDir = await realpath(TEST_MODEL_PROVIDER);
	if (!(await runtime.value.workerScripts(context)).some(({ plugin }) => plugin.dir === providerDir)) {
		throw new Error("testHarness: the test server has no TEST_MODEL_PROVIDER among its plugins");
	}
	const by = await owner(server, context);
	const place = await agentPlace(server, by, context);
	const provider = await testModelProvider(server, { workspace: place.workspace, by }, context);
	// The test model provider's models, answered by the faux provider under the thing's id (the harness's provider name).
	const faux = fauxProvider({
		provider,
		models: FAUX_MODELS.map(({ id, reasoning }) => ({ id, reasoning, input: ["text", "image"] })),
	});
	const settings: SessionSettings = {
		ended: false,
		model: { provider, model: FAUX_MODELS[0]!.id, thinking: "off" },
		location: null,
		conversations: new Map(),
	};
	const fixture = fixtureFacet(provider, [faux.provider], settings);
	const dir = await realpath(await mkdtemp(join(tmpdir(), "p4-test-harness-")));
	const errors: HostError[] = [];
	const start = (ctx: Context) =>
		startWorker({ server: server.host, session: place.session, dir, fixture, errors }, scriptsNow, ctx);
	let worker: Worker;
	try {
		worker = await start(context);
	} catch (error) {
		await rm(dir, { recursive: true, force: true });
		throw error;
	}
	let asked = 0;
	const author = { kind: "person", person: by.person, name: by.name } as const;
	const opened = async (ctx: Context) => (await until(worker.harness, (value) => value !== undefined, ctx))!;
	const main = async (ctx: Context) => (await opened(ctx)).durable.conversation(ROOT_CONVERSATION_ID, ctx);
	let closing: Promise<void> | undefined;
	return {
		session: place.session,
		workspace: place.workspace,
		get host() {
			return worker.host;
		},
		errors,
		respond: (steps) => faux.setResponses([...steps]),
		harness: opened,
		ask: async (text, ctx) => {
			const harness = await opened(ctx);
			const id = await harness.submit(undefined, { text, requestId: `ask-${++asked}`, author }, ctx);
			return (await harness.durable.submission(id, ctx))!.wait(ctx);
		},
		results: async (ctx) => {
			const { messages } = await (await main(ctx))!.context(ctx);
			return messages.flatMap((message) =>
				message.role === "toolResult"
					? [
							{
								tool: message.toolName,
								isError: message.isError,
								text: message.content.map((part) => (part.type === "text" ? part.text : "")).join(""),
							},
						]
					: [],
			);
		},
		sections: async (ctx) => {
			const { messages } = await (await main(ctx))!.context(ctx);
			const shown = new Map<string, string>();
			// The model's prompt is its system messages replayed in order: a section set in place, `null` removes it.
			for (const message of messages) {
				if (message.role !== "system") continue;
				for (const [key, value] of Object.entries(message.sections ?? {})) {
					if (value === null) shown.delete(key);
					else shown.set(key, value);
				}
			}
			return shown;
		},
		reload: async (ctx) => {
			const report = await worker.plugins.reload(worker.host, await scriptsNow(ctx), ctx);
			throwFailed("reload", report.failed);
		},
		restart: async (ctx) => {
			await worker.stop(ctx);
			worker = await start(ctx);
		},
		close: (ctx) => {
			closing ??= worker.stop(ctx).finally(() => rm(dir, { recursive: true, force: true }));
			return closing;
		},
	};
}

/**
 * Makes the agent's place on `server`: a plain workspace below Pi, made by `by` (the machine's owner), with the agent of
 * the session of its id put in; the workspace and the session.
 */
function agentPlace(
	server: Pick<TestServer, "host">,
	by: PagePerson,
	context: Context,
): Promise<{ readonly workspace: WorkspaceId; readonly session: SessionId }> {
	return server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const author = { kind: "person", person: by.person } as const;
		const pi = await things.pi({}, ctx);
		const { workspace } = await makeWorkspace(
			things,
			Plain,
			{ workspace: pi, name: "Agent", input: {}, by: author },
			ctx,
		);
		// The holding holds the agent's things where its session's id names its workspace, so the session is the
		// workspace's id, minted here alone: this plain workspace stands in for a session's own, whose row would have the
		// server start a worker of its own for it.
		const session = sessionOf(workspace);
		// Put in as server code, by hand (no source's cleanup takes it): the things layer's picker offers a person only
		// the agents of session workspaces.
		const party = { kind: "agent", session } as const;
		await (await ctx.get(ThingsStore, {})).putParty({ workspace, party, source: { kind: "manual" } }, ctx);
		return { workspace, session };
	}, context);
}

/**
 * The scripts `runtime` ships now of the plugins in `dirs`; a directory none of them is (a plugin the server does not
 * load) is refused.
 */
async function scriptsOf(
	runtime: ServerRuntime,
	dirs: ReadonlySet<string>,
	context: Context,
): Promise<readonly PluginScript[]> {
	const scripts = (await runtime.workerScripts(context)).filter(({ plugin }) => dirs.has(plugin.dir));
	const missing = [...dirs].filter((dir) => !scripts.some(({ plugin }) => plugin.dir === dir));
	if (missing.length > 0) {
		throw new Error(`testHarness: the test server loads no plugin at ${missing.join(", ")}`);
	}
	return scripts;
}

/**
 * The fixture on the worker: the sessions plugin's holding (the agent's things, held as the worker), the session's
 * settings, and the test model provider's part giving `providers` (the faux one, under the thing's id).
 */
function fixtureFacet(
	provider: ProviderId,
	providers: readonly FauxProvider[],
	settings: SessionSettings,
): Facet<P4Principal> {
	return defineFacet<P4Principal>((host, self) => {
		serveHolding(host);
		self.contribute(SessionSettings, settings);
		thingHarness(self, FauxModelProvider, (things) =>
			things.some(({ thing }) => thing === provider) ? { providers } : {},
		);
	});
}

/** pi-ai's faux provider as the part gives it. */
type FauxProvider = ReturnType<typeof fauxProvider>["provider"];

/** One worker: its host, its plugins' runtime, its open harness (live), and its stop (host, then store; once). */
type Worker = {
	readonly host: Host<P4Principal>;
	readonly plugins: PluginRuntime;
	readonly harness: RegistryValue<OpenHarness | undefined>;
	stop(context: Context): Promise<void>;
};

/**
 * Starts session `session`'s worker on the store in `dir` (a stopped worker's, or a new one), linked to `server` as the
 * session's worker, loaded with the base's facet, the things and harness plugins', the fixture and the scripts
 * `scripts` gives; its host's errors go to `errors`. A failed load stops it and rejects.
 */
async function startWorker(
	at: {
		readonly server: Host<P4Principal>;
		readonly session: SessionId;
		readonly dir: string;
		readonly fixture: Facet<P4Principal>;
		readonly errors: HostError[];
	},
	scripts: (context: Context) => Promise<readonly PluginScript[]>,
	context: Context,
): Promise<Worker> {
	const { server, session, dir, fixture, errors } = at;
	await privateDirectory(dir);
	const store: ChordStore = await openPrivateStore(join(dir, "store.sqlite"), context);
	const host = createWorkerHost(session, store, errors);
	let stopped: Promise<void> | undefined;
	// As a worker's process exits: its host (its link with it), then its store, which settles the queued commits.
	const stop = (ctx: Context) => {
		stopped ??= host.close(ctx).finally(() => store.close(ctx));
		return stopped;
	};
	const runtime = workerRuntime({
		session,
		host,
		store,
		dir,
		idleMs: IDLE_MS,
		images: await createNodePiImages({ worker: false }),
		// From source and from an install's compiled API alike, pi-codemode finds its own worker file.
		codemode: { worker: undefined },
		// A worker that stops itself (its end) exits: here its host and store close. A failed close rejects the stop the
		// test awaits next (its restart or close).
		close: () => void stop(context).catch(() => {}),
	});
	// As the route links a started worker: trusted both ways, the server taking it as the session's worker.
	const [up, down] = memoryLinkPair();
	host.connect(up, { principal: SERVER, trusted: true }, context);
	server.accept(down, { principal: workerPrincipal(session), trusted: true }, context);
	const plugins = createPluginRuntime();
	try {
		const report = await plugins.load(
			host,
			{
				kind: "worker",
				core: [
					{ name: "p4.worker", facet: workerCoreFacet(runtime) },
					{ name: "@earendil-works/p4-things", facet: thingsWorker },
					{ name: "@earendil-works/p4-harness", facet: harnessWorker },
					{ name: "p4.test-harness", facet: fixture },
				],
				scripts: await scripts(context),
				modules: WORKER_MODULES,
			},
			context,
		);
		throwFailed("load", report.failed);
		return { host, plugins, harness: await host.registry(SessionHarness, context), stop };
	} catch (error) {
		await stop(context);
		throw error;
	}
}

/** Session `session`'s worker host on `store`, keyed as every host is, its errors kept in `errors`. */
function createWorkerHost(session: SessionId, store: ChordStore, errors: HostError[]): Host<P4Principal> {
	return createHost<P4Principal>({
		address: Session({ session }),
		principal: workerPrincipal(session),
		principalKey: callerKey,
		store,
		onError: (error) => errors.push(error),
	});
}

/** Throws a load's or a reload's failures: a worker whose plugins failed has nothing to test. */
function throwFailed(step: string, failed: readonly { readonly plugin: string; readonly error: unknown }[]): void {
	const [first] = failed;
	if (first === undefined) return;
	throw new Error(`testHarness: the worker's ${step} failed: ${failed.map(({ plugin }) => plugin).join(", ")}`, {
		cause: first.error,
	});
}
