// The server the web, terminal, React and reload tests run against: Chord's components wired as an app wires them (a
// host with its store, HTTP, the plugins component, the client surfaces) in a temporary data directory and plugins
// root, with the tests' API (Chord's surface as `@test/app/v1`) and a sign-in of its own. Its project workers are hosts
// in this process over memory links, started by the first hold of their address, each with its own store and plugin
// runtime: how an app runs its worker processes is the app's.

import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEachTest } from "../../../../vitest.support-hooks.ts";
import { type Context, BACKGROUND_CONTEXT as context, withCancel } from "../../src/context/index.ts";
import { type Address, hostKind, str } from "../../src/contracts/index.ts";
import { createHost, defineFacet, type Host, type HostOptions, type PluginFacet } from "../../src/host/index.ts";
import * as chord from "../../src/index.ts";
import { memoryLinkPair } from "../../src/link/index.ts";
import {
	Authenticators,
	cookie,
	createHttp,
	Http,
	type HttpComponent,
	type HttpRequest,
	readCookie,
} from "../../src/node/http/index.ts";
import {
	type AppliedChanges,
	createPluginRuntime,
	createPlugins,
	type HostPackages,
	type PluginRuntime,
	type Plugins,
	type RolloutStep,
} from "../../src/node/plugins/index.ts";
import {
	type TuiSurface,
	type TuiSurfaceOptions,
	tuiSurface,
	WEB_PREFIX,
	type WebRoutesOptions,
	type WebSurface,
	type WebSurfaceOptions,
	webSurface,
} from "../../src/node/surfaces/index.ts";
import { openNodeSqliteDatabase } from "../../src/sqlite/node.ts";
import { openStore, type Store, sqliteBackend } from "../../src/store/index.ts";
import { themeChoiceFacet, themesFacet, translationsFacet } from "../../src/surfaces/index.ts";
import { localeChoiceFacet } from "../../src/surfaces/locale-choice.ts";
import { type TelemetryIngestTarget, telemetryIngestFacet } from "../../src/telemetry-ingest/index.ts";
import { settleFileEvents, writeFiles, writePlugin } from "./plugins/support.ts";

/** The principals of these tests. */
export type TestPrincipal =
	| { readonly kind: "server" }
	| { readonly kind: "owner" }
	| { readonly kind: "worker"; readonly key: string };

/** The tests' worker kind: a project by id. */
export const Project = hostKind("project", { id: str() });

const Server = hostKind("server");
const SERVER = { kind: "server" } as const;
const OWNER = { kind: "owner" } as const;

/** The tests' API modules for the Node kinds. */
const API: HostPackages = { "@test/app/v1": chord, "@test/app/v1/server": { Http } };

const made: string[] = [];

afterEachTest(async () => {
	for (const dir of made.splice(0)) await rm(dir, { recursive: true, force: true });
});

/** A temporary directory removed after the test. */
export async function tempDir(): Promise<string> {
	const dir = await mkdtemp(join(tmpdir(), "chord-app-"));
	made.push(dir);
	return dir;
}

/** What a test app takes; everything has a default. */
export type TestAppOptions = {
	/** The data and plugins directories of an app that ran before: temporary ones by default. */
	readonly dataDir?: string;
	readonly root?: string;
	/** Plugins (directory name to files) written into the root first. */
	readonly plugins?: Readonly<Record<string, Readonly<Record<string, string>>>>;
	/** A free port by default. */
	readonly port?: number;
	/** The web surface; its plugins share the page's React. */
	readonly web?: Pick<WebSurfaceOptions, "entry" | "conditions"> & Omit<WebRoutesOptions, "routes">;
	/** The terminal surface. */
	readonly tui?: Pick<TuiSurfaceOptions, "entry" | "conditions">;
	/** Whether the server routes `Project` to workers. */
	readonly withWorkers?: boolean;
	/** The timeouts of the server's and the workers' hosts. */
	readonly timeouts?: Pick<HostOptions, "closeTimeout" | "readyTimeout" | "reloadDrainTimeout">;
	/** Where every host records its telemetry, and the server takes the pages'. */
	readonly telemetry?: NonNullable<HostOptions["telemetry"]> & TelemetryIngestTarget;
};

