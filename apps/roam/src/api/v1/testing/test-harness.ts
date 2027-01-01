// One session's harness for a plugin's tests (`testHarness`, `/v1/testing`): the plugin's harness part run with an
// agent on a faux model. The worker is a host in the test's process, linked to the test server's host as the route
// links a session's worker. Everything on the server is real; only the session's settings and the model are fixtures.
//
// The agent works in a real session made for it, so the holding holds the session's objects as in production. The
// server starts no worker of its own for it: a new session has no work for the start pass, and a worker starts only
// when something routes to it, which the fixture's linked worker answers.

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
import type { FauxResponseStep } from "@earendil-works/pi-ai";
import { ProviderDoc } from "@earendil-works/pi-durable";
import { createNodePiImages } from "@earendil-works/pi-durable/images/pi-images/node";
import {
	BACKGROUND_CONTEXT,
	type PiRoamPrincipal,
	type Provider,
	type RegistryValue,
	Session,
	type SessionId,
	sessionOf,
	type ThingId,
	until,
	uuidv7,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { conversationKey, type Location } from "@earendil-works/pi-roam/v1/harness";
import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { callerKey, makeWorkspace, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	fauxProvider,
	type Message,
	ROOT_CONVERSATION_ID,
	type SettledSubmissionRecord,
} from "@earendil-works/pi-roam/v1/worker";
import {
	type HeldThing,
	HeldThings,
	type Holding,
	type KnownSettings,
	type OpenHarness,
	SessionHarness,
	SessionSettings,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import harnessWorker from "../../../../plugins/harness/worker.ts";
import { serveHolding } from "../../../../plugins/sessions/holding.ts";
import { sessionMentionWorker } from "../../../../plugins/sessions/session-expansion.ts";
import { serveSettings } from "../../../../plugins/sessions/settings.ts";
import { AgentStore } from "../../../../plugins/sessions/store.ts";
import { sessionTools } from "../../../../plugins/sessions/tools.ts";
import { SERVER, workerPrincipal } from "../../../app.ts";
import { openPrivateStore, privateDirectory } from "../../../files.ts";
import { IDLE_MS } from "../../../server.ts";
import { WORKER_MODULES, workerCoreFacet, workerRuntime } from "../../../worker.ts";
import { serveConversations } from "./conversations.ts";
import { FAUX_MODELS, FauxModelProvider } from "./faux-model-provider/contract.ts";
import { scripted } from "./faux-model-provider/worker.ts";
import { owner } from "./identities.ts";
import type { PagePerson } from "./open-page.ts";
import { builtInPlugin } from "./plugin-facet.ts";
import { TEST_MODEL_PROVIDER, testModelProvider } from "./test-model-provider.ts";
import type { TestServer } from "./test-server.ts";

/** What a test harness starts with. */
export type TestHarnessOptions = {
	/**
	 * The plugins under test whose worker facets the worker loads: their directories (a relative one from the working
	 * directory), each a plugin's folder or a repository (every plugin of it), among the test server's `plugins`.
	 */
	readonly plugins: readonly string[];
	/**
	 * Where the worker's settings come from: the fixture (the default: the faux model, `location` or none, no
	 * conversation's own choices), or the session's agent thing (`"agent thing"`: its main conversation and each
	 * conversation's own choices, as the sessions plugin follows them; its model set to the faux model at the setup).
	 */
	readonly settings?: "fixture" | "agent thing";
	/**
	 * Where the session works (its start location, and the fixture's settings' `location`): its conversations' location,
	 * the environment of `env` parts. None by default: the agent works nowhere.
	 */
	readonly location?: Location;
};

/** One tool result as the model got it: the tool's name, whether it is an error, its text. */
export type ToolResultText = { readonly tool: string; readonly isError: boolean; readonly text: string };

/** One session's worker in the test's process, linked to a test server, with a faux model the test drives. */
export type TestHarness = {
	/** The worker's session: its id is the agent's workspace's. */
	readonly session: SessionId;
	/**
	 * Where the agent is present: the session's workspace, a real session right below Pi made for it. What it is given
	 * here, the worker holds (a thing made here: its own agents are Editors of their session).
	 */
	readonly workspace: WorkspaceId;
	/** The current worker's host. A restart makes a new one. */
	readonly host: Host<PiRoamPrincipal>;
	/** What the worker hosts reported, the current one's and the earlier ones' (a restart's). */
	readonly errors: readonly HostError[];
	/**
	 * Waits until the current worker holds `thing` as `until` wants it (a thing made in the workspace reaches the
	 * holding a moment later; a grant changed on the server too); its held entry, as its kind's part gets it.
	 */
	held(thing: ThingId, until: (held: HeldThing) => boolean, context: Context): Promise<HeldThing>;
	/**
	 * Sets the model's next answers, in order (pi-ai's faux steps: `fauxAssistantMessage`, ...); each request takes
	 * one.
	 */
	respond(steps: readonly FauxResponseStep[]): void;
	/** The current worker's open harness, once it is open. */
	harness(context: Context): Promise<OpenHarness>;
	/**
	 * Submits `text` from the machine's owner to the main conversation, as a person's input (it waits until what the
	 * agent holds is applied and the parts are ready), then waits on the current worker until its run settled: the
	 * submission's record. A restart while it waits rejects it; the submission goes on in the next worker (wait for it
	 * there by its id: `(await h.harness(ctx)).durable.submission(id, ctx)`).
	 */
	ask(text: string, context: Context): Promise<SettledSubmissionRecord>;
	/**
	 * The tool results of the latest request of Durable's root conversation (the main one unless a test moves A's
	 * `main`) as the model received it (after the plugins' `beforeRequest` hooks), in order; none before the first.
	 */
	results(): readonly ToolResultText[];
	/**
	 * The prompt sections of the root conversation's latest request as the model received it (its system messages
	 * replayed), by key: a part's own and the harness's (`codemode`, `senders`), each as sent (a tagged one inside
	 * `<key>…</key>`); none before the first request.
	 */
	sections(): ReadonlyMap<string, string>;
	/**
	 * Ships the test server's current worker scripts of the plugins under test to the worker, as an apply's workers step
	 * does (after `apply` built an edit): their objects restart on the new code.
	 */
	reload(context: Context): Promise<void>;
	/**
	 * Stops the worker (its host, then its store, as its process's exit) and starts the next one on the same store with
	 * the server's current scripts: Durable resumes the work under way. One asked while another runs joins it. Refused
	 * once the harness closes.
	 */
	restart(context: Context): Promise<void>;
	/**
	 * Stops the worker (after a restart under way, the worker it starts) and removes its directory; once (a second call
	 * waits for the first).
	 */
	close(context: Context): Promise<void>;
};

/**
 * Starts session work for the plugins in `options.plugins` on `server` (a `testServer` loading them and
 * `TEST_MODEL_PROVIDER`): a real session right below Pi and a test model provider thing in it, and the
 * session's worker in this process. Rejects, leaving no worker and no directory, when a plugin is not among the
 * server's, the worker's load fails or `context` is cancelled during the setup.
 */
export async function testHarness(
	server: Pick<TestServer, "host">,
	options: TestHarnessOptions,
	context: Context,
): Promise<TestHarness> {
	const runtime = await server.host.registry(ServerRuntime, context);
	const dirs = new Set(await Promise.all(options.plugins.map((plugin) => realpath(resolve(plugin)))));
	const provided = await realpath(TEST_MODEL_PROVIDER);
	const first = await shippedScripts(runtime.value, dirs, provided, context);
	if (!first.provided) throw new Error("testHarness: the test server has no TEST_MODEL_PROVIDER among its plugins");
	const mentions = await realpath(builtInPlugin("mentions"));
	const by = await owner(server, context);
	const location = options.location ?? null;
	const place = await agentPlace(server, by, location, context);
	const provider = await testModelProvider(server, { workspace: place.workspace, by }, context);
	const model = recordingModel(provider);
	const settings: SessionSettings = {
		known: true,
		ended: false,
		main: conversationKey(ROOT_CONVERSATION_ID),
		model: { provider, model: FAUX_MODELS[0]!.id, thinking: "off" },
		location,
		conversations: new Map(),
	};
	const dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-test-harness-")));
	const errors: HostError[] = [];
	const followed = options.settings === "agent thing";
	if (followed) await agentModel(server, place.session, settings.model!, context);
	const at = {
		server: server.host,
		session: place.session,
		dir,
		errors,
		fixture: fixtureFacet(model, followed ? "followed" : settings, {
			mentions: first.scripts.some(({ plugin }) => plugin.dir === mentions),
		}),
	};
	// The directory is the setup's until it succeeds: a failure (a cancellation too) leaves nothing behind.
	let started: Worker | undefined;
	try {
		await privateDirectory(dir);
		started = await startWorker(at, first.scripts, context);
		model.main = await mainSession(started, context);
	} catch (error) {
		return abandon(started, dir, error, BACKGROUND_CONTEXT);
	}
	let worker = started;
	const author = { kind: "person", person: by.person, name: by.name } as const;
	const opened = (ctx: Context) => openOf(worker, ctx);
	let restarting: Promise<void> | undefined;
	let closing: Promise<void> | undefined;
	return {
		session: place.session,
		workspace: place.workspace,
		get host() {
			return worker.host;
		},
		errors,
		held: async (thing, done, ctx) => {
			const holds = (holding: Holding | undefined | null) => {
				const entry = heldOf(holding, thing);
				return entry !== undefined && done(entry);
			};
			return heldOf(await until(await worker.host.registry(HeldThings, ctx), holds, ctx), thing)!;
		},
		respond: (steps) => model.faux.setResponses([...steps]),
		harness: opened,
		ask: async (text, ctx) => {
			const harness = await opened(ctx);
			// A fresh id, as a composer's: a test's own submit can never take this input's place.
			const id = await harness.submit(undefined, { text, requestId: uuidv7(), author }, ctx);
			return (await harness.durable.submission(id, ctx))!.wait(ctx);
		},
		results: () => toolResults(model.last),
		sections: () => promptSections(model.last),
		reload: async (ctx) => {
			const { scripts } = await shippedScripts(runtime.value, dirs, provided, ctx);
			throwFailed("reload", (await worker.plugins.reload(worker.host, scripts, ctx)).failed);
		},
		restart: (ctx) => {
			if (closing !== undefined) return Promise.reject(new Error("testHarness: restarted after its close"));
			// A restart asked while one runs joins it: one next worker, the one close stops. A later one runs again.
			restarting ??= (async () => {
				await worker.stop(ctx);
				worker = await startWorker(at, (await shippedScripts(runtime.value, dirs, provided, ctx)).scripts, ctx);
			})().finally(() => {
				restarting = undefined;
			});
			return restarting;
		},
		close: (ctx) => {
			// A restart under way finishes first (its failure is its caller's): its worker is the one to stop.
			closing ??= (async () => {
				await restarting?.catch(() => {});
				await worker.stop(ctx);
			})().finally(() => rm(dir, { recursive: true, force: true }));
			return closing;
		},
	};
}

/**
 * Releases what a failed setup acquired, under `cleanup` (a context no caller cancels, so a cancelled setup still
 * closes its store): stops `worker`, if it started, then removes `dir` whatever the stop did; rejects with the setup's
 * `error`, or with both when the stop failed too.
 */
async function abandon(worker: Worker | undefined, dir: string, error: unknown, cleanup: Context): Promise<never> {
	try {
		await worker?.stop(cleanup);
	} catch (closed) {
		throw new AggregateError([error, closed], "testHarness: a failed start's close failed too");
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
	throw error;
}

/**
 * Makes the agent's place on `server`: a session right below Pi, made by `by` (the machine's owner) with no model of
 * its own (the fixture's settings choose the faux model) and `location` as its start folder (`null`: a scratch folder on
 * This device, as a session's make takes it); its workspace and its id.
 */
function agentPlace(
	server: Pick<TestServer, "host">,
	by: PagePerson,
	location: Location | null,
	context: Context,
): Promise<{ readonly workspace: WorkspaceId; readonly session: SessionId }> {
	return server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const author = { kind: "person", person: by.person } as const;
		const pi = await things.pi({}, ctx);
		const { workspace } = await makeWorkspace(
			things,
			SessionWorkspace,
			{
				workspace: pi,
				name: "Agent",
				input: { model: null, location: location === null ? null : { kind: "folder", location } },
				by: author,
			},
			ctx,
		);
		const session = sessionOf(workspace);
		return { workspace, session };
	}, context);
}

/**
 * The scripts `runtime` ships now of the plugins in `dirs` (a plugin's folder, or a repository: every plugin of it the
 * server loads), and whether it ships the plugin at `provided` (the test model provider), from one read of the set; a
 * directory that is none of them (no plugin or repository the server loads) is refused.
 */
async function shippedScripts(
	runtime: ServerRuntime,
	dirs: ReadonlySet<string>,
	provided: string,
	context: Context,
): Promise<{ readonly scripts: readonly PluginScript[]; readonly provided: boolean }> {
	const scripts: PluginScript[] = [];
	const missing = new Set(dirs);
	let found = false;
	for (const script of await runtime.workerScripts(context)) {
		if (script.plugin.dir === provided) found = true;
		const named = [script.plugin.dir, script.plugin.repo].filter((dir) => dirs.has(dir));
		if (named.length === 0) continue;
		scripts.push(script);
		for (const dir of named) missing.delete(dir);
	}
	if (missing.size > 0) throw new Error(`testHarness: the test server loads no plugin at ${[...missing].join(", ")}`);
	return { scripts, provided: found };
}

/**
 * The faux model under the test model provider thing's id (the harness's provider name), with the test model
 * provider's fixed image and classifier answers (`scripted`'s), and the main conversation's latest request as the model
 * received it: only the latest is kept (it carries the whole context), and only once the
 * main conversation's provider session (`main`) is known.
 */
type RecordingModel = {
	readonly faux: ReturnType<typeof fauxProvider>;
	readonly provider: Provider;
	readonly thing: ProviderId;
	main: string | undefined;
	last: readonly Message[];
};

/** The faux model of the test model provider thing `thing` (see `RecordingModel`). */
function recordingModel(thing: ProviderId): RecordingModel {
	const faux = fauxProvider({
		provider: thing,
		// The definitions are plain JSON, so their `input` is text to TypeScript: the two kinds pi-ai's models take.
		models: FAUX_MODELS.map(({ id, reasoning, input }) => ({ id, reasoning, input: input as ("text" | "image")[] })),
	});
	const { generateImages, classify } = scripted();
	const model: RecordingModel = {
		faux,
		thing,
		main: undefined,
		last: [],
		provider: {
			...faux.provider,
			generateImages,
			classify,
			streamSimple: (request, context, options) => {
				if (options?.sessionId !== undefined && options.sessionId === model.main) model.last = context.messages;
				return faux.provider.streamSimple(request, context, options);
			},
		},
	};
	return model;
}

/**
 * The provider session id of `worker`'s root conversation (its requests carry it; it stays across restarts): the
 * recorded requests are the root's (the main one unless a test moves A's `main`).
 */
async function mainSession(worker: Worker, context: Context): Promise<string> {
	const root = await (await openOf(worker, context)).durable.root(context);
	return root.commit(async (tx) => (await tx.doc(ProviderDoc, root.id)).sessionId, context);
}

/** `messages`' tool results, in order, each as text. */
function toolResults(messages: readonly Message[]): readonly ToolResultText[] {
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
}

/** The prompt sections `messages` give: their system messages replayed in order (`null` removes a section). */
function promptSections(messages: readonly Message[]): ReadonlyMap<string, string> {
	const shown = new Map<string, string>();
	for (const message of messages) {
		if (message.role !== "system") continue;
		for (const [key, value] of Object.entries(message.sections ?? {})) {
			if (value === null) shown.delete(key);
			else shown.set(key, value);
		}
	}
	return shown;
}

/** `thing`'s entry in `holding`: in its kind's list, else the first list holding it (an interface-wide part's). */
function heldOf(holding: Holding | undefined | null, thing: ThingId): HeldThing | undefined {
	let other: HeldThing | undefined;
	for (const [slot, list] of holding?.things ?? []) {
		const entry = list.find((held) => held.thing === thing);
		if (entry === undefined) continue;
		if (slot === entry.kind) return entry;
		other ??= entry;
	}
	return other;
}

/** Chooses `model` for session `session` on its agent thing, as the server's store writes a choice. */
export async function agentModel(
	server: Pick<TestServer, "host">,
	session: SessionId,
	model: NonNullable<KnownSettings["model"]>,
	context: Context,
): Promise<void> {
	const store = await server.host.get(AgentStore, {}, context);
	const [row] = (await store.agents.ofSession.page({ session }, 1, context)).items;
	await store.setModel({ agentThing: row!.agentThing, model }, context);
}

/**
 * The fixture on the worker: the sessions plugin's holding (the agent's things, held as the worker), what it does to
 * conversations for other plugins (`Conversations`), its tools, its mention type when the worker loads the mentions plugin (`beside.mentions`), the session's settings (the fixture's, or
 * followed from the agent thing as the sessions plugin follows them), and the test model provider's part giving the
 * faux provider while its thing is held.
 */
function fixtureFacet(
	model: RecordingModel,
	settings: SessionSettings | "followed",
	beside: { readonly mentions: boolean },
): Facet<PiRoamPrincipal> {
	const providers = [model.provider];
	return defineFacet<PiRoamPrincipal>((host, self) => {
		serveHolding(host);
		serveConversations(host);
		// The sessions plugin's kinds' tools and its mention type, as its worker facet gives them (the fixture stands in
		// for that facet). In a Pi the mentions plugin always runs beside it; here only when the test loads it: a
		// contribution to a registry nothing serves is reported (`registry_undeclared`) as the worker's error.
		sessionTools(host);
		if (beside.mentions) sessionMentionWorker(self);
		if (settings === "followed") serveSettings(host);
		else self.contribute(SessionSettings, settings);
		thingHarness(self, FauxModelProvider, (things) =>
			things.some(({ thing }) => thing === model.thing) ? { providers } : {},
		);
	});
}

/** One worker: its host, its plugins' runtime, its open harness (live), and its stop (host, then store; once). */
type Worker = {
	readonly host: Host<PiRoamPrincipal>;
	readonly plugins: PluginRuntime;
	readonly harness: RegistryValue<OpenHarness | undefined>;
	stop(context: Context): Promise<void>;
};

/** `worker`'s open harness, once it is open. */
async function openOf(worker: Worker, context: Context): Promise<OpenHarness> {
	return (await until(worker.harness, (value) => value !== undefined, context))!;
}

/**
 * Starts session `session`'s worker on the store in `dir` (a stopped worker's, or a new one), linked to `server` as the
 * session's worker, loaded with the base's facet, the things and harness plugins', the fixture and `scripts`; its
 * host's errors go to `errors`. A failure after the store opened stops what it acquired, then rejects.
 */
async function startWorker(
	at: {
		readonly server: Host<PiRoamPrincipal>;
		readonly session: SessionId;
		readonly dir: string;
		readonly fixture: Facet<PiRoamPrincipal>;
		readonly errors: HostError[];
	},
	scripts: readonly PluginScript[],
	context: Context,
): Promise<Worker> {
	const { server, session, dir, fixture, errors } = at;
	const store: ChordStore = await openPrivateStore(join(dir, "store.sqlite"), context);
	const host = createHost<PiRoamPrincipal>({
		address: Session({ session }),
		principal: workerPrincipal(session),
		principalKey: callerKey,
		store,
		onError: (error) => errors.push(error),
	});
	let stopped: Promise<void> | undefined;
	// As a worker's process exits: its host (its link with it), then its store, which settles the queued commits.
	const stop = (ctx: Context) => {
		stopped ??= host.close(ctx).finally(() => store.close(ctx));
		return stopped;
	};
	try {
		const runtime = workerRuntime({
			session,
			host,
			store,
			dir,
			idleMs: IDLE_MS,
			images: await createNodePiImages({ worker: false }),
			// From source and from an install's compiled API alike, pi-codemode finds its own worker file.
			codemode: { worker: undefined },
			// A worker that stops itself (its end) exits: here its host and store close, under a context no caller
			// cancels. A failed close rejects the stop the test awaits next (its restart or close).
			close: () => void stop(BACKGROUND_CONTEXT).catch(() => {}),
		});
		// As the route links a started worker: trusted both ways, the server taking it as the session's worker.
		const [up, down] = memoryLinkPair();
		host.connect(up, { principal: SERVER, trusted: true }, context);
		server.accept(down, { principal: workerPrincipal(session), trusted: true }, context);
		const plugins = createPluginRuntime();
		const report = await plugins.load(
			host,
			{
				kind: "worker",
				core: [
					{ name: "pi.worker", facet: workerCoreFacet(runtime) },
					{ name: "pi.harness", facet: harnessWorker },
					{ name: "pi.test-harness", facet: fixture },
				],
				scripts,
				modules: WORKER_MODULES,
			},
			context,
		);
		throwFailed("load", report.failed);
		return { host, plugins, harness: await host.registry(SessionHarness, context), stop };
	} catch (error) {
		// Under a context no caller cancels: a cancelled start still closes what it opened.
		await stop(BACKGROUND_CONTEXT).catch((closed: unknown) => {
			throw new AggregateError([error, closed], "testHarness: a failed start's close failed too");
		});
		throw error;
	}
}

/** Throws a load's or a reload's failures: a worker whose plugins failed has nothing to test. */
function throwFailed(step: string, failed: readonly { readonly plugin: string; readonly error: unknown }[]): void {
	const [first] = failed;
	if (first === undefined) return;
	throw new Error(`testHarness: the worker's ${step} failed: ${failed.map(({ plugin }) => plugin).join(", ")}`, {
		cause: first.error,
	});
}
