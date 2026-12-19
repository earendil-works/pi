// A harness on a test worker (testing.md, "What runs where: the tiers"): a host at a session's address with the worker's
// principal, on a SQLite store in a file of its own, linked to a server as the session's worker (a sessions server of
// its own, `sessions-server.ts`, with a real session made for it and a stand-in of the environments plugin's
// `MachineProfiles`, `profiles-server.ts`, unless the test gives a server and session), loaded
// as a session's worker loads its plugins: a stand-in of the base's worker facet (`WorkerRuntime` with a real image
// processor, `WorkerBusy`), the harness plugin's worker facet (built as a Pi builds it, unless a test passes it:
// `harness`), a fixture that stands in for the sessions plugin (the holding, with the session's real objects held as
// the worker and live, and the session's settings, set by the test) and a model provider (a kind whose part gives a
// faux provider), and the test's facets. Every holding it publishes holds a stand-in of Pi's seeded code mode, on, as a
// real session's does, unless the test gives code mode things of its own (`CODEMODE_OFF_HELD`: off), and Pi's places
// and things tools, every switch on. `reload` renews a plugin's facet object (its objects restart, as after an
// edit); `stop` closes the worker and keeps its file, which a next world opens (`at`, with the first world's `server`
// and `session`): a worker restart. Built-in plugins' tests use it (the harness's, the sessions', the environments',
// the tools' and the prompt plugins': stand-in held things and settings the test sets); a plugin's part with an agent
// is tested with `testHarness` (`/v1/testing`).

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openNodeSqliteDatabase } from "@earendil-works/chord/sqlite/node";
import {
	type ChordStore,
	type Context,
	contribute,
	createHost,
	defineFacet,
	type Facet,
	type Host,
	type HostError,
	memoryLinkPair,
	obj,
	openStore,
	type P4Principal,
	type PluginFacet,
	plugin,
	Session,
	type SessionId,
	sqliteBackend,
	type ThingKind,
	until,
	Workspace,
	type Writable,
} from "@earendil-works/p4/v1";
import {
	CodemodeKind,
	DEFAULT_MAX_OUTPUT_TOKENS,
	type InputAuthor,
	PlacesToolsKind,
} from "@earendil-works/p4/v1/harness";
import { ModelProviderV2 } from "@earendil-works/p4/v1/providers";
import { callerKey } from "@earendil-works/p4/v1/server";
import { AgentKind } from "@earendil-works/p4/v1/sessions";
import { builtInPlugin, ids, placesTools, pluginFacet } from "@earendil-works/p4/v1/testing";
import { fauxProvider, WorkerBusy, WorkerRuntime } from "@earendil-works/p4/v1/worker";
import {
	type ExactPart,
	type HarnessPart,
	HarnessPlugins,
	type HeldThing,
	HeldThings,
	type Holding,
	type KnownSettings,
	type OpenHarness,
	SessionHarness,
	type SessionObjects,
	SessionSettings,
	thingHarness,
} from "@earendil-works/p4/v1/worker/harness";
import type { Extension } from "@earendil-works/pi-durable";
import { createNodePiImages } from "@earendil-works/pi-durable/images/pi-images/node";
import type { TelemetryContext } from "@earendil-works/pi-telemetry";
import { workerRuntime } from "../src/worker.ts";
import { profilesServer } from "./profiles-server.ts";
import { agentThingOf, type SessionsServer, sessionsServer } from "./sessions-server.ts";

const testNames = plugin("test");

/** Who the tests' inputs are from: a person. */
export const SENDER = { kind: "person", person: ids.person("p1"), name: "Ann" } as const satisfies InputAuthor;

/** The harness plugin's worker facet as a worker loads it, built as a Pi builds it. */
export function harnessFacet(context: Context): Promise<PluginFacet<P4Principal>> {
	return pluginFacet(builtInPlugin("harness"), "worker", context);
}

/** The fixture model-provider kind: its part gives the faux provider for the held thing `provider-1`. */
export const ModelProviderKind = testNames.thing("model-provider", { version: 1, ticks: {}, input: obj({}) });

/** The fixture's faux provider: the model-provider thing `provider-1` gives it, under the thing's id. */
export const FAUX = fauxProvider({
	provider: "provider-1",
	models: [{ id: "m1", input: ["text", "image"] }, { id: "m2" }],
});

/** The model-provider thing giving the faux provider (its id is the provider's name). */
export const PROVIDER_ID = ids.thing("provider-1", ModelProviderV2);

/** The model choice naming the faux provider's model. */
export const CHOICE = { provider: PROVIDER_ID, model: ids.model("m1"), thinking: "off" } as const;

/** The held model provider of the fixture. */
export const PROVIDER = { thing: "provider-1" } as unknown as HeldThing;