/** A started test app, its directories and port, and what its components reported. */
export type TestApp = {
	readonly app: RunningApp;
	readonly errors: readonly unknown[];
	readonly dataDir: string;
	readonly root: string;
	readonly port: number;
};

/** Starts a test app, its base bundles built and its startup's file events delivered. */
export async function testApp(options: TestAppOptions = {}): Promise<TestApp> {
	const base = await tempDir();
	const dataDir = options.dataDir ?? join(base, "data");
	const root = options.root ?? join(base, "plugins");
	await mkdir(dataDir, { recursive: true });
	await writeFiles(root, { ".keep": "" });
	for (const [dir, files] of Object.entries(options.plugins ?? {})) await writePlugin(root, dir, files);
	await settleFileEvents();
	const errors: unknown[] = [];
	const app = await RunningApp.start(options, dataDir, root, (error) => errors.push(error));
	await settleFileEvents();
	return { app, errors, dataDir, root, port: app.port };
}

/** The headers of a client signed in as the owner. */
export const OWNER_HEADERS = { authorization: `Bearer ${tokenOf(OWNER)}` } as const;

/** The running server: its host and components, and the hands a test needs on them. */
export class RunningApp {
	readonly host: Host<TestPrincipal>;
	readonly plugins: Plugins;
	readonly port: number;
	/** A file holding the owner's token: what a terminal launcher signs in with. */
	readonly ownerTokenFile: string;
	readonly #parts: Parts;

	private constructor(parts: Parts, port: number, ownerTokenFile: string) {
		this.#parts = parts;
		this.host = parts.host;
		this.plugins = parts.plugins;
		this.port = port;
		this.ownerTokenFile = ownerTokenFile;
	}

	static async start(
		options: TestAppOptions,
		dataDir: string,
		root: string,
		onError: (error: unknown) => void,
	): Promise<RunningApp> {
		const { telemetry, timeouts } = options;
		const store = await openAt(join(dataDir, "server.sqlite"));
		const host = createHost<TestPrincipal>({
			address: Server(),
			principal: SERVER,
			store,
			telemetry,
			...timeouts,
			onError,
		});
		const http = createHttp(
			host,
			{ listen: { host: "127.0.0.1", port: options.port ?? 0 }, links: { path: "/chord" }, telemetry, onError },
			context,
		);
		const node = { platform: "node", hostPackages: Object.keys(API) } as const;
		const plugins = createPlugins(
			{
				roots: [{ path: root, required: true }],
				api: { name: "@test/app", versions: ["v1"] },
				kinds: {
					server: node,
					worker: node,
					tui: { platform: "node", hostPackages: ["@test/app/v1", "@test/app/v1/tui"] },
					web: {
						platform: "browser",
						hostPackages: ["@test/app/v1", "@test/app/v1/web", "react", "react/jsx-runtime"],
					},
				},
				publicPath: `${WEB_PREFIX}assets/`,
				onError,
			},
			context,
		);
		// The surfaces' builds end at the close, their children killed.
		const own = withCancel(context);
		const web = options.web && webSurface<TestPrincipal>({ ...options.web, plugins }, own.context);
		const tui = options.tui && tuiSurface<TestPrincipal>({ ...options.tui, plugins }, own.context);
		const workers =
			options.withWorkers === true ? new ProjectWorkers(host, plugins, dataDir, options, onError) : undefined;
		const parts: Parts = { host, http, plugins, store, web, tui, workers, stop: () => own.cancel() };
		try {
			await plugins.load(host, { kind: "server", core: coreOf(host, parts, telemetry), modules: API }, context);
			const { port } = await http.listening(context);
			for (const [surface, entry] of [
				[web, options.web?.entry],
				[tui, options.tui?.entry],
			] as const) {
				const built = await surface?.build();
				if (built?.kind === "failed") throw built.error;
				// What `plugins.state.base` compares: an edit of the base code is named there.
				if (built !== undefined && entry !== undefined) await plugins.watchBase(built.inputs);
			}
			const ownerTokenFile = join(dataDir, "owner-token");
			await writeFile(ownerTokenFile, tokenOf(OWNER), { mode: 0o600 });
			return new RunningApp(parts, port, ownerTokenFile);
		} catch (error) {
			await closeAll(parts);
			throw error;
		}
	}