/**
 * A stand-in of a code mode thing held with Use (`enabled` its switch, `manage` on): what the harness reads to decide
 * code mode and its part, its reference live and never changing.
 */
export function codemodeHeld(enabled: boolean): HeldThing {
	const ref = {
		state: { value: { kind: "live" } },
		granted: new Set(["read", "use"]),
		enabled: { value: enabled },
		maxOutputTokens: { value: DEFAULT_MAX_OUTPUT_TOKENS },
		disabled: { value: [], watch: async () => ({ value: [], start: () => {}, stop: async () => ({}) }) },
	};
	// A stand-in: the harness reads only these members of the nearest code mode thing.
	return {
		thing: `codemode-${enabled}`,
		kind: CodemodeKind.name,
		depth: 0,
		granted: ref.granted,
		ref,
	} as unknown as HeldThing;
}

/** Pi's seeded code mode as a stand-in: on. */
const CODEMODE_ON_HELD = codemodeHeld(true);

/**
 * Pi's seeded places and things tools as a stand-in, every switch on: what gives `pi__things__workspace`'s tools
 * (`switchedTools`), its reference live and never changing.
 */
const PLACES_HELD = (() => {
	const ref = {
		state: { value: { kind: "live" } },
		granted: new Set(["read", "use"]),
		disabled: { value: [], watch: async () => ({ value: [], start: () => {}, stop: async () => ({}) }) },
	};
	// A stand-in: the part reads only these members of the nearest places and things tools.
	return { thing: "places", kind: PlacesToolsKind.name, depth: 0, granted: ref.granted, ref } as unknown as HeldThing;
})();

/** Code mode switched off, held: a holding with it leaves code mode out. */
export const CODEMODE_OFF_HELD = codemodeHeld(false);

/** What a test publishes as the holding: the held things by slot (the world adds the session's objects). */
export type Held = { readonly things: Holding["things"] };

/** A harness on a test worker, and what the test sets. */
export type HarnessWorld = {
	readonly host: Host<P4Principal>;
	/** The worker's session (a real one on its server). */
	readonly session: SessionId;
	/** The server it is linked to, and the world's own sessions server when it started one (closed with the world). */
	readonly server: Host<P4Principal>;
	readonly sessions: SessionsServer | undefined;
	/**
	 * The session's objects as the holding publishes them, held as the worker (live once the world started); none for a
	 * world with the real sessions plugin's holding (`standIn: false` on a given server: it holds its own).
	 */
	readonly pair: Pick<Holding, "here" | "agent"> | undefined;
	/** The store's SQLite file (a next world opens it with `at`: a restart). */
	readonly path: string;
	/** What the host reported. */
	readonly errors: readonly HostError[];
	/** How often the worker asked to stop (`WorkerRuntime.close`: the runner's idle stop). */
	readonly closes: () => number;
	/** Closes the worker's link to its server (its references go `loading` until a link comes back: `reconnect`). */
	disconnect(): void;
	/** Links the worker to its server again, as a new link (after `disconnect`). */
	reconnect(): void;
	/** Publishes `held` with the session's objects as the holding's value (`undefined`: not ready). */
	hold(held: Held | undefined): void;
	/** Publishes the session's settings (`undefined`: not known yet). */
	settle(settings: SessionSettings | undefined): void;
	/** The open harness, once it is open. */
	harness(context: Context): Promise<OpenHarness>;
	/** Renews plugin `name`'s facet object (or replaces it with `facet`): its objects restart, as after an edit. */
	reload(name: string, context: Context, facet?: Facet<P4Principal>): Promise<void>;
	/** Closes the worker's host and its store, keeping the file. */
	stop(context: Context): Promise<void>;
	/** Stops it (if it still runs) and removes its directory (unless the file was a given one, `at`). */
	close(context: Context): Promise<void>;
};

/** What a world starts with. */
export type WorldOptions = {
	/** The harness plugin's worker facet: its build by default (the harness plugin's own tests pass its module). */
	readonly harness?: PluginFacet<P4Principal>;
	/** More facets, loaded after the harness's. */
	readonly facets?: readonly PluginFacet<P4Principal>[];
	/** Without the sessions plugin's stand-in: nothing gives a holding or settings. */
	readonly standIn?: false;
	readonly holding?: Held;
	readonly settings?: SessionSettings;
	/** The store file of a worker that stopped (a restart); the caller removes it. */
	readonly at?: string;
	/** The worker's idle time (`WorkerRuntime.idleMs`, the runner's), 5 minutes by default. */
	readonly idleMs?: number;
	/** The worker host's telemetry (counted work: the in-memory adapter); none by default. */
	readonly telemetry?: TelemetryContext;
	/**
	 * A server host the worker links to, as its parent (the server's objects are reached over the link), and the session
	 * there the worker is for; without them the world starts a sessions server of its own (its `MachineProfiles` a
	 * stand-in naming no machine's shell, `profiles-server.ts`) and a session in it.
	 */
	readonly server?: Host<P4Principal>;
	readonly session?: SessionId;
	/** Told each time the worker asks to stop (`WorkerRuntime.close`), from the world's start on. */
	readonly onClose?: () => void;
	/** The host's native close deadline (Chord's `closeTimeout`, 30 s by default; a reload's close of Durable is one). */
	readonly closeTimeout?: number;
};