	/** The web surface's base bundle hash. */
	get web(): { readonly base: string } {
		return { base: baseOf(this.#parts.web) };
	}

	/** The terminal surface's. */
	get tui(): { readonly base: string } {
		return { base: baseOf(this.#parts.tui) };
	}

	/** A link signing a browser in as the owner, then opening the page. */
	ownerLink(): string {
		return `http://127.0.0.1:${this.port}${SIGN_IN_PATH}`;
	}

	/** Builds what changed and rolls it out: the server, the running workers, then the clients. */
	applyChanges(context: Context): Promise<AppliedChanges> {
		const { plugins, host, workers, web, tui } = this.#parts;
		const steps = [plugins.step("server", host), workers?.step(), web?.step("web"), tui?.step("tui")];
		return plugins.apply(
			steps.filter((step) => step !== undefined),
			context,
		);
	}

	/** Closes everything; a second call waits for the first. */
	async close(_context: Context): Promise<void> {
		this.#closing ??= closeAll(this.#parts);
		await this.#closing;
	}

	#closing: Promise<void> | undefined;
}

/** What a running app is made of. */
type Parts = {
	readonly host: Host<TestPrincipal>;
	readonly http: HttpComponent<TestPrincipal>;
	readonly plugins: Plugins;
	readonly store: Store;
	readonly web: WebSurface<TestPrincipal> | undefined;
	readonly tui: TuiSurface<TestPrincipal> | undefined;
	readonly workers: ProjectWorkers | undefined;
	/** Ends the surfaces' builds under way. */
	readonly stop: () => void;
};

/** Closes `parts`: HTTP first (it drains the requests the host's close would seal), the store after its hosts. */
async function closeAll(parts: Parts): Promise<void> {
	parts.stop();
	await parts.http.close(context);
	await parts.workers?.close();
	await parts.host.close(context);
	await parts.store.close(context);
	parts.plugins.close();
}

/** The store in the file at `path`. */
async function openAt(path: string): Promise<Store> {
	return openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
}

/** `surface`'s base hash: the app starts only once it was built. */
function baseOf(surface: WebSurface<TestPrincipal> | TuiSurface<TestPrincipal> | undefined): string {
	if (surface?.built?.kind !== "built") throw new Error("the test app has no such surface");
	return surface.built.base;
}

/** The server's core facets. */
function coreOf(
	host: Host<TestPrincipal>,
	{ http, web, tui }: Parts,
	telemetry: TestAppOptions["telemetry"],
): PluginFacet<TestPrincipal>[] {
	const core: PluginFacet<TestPrincipal>[] = [
		{ name: "chord.http", facet: http.facet },
		{ name: "test.sign-in", facet: SIGN_IN },
		{ name: "chord.themes", facet: themesFacet() },
		{ name: "chord.themes.choice", facet: themeChoiceFacet() },
		{ name: "chord.translations", facet: translationsFacet() },
		{ name: "chord.locale.choice", facet: localeChoiceFacet() },
	];
	if (web !== undefined) core.push({ name: "chord.web", facet: web.facet });
	if (tui !== undefined) core.push({ name: "chord.tui", facet: tui.facet });
	if (telemetry !== undefined) {
		const facet = telemetryIngestFacet<TestPrincipal>({
			target: telemetry,
			admit: () => true,
			// The workers record to the store themselves: they run in this process.
			workerHost: () => undefined,
			principalAttributes: (principal) => host.principalAttributes(principal, context),
		});
		core.push({ name: "chord.telemetry", facet });
	}
	return core;
}

/** The tests' sign-in: a token is its principal. It lives as long as a test, on loopback. */
function tokenOf(principal: TestPrincipal): string {
	return Buffer.from(JSON.stringify(principal)).toString("base64url");
}

const COOKIE = "test-sign-in";
const COOKIE_SECRET = "test";
const SIGN_IN_PATH = "/test/sign-in";

/** The code a terminal pairs with, and the secret it polls with. */
const PAIRING = { code: "TEST-CODE", poll: "test-poll" } as const;

/** Signs requests in by bearer token or cookie, a browser at `SIGN_IN_PATH`, and a terminal by pairing (approved by the owner). */
const SIGN_IN = defineFacet<TestPrincipal>((_host, self) => {
	let approved = false;
	self.contribute(Authenticators, (request) => {
		const bearer = /^Bearer (\S+)$/.exec(request.headers.get("authorization") ?? "")?.[1];
		const token = bearer ?? readCookie(request, COOKIE, COOKIE_SECRET);
		return token === undefined
			? undefined
			: (JSON.parse(Buffer.from(token, "base64url").toString()) as TestPrincipal);
	});
	self.contribute(Http, {
		routes: {
			[`GET ${SIGN_IN_PATH}`]: {
				public: true,
				handler: async (request: HttpRequest) => ({
					kind: "redirect",
					to: "/",
					headers: { "Set-Cookie": cookie(COOKIE, tokenOf(OWNER), { secret: COOKIE_SECRET, request }) },
				}),
			},
			"POST /_chord/pair": { public: true, handler: async () => ({ kind: "json", value: PAIRING }) },
			"POST /_chord/pair/poll": {
				public: true,
				handler: async () => ({
					kind: "json",
					value: approved ? { status: "approved", token: tokenOf(OWNER) } : { status: "pending", token: null },
				}),
			},
			[`POST /_chord/pair/${PAIRING.code}`]: async () => {
				approved = true;
				return { kind: "json", value: "approved" };
			},
		},
	});
});

/** A project's worker: its host, plugin runtime and store. */
type Worker = { readonly host: Host<TestPrincipal>; readonly runtime: PluginRuntime; readonly store: Store };

/** The app's project workers, by address key: each started by the first hold of its address, on the current set. */
class ProjectWorkers {
	readonly #plugins: Plugins;
	readonly #dataDir: string;
	readonly #options: TestAppOptions;
	readonly #onError: (error: unknown) => void;
	readonly #running = new Map<string, Promise<Worker>>();

	constructor(
		host: Host<TestPrincipal>,
		plugins: Plugins,
		dataDir: string,
		options: TestAppOptions,
		onError: (error: unknown) => void,
	) {
		this.#plugins = plugins;
		this.#dataDir = dataDir;
		this.#options = options;
		this.#onError = onError;
		host.route(
			Project,
			{
				authorize: () => true,
				resolve: async (address) => {
					const [up, down] = memoryLinkPair();
					const worker = this.#running.get(address.key) ?? this.#start(address);
					this.#running.set(address.key, worker);
					(await worker).host.connect(down, { principal: SERVER, trusted: true }, context);
					return { link: up, principal: { kind: "worker", key: address.key }, trusted: true };
				},
			},
			context,
		);
	}

	async #start(address: Address): Promise<Worker> {
		const store = await openAt(join(this.#dataDir, `${address.key.replace("|", "-")}.sqlite`));
		const { telemetry, timeouts } = this.#options;
		const host = createHost<TestPrincipal>({
			address,
			principal: { kind: "worker", key: address.key },
			store,
			telemetry,
			...timeouts,
			onError: this.#onError,
		});
		const runtime = createPluginRuntime();
		const scripts = await this.#plugins.scripts("worker", context);
		await runtime.load(host, { kind: "worker", core: [], scripts, modules: API }, context);
		return { host, runtime, store };
	}

	/** The rollout step reloading the running workers with their kind's whole set. */
	step(): RolloutStep {
		return {
			name: "project",
			kinds: ["worker"],
			reload: async (_built, context) => {
				const scripts = this.#plugins.current("worker") ?? [];
				const hosts = await Promise.all(
					[...this.#running].map(async ([key, started]) => {
						const { host, runtime } = await started;
						return { kind: "reloaded", host: key, report: await runtime.reload(host, scripts, context) } as const;
					}),
				);
				return { hosts };
			},
		};
	}

	async close(): Promise<void> {
		for (const started of this.#running.values()) {
			const { host, store } = await started;
			await host.close(context);
			await store.close(context);
		}
	}
}