/** A holding of `things` by kind (the world adds the session's objects). */
export const holdingOf = (things: Record<string, readonly HeldThing[]>): Held => ({
	things: new Map(Object.entries(things)),
});

/** Settings choosing `CHOICE` for new top-level conversations, working nowhere. */
export const SETTINGS: KnownSettings = {
	known: true,
	ended: false,
	main: ids.conversation("1"),
	model: CHOICE,
	location: null,
	conversations: new Map(),
};

/** Starts the harness on test worker `s1` with the fixture. */
export async function harnessWorld(context: Context, options: WorldOptions = {}): Promise<HarnessWorld> {
	// The machine part of a test's environments worker facet asks the server's `MachineProfiles`: a stand-in here.
	const own = options.server === undefined ? await sessionsServer(context, [profilesServer()]) : undefined;
	const server = options.server ?? own!.n.host;
	const id = options.session ?? (await own!.session("Test"));
	const dir = await mkdtemp(join(tmpdir(), "p4-harness-"));
	const path = options.at ?? join(dir, "store.sqlite");
	const store: ChordStore = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const errors: HostError[] = [];
	const host = createHost<P4Principal>({
		address: Session({ session: id }),
		principal: { kind: "worker", session: id },
		// Keyed as `src/worker.ts` keys its host (Chord's rule: every host alike): one object per person, shared by
		// their sign-ins.
		principalKey: callerKey,
		store,
		readyTimeout: 5000,
		...(options.telemetry === undefined ? {} : { telemetry: options.telemetry }),
		...(options.closeTimeout === undefined ? {} : { closeTimeout: options.closeTimeout }),
		onError: (error) => errors.push(error),
	});
	let closes = 0;
	const close = (): void => {
		closes++;
		options.onClose?.();
	};
	const runtime = workerRuntime({
		session: id,
		host,
		store,
		dir,
		idleMs: options.idleMs ?? 300_000,
		images: await createNodePiImages({ worker: false }),
		codemode: { worker: undefined },
		close,
	});
	const writables: { holding?: Writable<Holding | undefined>; settings?: Writable<SessionSettings | undefined> } = {};
	/** Each published `Held` with the pair: one `Holding` per `Held` and pair, as the holding keeps an unchanged value. */
	const holdings = new WeakMap<Held, Holding>();
	/** The session's objects the stand-in holds (or the world, without a stand-in), once live. */
	let pair: Pick<Holding, "here" | "agent"> | undefined;
	/** What the test asked to publish last; published once the stand-in's pair is live. */
	let latest = options.holding;
	const holdingFor = (held: Held | undefined): Holding | undefined => {
		if (held === undefined || pair === undefined) return undefined;
		let holding = holdings.get(held);
		if (holding?.here !== pair.here) {
			const things = new Map(held.things);
			if (!things.has(CodemodeKind.name)) things.set(CodemodeKind.name, [CODEMODE_ON_HELD]);
			if (!things.has(PlacesToolsKind.name)) things.set(PlacesToolsKind.name, [PLACES_HELD]);
			holding = { ...pair, things };
			holdings.set(held, holding);
		}
		return holding;
	};
	/** Resolves once the first stand-in's pair is live (it publishes then). */
	const paired = Promise.withResolvers<void>();
	const base = defineFacet((h) => {
		h.serve(WorkerRuntime, { compose: () => runtime });
		h.serve(WorkerBusy, { compose: (table) => table.reduce((sum, { value }) => sum + value, 0) });
	});
	const session = defineFacet((h, self) => {
		thingHarness(
			self,
			ModelProviderKind,
			(things): HarnessPart => ({
				providers: things.some(({ thing }) => thing === FAUX.provider.id) ? [FAUX.provider] : [],
			}),
		);
		if (options.standIn === false) return;
		contribute(h, "test.session", (object) => {
			// Published once the session's objects it holds are live, as the sessions plugin's holding publishes; released
			// when it closes (a reload or its removal: no hand-over).
			const holding = object.writable<Holding | undefined>(undefined);
			writables.holding = holding;
			writables.settings = object.writable(options.settings);
			object.open(
				async (opening) => {
					// The world's start waits for it: a pair that never comes fails the start instead.
					const held = await pairOf(host, server, id, opening).catch((error: unknown) => {
						paired.reject(error);
						throw error;
					});
					pair = held;
					holding.set(holdingFor(latest));
					paired.resolve();
					return held;
				},
				({ here, agent }) => {
					here.release();
					agent.release();
				},
			);
			object.contribute(HeldThings, holding);
			object.contribute(SessionSettings, writables.settings);
		});
	});
	let facets: readonly PluginFacet<P4Principal>[] = [
		{ name: "pi.worker", facet: base },
		options.harness ?? (await harnessFacet(context)),
		{ name: "test.session", facet: session },
		...(options.facets ?? []),
	];
	let stopped: Promise<void> | undefined;
	const stop = (ctx: Context) => {
		stopped ??= host.close(ctx).then(() => store.close(ctx));
		return stopped;
	};
	// As the route links a started worker: the server accepts it as the session's worker, trusted both ways.
	const link = () => {
		const [up, down] = memoryLinkPair();
		host.connect(up, { principal: { kind: "server" }, trusted: true }, context);
		server.accept(down, { principal: { kind: "worker", session: id }, trusted: true }, context);
		return up;
	};
	let up = link();
	try {
		const loaded = await host.load(facets, context);
		if (loaded.failed.length > 0)
			throw new Error("harness world: plugins failed", { cause: loaded.failed[0]!.error });
		// Without a stand-in, a world of its own server holds the pair (a test contributes a holding with it); one with the
		// real holding on a given server holds none (that session may have ended).
		if (options.standIn !== false) await paired.promise;
		else if (options.server === undefined) pair = await pairOf(host, server, id, context);
	} catch (error) {
		// A world that didn't start leaves nothing running: its worker, its store and its own server.
		await stop(context);
		await own?.close();
		throw error;
	}
	return {
		host,
		session: id,
		server,
		sessions: own,
		get pair() {
			return pair;
		},
		path,
		errors,
		closes: () => closes,
		disconnect: () => up.close(),
		reconnect: () => {
			up = link();
		},
		hold: (held) => {
			latest = held;
			writables.holding?.set(holdingFor(held));
		},
		settle: (settings) => writables.settings?.set(settings),
		harness: async (ctx) => {
			const harness = await host.registry(SessionHarness, ctx);
			return (await until(harness, (value) => value !== undefined, ctx))!;
		},
		reload: async (name, ctx, facet) => {
			facets = facets.map((plugin) =>
				plugin.name === name ? { ...plugin, facet: facet ?? { ...plugin.facet } } : plugin,
			);
			const report = await host.reload(facets, ctx);
			if (report.failed.length > 0)
				throw new Error("harness world: reload failed", { cause: report.failed[0]!.error });
		},
		stop,
		close: async (ctx) => {
			try {
				await stop(ctx);
				await rm(dir, { recursive: true, force: true });
			} finally {
				await own?.close();
			}
		},
	};
}

/** The agents' things extension (`pi.harness.things`) as `host`'s `HarnessPlugins` holds it. */
export async function thingsExtension(host: Host<P4Principal>, context: Context): Promise<Extension> {
	// The harness plugin's name for it (`harnessPlugin.id("things")`): its `where` section; the tools are the places and
	// things tools' part's, here as they are made for the worker's session, unguarded.
	const extension = (await host.registry(HarnessPlugins, context)).value.get("pi.harness.things")!.value;
	return { ...extension, tools: placesTools((await host.registry(WorkerRuntime, context)).value.session) };
}

/**
 * Session `session`'s objects, held as its worker on `host` for the host's life: its `Workspace` and its agent thing (the
 * agent kind's thing living in the session, on `server`), once both are live.
 */
export async function pairOf(
	host: Host<P4Principal>,
	server: Host<P4Principal>,
	session: SessionId,
	context: Context,
): Promise<Pick<Holding, "here" | "agent">> {
	const here = host.hold(Workspace, { workspace: session }, context);
	const thing = await agentThingOf(server, session, context);
	// Held where the session's workspace is its id.
	const agent = host.hold(AgentKind.contract, { workspace: session, thing }, context);
	await until(here.state, (state) => state.kind === "live", context);
	await until(agent.state, (state) => state.kind === "live", context);
	return { here, agent };
}

/** The part functions a test kind's facet registers, for the facets the world loads. */
export function partFacet<K extends ThingKind, P>(
	name: string,
	Kind: K,
	part: (things: readonly HeldThing<K>[], objects: SessionObjects) => ExactPart<P>,
): PluginFacet<P4Principal> {
	return { name, facet: defineFacet((_host, self) => thingHarness(self, Kind, part)) };
}
