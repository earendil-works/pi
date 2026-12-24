// `hotSwapProbe` (`/v1/testing`): whether a plugin's retired generations are collected after applies, on the page, the
// server and a session's worker (Chord's Loader D: each facet script evaluated alone, no module map, old generations
// reclaimed by the GC; design §21). The plugins under test are copied and every facet file of theirs that Chord's
// discovery finds ends with a generation token (`generations.ts`); a real server, a session's worker and one page
// document run them. The first load must succeed with every generation 0 alive. Each apply edits the marked facets;
// each host's outcome is its own: the server's and the session worker's reload reports and the page's publication
// (the rollout's steps `server`, `workers`, `web`), and the page client's reports of the plugins it kept on their old
// code (`devtools-heap.ts`). A plugin a host kept is expected on its old generation there, the rejected one counting as
// replaced; every other edited facet on its new one. After the apply the probe waits for a new worker if the runner
// reloaded, and for the page to take the scripts or report a failure; then the page is idle, every host's garbage is
// collected and checked at once against the bar, at most the current and the previous generation: every expected
// generation alive, every generation retired before this apply gone (the one this apply replaced or rejected may live
// until the next apply checks it; one still alive within 5 s of the apply that retired it, sessions' hand-over, is
// collected again until it goes or that passed). A retained one is reported with its retaining path from that host's
// heap snapshot (`heap-snapshot.ts`). A stopped rollout, a host outcome the probe can't place, or an expected
// generation a host doesn't run ends the run at once: it rejects with an Error carrying the report's text. So that
// every run checks something, it applies at least twice, and a removal is followed by one more apply of what is left.
//
// Lanes: `together` edits every marked facet per apply and tours the page between (`tour.ts`); `idle` the same with no
// tour (readers that never render again); `alone` applies one plugin at a time, the others untouched (a kept plugin or
// the base holding a reloaded one's values).

import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setImmediate as nextTurn } from "node:timers/promises";
import type { Context } from "@earendil-works/chord/context";
import { type PersonId, sessionOf, switchedOff, until, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ROOT } from "../../../../install.ts";
import { DESKTOP, type Viewport } from "../browser.ts";
import { FAUX_MODELS } from "../faux-model-provider/contract.ts";
import { owner as machineOwner } from "../identities.ts";
import { type OpenedPage, openPage } from "../open-page.ts";
import { agentModel } from "../test-harness.ts";
import { TEST_MODEL_PROVIDER, testModelProvider } from "../test-model-provider.ts";
import type { TestServer } from "../test-server.ts";
import { thingsStore } from "../things-store.ts";
import { pending, within } from "../waits.ts";
import { DevToolsHeap, type PageFailure } from "./devtools-heap.ts";
import {
	copyBuiltIns,
	copyPlugins,
	type Discovered,
	discover,
	FACET_KINDS,
	type FacetFile,
	type FacetKind,
	markGeneration,
	releaseTokens,
	removeTree,
	type TokenState,
	tokenName,
} from "./generations.ts";
import { nodesByStringProperty, readHeapSnapshot, retainingPaths } from "./heap-snapshot.ts";
import { type HostProbe, pageHost, serverHost, workerHost } from "./hosts.ts";
import { answerText, type HotSwapTarget, idle, type TourWorld, tour } from "./tour.ts";

/** The probe plugin: the map app the tour reads, a session worker's tokens and heap. */
const HOT_SWAP_PROBE = join(ROOT, "src", "api", "v1", "testing", "hot-swap", "plugin");

/** A probe's lane (the file head). */
export type HotSwapLane = "together" | "idle" | "alone";

/** What `hotSwapProbe` takes. */
export type HotSwapProbeOptions = {
	readonly lane: HotSwapLane;
	/** The plugins under test (folders, as `testServer` takes them): copied, every facet of theirs marked. */
	readonly plugins: readonly string[];
	/** The facet kinds marked: all three by default. */
	readonly kinds?: readonly FacetKind[];
	/**
	 * Applies per lane (`alone`: per plugin), at least 2 (the bar lets the previous generation live until the next
	 * apply); 3 by default.
	 */
	readonly applies?: number;
	/** Folder names of `plugins` removed after the applies, applied once more: every generation of theirs must go. */
	readonly remove?: readonly string[];
	/** More places the tour visits (your own things or workspaces), made on the started server. */
	readonly targets?: (server: TestServer, made: HotSwapMade, context: Context) => Promise<readonly HotSwapTarget[]>;
	/** A folder for the report (`report.md`) and the snapshots kept with `keepSnapshots`; none by default. */
	readonly out?: string;
	/** Keep each heap snapshot of a step that retained something (hundreds of MB each); read and removed by default. */
	readonly keepSnapshots?: boolean;
	/** The page's viewport: the desktop's by default. */
	readonly viewport?: Viewport;
};

/**
 * What Pi Roam's own runs take besides (`test/hot-swap-*.test.ts`): the built-in plugins marked too (a copy), marked facets
 * left out (`<plugin>/<kind>`, each with why), a control's change of a facet's source at a generation, the plugins the
 * `alone` lane applies (all marked by default), a look at the page after each step, and where its folders go.
 */
export type HotSwapRunOptions = Omit<HotSwapProbeOptions, "plugins"> & {
	readonly plugins?: readonly string[];
	readonly builtIns?: "marked";
	readonly unmarked?: Readonly<Record<string, string>>;
	readonly edit?: (file: FacetFile, gen: number, source: string) => string;
	readonly alone?: readonly string[];
	readonly afterStep?: (page: OpenedPage, step: string) => Promise<void>;
	/** Where the run makes its folders (copies, the project's folder, snapshots): the system's temporary one by default. */
	readonly temp?: string;
};

/** What the probe made before the page opened: Pi, the project and the session, and the owner. */
export type HotSwapMade = {
	readonly pi: WorkspaceId;
	readonly project: WorkspaceId;
	readonly session: WorkspaceId;
	readonly owner: PersonId;
};

/** A generation alive that should be gone, with what keeps it. */
export type HotSwapRetained = {
	readonly step: string;
	readonly host: HostProbe["name"];
	readonly plugin: string;
	readonly kind: FacetKind;
	readonly gen: number;
	/** The shortest strong path from the heap's root to the generation's token, one hop a line. */
	readonly path: readonly string[];
};

/** What a probe found. */
export type HotSwapReport = {
	readonly retained: readonly HotSwapRetained[];
	/** Each apply's failures (a plugin kept on its old code), `<step>: <where>: <plugin or host>: <error>`. */
	readonly applyFailures: readonly string[];
	/** The marked facets, `<plugin>/<kind>`. */
	readonly marked: readonly string[];
	/** What the tours visited. */
	readonly toured: readonly string[];
	/** The report as Markdown, also written to `<out>/report.md` when `out` was given. */
	readonly text: string;
};

/**
 * Runs the probe in `options.lane` over `options.plugins` and reports what it found; a test asserts `retained` and
 * `applyFailures` empty. Rejects with an Error carrying the report's text when the run can't go on (the file head).
 */
export function hotSwapProbe(options: HotSwapProbeOptions, context: Context): Promise<HotSwapReport> {
	return hotSwapRun(options, context);
}

/** `hotSwapProbe` with Pi Roam's own run options (`HotSwapRunOptions`). */
export async function hotSwapRun(options: HotSwapRunOptions, context: Context): Promise<HotSwapReport> {
	const applies = options.applies ?? 3;
	// The bar keeps the generation an apply replaced until the next apply: only the second apply on checks anything.
	if (!Number.isInteger(applies) || applies < 2) {
		throw new Error(
			`hotSwapProbe: applies is a whole number of at least 2, not ${applies}: the previous generation may live until the next apply, so a run with fewer checks nothing`,
		);
	}
	const ends: (() => Promise<void> | void)[] = [];
	try {
		const setup = await prepare(options, ends, context);
		const world = await openWorld(options, setup, ends, context);
		await walk(options, setup, world, applies, context);
		setup.state.phase = "report";
		return await setup.state.report(options.lane);
	} finally {
		await endAll(ends.reverse());
	}
}

/** What a run prepared before the page opens: its copies and folders, what it marks, removes and applies. */
type Setup = {
	readonly state: ProbeRun;
	readonly files: readonly FacetFile[];
	readonly kinds: readonly FacetKind[];
	readonly pluginsRoot: string;
	readonly copies: readonly string[];
	readonly builtIn: string | undefined;
	readonly folder: string;
	readonly removed: { readonly folders: readonly string[]; readonly plugins: readonly string[] };
	/** The plugins each round of applies edits: every marked one at once, or (`alone`) one at a time. */
	readonly groups: readonly (readonly string[] | undefined)[];
};

/**
 * Copies the plugins (and the built-ins when marked) into the run's folders, discovers and marks generation 0, and
 * resolves what the run removes and applies; each folder made is removed by `ends`.
 */
async function prepare(
	options: HotSwapRunOptions,
	ends: (() => Promise<void> | void)[],
	context: Context,
): Promise<Setup> {
	const run = randomUUID();
	const kinds = options.kinds ?? FACET_KINDS;
	const temp = options.temp ?? tmpdir();
	// Snapshots go to `out`, else to a folder of the run's own.
	const out = options.out;
	if (out !== undefined) await mkdir(out, { recursive: true });
	const snapshots = out ?? (await mkdtemp(join(temp, "pi-roam-hot-swap-snapshots-")));
	if (out === undefined) ends.push(() => removeTree(snapshots));
	const builtIn = options.builtIns === "marked" ? await copyBuiltIns(temp) : undefined;
	if (builtIn !== undefined) ends.push(() => removeTree(builtIn));
	const pluginsRoot = await mkdtemp(join(temp, "pi-roam-hot-swap-plugins-"));
	ends.push(() => removeTree(pluginsRoot));
	const copies = await copyPlugins(options.plugins ?? [], pluginsRoot);
	const discovered: Discovered[] = [await discover(pluginsRoot, kinds, context)];
	if (builtIn !== undefined) discovered.push(await discover(builtIn, kinds, context));
	const files = markedFiles(discovered, options.unmarked ?? {});
	const removed = removedPlugins(discovered[0]!, options.remove ?? []);
	if (removed.plugins.length > 0 && files.every((file) => removed.plugins.includes(file.plugin))) {
		throw new Error("hotSwapProbe: remove takes every marked plugin: no apply is left to check the removal by");
	}
	const folder = await realpath(await mkdtemp(join(temp, "pi-roam-hot-swap-folder-")));
	ends.push(() => removeTree(folder));
	const groups =
		options.lane === "alone"
			? (options.alone ?? [...new Set(files.map((file) => file.plugin))]).map((plugin) => [plugin])
			: [undefined];
	if (groups.length === 0)
		throw new Error(
			"hotSwapProbe: the alone lane names no plugin to apply: a run that applies nothing proves nothing",
		);
	for (const group of groups) {
		if (group !== undefined && !files.some((file) => group.includes(file.plugin))) {
			throw new Error(`hotSwapProbe: no marked facet of ${group.join(", ")} to apply`);
		}
	}
	const state = new ProbeRun(run, files, options.edit, { snapshots, report: out }, options.keepSnapshots === true);
	ends.push(() => releaseTokens(run));
	await state.mark(files, 0);
	return { state, files, kinds, pluginsRoot, copies, builtIn, folder, removed, groups };
}

/** The opened world: the page, its heap session, the hosts read, what the probe made, the tour's places. */
type OpenedWorld = { readonly page: OpenedPage; readonly heap: DevToolsHeap; readonly tour: TourWorld };

/**
 * Opens the server and the page on the copies, the hosts read (the page, the server, the session's worker), checks the
 * first load ran every generation 0, and marks the one document the run keeps.
 */
async function openWorld(
	options: HotSwapRunOptions,
	setup: Setup,
	ends: (() => Promise<void> | void)[],
	context: Context,
): Promise<OpenedWorld> {
	const { state, kinds } = setup;
	// One agent turn per tour: the first, and one after each apply unless the lane is idle.
	const tours = 1 + (options.lane === "idle" ? 0 : (options.applies ?? 3) * setup.groups.length);
	let made: HotSwapMade | undefined;
	const page = await openPage(
		{
			plugins: [TEST_MODEL_PROVIDER, HOT_SWAP_PROBE, ...setup.copies],
			...(setup.builtIn === undefined ? {} : { builtIn: setup.builtIn }),
			viewport: options.viewport ?? DESKTOP,
			as: async (server, ctx) => {
				await enableMarked(server, setup.files, ctx);
				made = await makeWorld(server, setup.folder, tours, ctx);
				return { kind: "person", person: made.owner, name: "Anna" };
			},
		},
		context,
	);
	ends.push(() => page.close(context));
	// A stopped DevTools Runtime.evaluate alone says neither which host check nor which tour it was.
	ends.push(pending(() => `hot swap: ${state.phase}`).settle);
	const world = made!;
	const heap = await DevToolsHeap.open(page.browser);
	ends.push(() => heap.close());
	// The sign-in page loads no plugins: the session's app page does. From here on one document.
	await page.open(`/w/${world.pi}/${world.project}/${world.session}?app=pi.coding.app`);
	const hosts: HostProbe[] = [pageHost(page, heap, state.run)];
	if (kinds.includes("server")) hosts.push(serverHost(state.run));
	if (kinds.includes("worker"))
		hosts.push(await workerHost(page.server.host, sessionOf(world.session), state.run, context));
	state.connect(hosts, sessionOf(world.session));
	await state.firstLoad(page, heap);
	await page.browser.evaluate("void (window.__hotSwapDocument = true)");
	const tourWorld: TourWorld = {
		page,
		session: [world.pi, world.project, world.session],
		targets: [
			{ path: `/w/${world.pi}/p/${world.owner}` },
			...((await options.targets?.(page.server, world, context)) ?? []),
		],
	};
	return { page, heap, tour: tourWorld };
}

/** A marked plugin can ship off. Turn it on before the worker and page start: firstLoad expects every marked facet. */
async function enableMarked(server: TestServer, files: readonly FacetFile[], context: Context): Promise<void> {
	const { plugins } = (await server.host.registry(ServerRuntime, context)).value;
	// The probe marks by Chord name; a switch takes the manifest name, once per plugin.
	const marked = new Set(files.map((file) => file.plugin));
	const off = plugins
		.rows()
		.all.flatMap((row) =>
			marked.has(row.plugin) && switchedOff(row.switch) && row.manifest !== null ? [row.manifest.name] : [],
		);
	if (off.length === 0) return;
	const answer = await plugins.change({ kind: "switch", request: { plugins: off, on: true } }, context);
	if (answer.kind !== "delivered")
		throw new Error(`hotSwapProbe: could not turn on ${off.join(", ")}: ${JSON.stringify(answer)}`);
}

/** Tours, then the lane's applies (each checked, the page toured after unless idle), then the removals. */
async function walk(
	options: HotSwapRunOptions,
	setup: Setup,
	world: OpenedWorld,
	applies: number,
	context: Context,
): Promise<void> {
	const { state, files } = setup;
	const { page, heap } = world;
	const tourOnce = async () => {
		state.turns++;
		state.phase = `tour ${state.turns}`;
		state.toured.push(...(await tour(world.tour, state.turns, (where) => state.sameDocument(page, where))));
	};
	await tourOnce();
	await options.afterStep?.(page, "first load");
	for (const group of setup.groups) {
		const edited = group === undefined ? files : files.filter((file) => group.includes(file.plugin));
		for (let apply = 1; apply <= applies; apply++) {
			const step = `${group === undefined ? "" : `${group.join(",")} `}apply ${apply}`;
			await state.apply(edited, step, page, heap, context);
			await state.check(step, page);
			await options.afterStep?.(page, step);
			if (options.lane !== "idle") await tourOnce();
		}
	}
	if (setup.removed.folders.length > 0) {
		for (const name of setup.removed.folders)
			await rm(join(setup.pluginsRoot, name), { recursive: true, force: true });
		state.remove(setup.removed.plugins);
		await state.apply([], "removal", page, heap, context);
		await state.check("removal", page);
		await options.afterStep?.(page, "removal");
		// What the removal retired may live until the next apply: one more, of what is left, checks it.
		const left = files.filter((file) => !setup.removed.plugins.includes(file.plugin));
		await state.apply(left, "after the removal", page, heap, context);
		await state.check("after the removal", page);
		await options.afterStep?.(page, "after the removal");
	}
	await state.sameDocument(page, "the end");
}

/** Runs each end, all of them whatever one throws; throws the first failure once all ran. */
async function endAll(ends: readonly (() => Promise<void> | void)[]): Promise<void> {
	let first: { readonly error: unknown } | undefined;
	for (const end of ends) {
		try {
			await end();
		} catch (error) {
			first ??= { error };
		}
	}
	if (first !== undefined) throw first.error;
}

/**
 * The facets to mark: every discovered one but `unmarked`'s, each of which must name a discovered facet. Throws when
 * none is left: a run that marks nothing proves nothing.
 */
function markedFiles(discovered: readonly Discovered[], unmarked: Readonly<Record<string, string>>): FacetFile[] {
	const all = discovered.flatMap((each) => each.facets);
	const unknown = Object.keys(unmarked).filter((key) => !all.some((file) => keyOf(file) === key));
	if (unknown.length > 0) throw new Error(`hotSwapProbe: unmarked names no discovered facet: ${unknown.join(", ")}`);
	const files = all.filter((file) => unmarked[keyOf(file)] === undefined);
	if (files.length === 0) throw new Error("hotSwapProbe: no facet to mark: the plugins have none Chord discovers");
	return files;
}

/** The folders `remove` names, each a copied folder (an unknown one throws), and the plugins discovered in them. */
function removedPlugins(
	copied: Discovered,
	remove: readonly string[],
): { readonly folders: readonly string[]; readonly plugins: readonly string[] } {
	const unknown = remove.filter((name) => !copied.folders.has(name));
	if (unknown.length > 0) throw new Error(`hotSwapProbe: remove names no plugin folder: ${unknown.join(", ")}`);
	return { folders: remove, plugins: remove.flatMap((name) => copied.folders.get(name)!) };
}

/**
 * Makes the probe's world on `server`: a project on `folder`, its session with the faux model (an answer for each of
 * `tours` turns), the owner.
 */
async function makeWorld(server: TestServer, folder: string, tours: number, context: Context): Promise<HotSwapMade> {
	return server.host.root(async (ctx) => {
		const store = await thingsStore(server.host, ctx);
		const one = await ctx.get(OneThing, { kind: ThisDevice.name });
		const device = await until(one.thing, (thing) => thing !== "", within("This device", ctx));
		const owner = (await machineOwner(server, ctx)).person;
		const by = { kind: "person", person: owner } as const;
		const project = await store.makeWorkspace(
			{ kind: Project.name, workspace: store.pi, name: "webshop", input: { folder }, by },
			ctx,
		);
		const location = { kind: "folder", location: { machine: device, folder } } as const;
		const session = await store.makeWorkspace(
			{ kind: SessionWorkspace.name, workspace: project, name: "Deploy fix", input: { location }, by },
			ctx,
		);
		const script = Array.from({ length: tours }, (_, turn) => answerText(turn + 1));
		const provider = await testModelProvider(
			server,
			{ workspace: store.pi, by: { ...by, name: "Anna" }, script },
			ctx,
		);
		await agentModel(server, sessionOf(session), { provider, model: FAUX_MODELS[0]!.id, thinking: "off" }, ctx);
		return { pi: store.pi, project, session, owner };
	}, context);
}

/** What one host's apply came to: a failure of the whole host, and the plugins it kept on their old code, with why. */
type Outcome = { readonly whole: string | undefined; readonly plugins: ReadonlyMap<string, string> };

/** No failure on a host. */
const CLEAN: Outcome = { whole: undefined, plugins: new Map() };

/**
 * How long a generation may stay alive after the apply that retired it resolved: sessions' worker keeps a reloaded
 * generation's references that long (`HAND_OVER_MS` in plugins/sessions/holding.ts), so calls under way through them
 * finish. A retired generation alive past it is retained.
 */
const HAND_OVER_MS = 5000;

/** One probe run's state: the generations each marked facet should run, what was found, the hosts. */
class ProbeRun {
	/** This run's id, in every token it writes. */
	readonly run: string;
	readonly #files: readonly FacetFile[];
	readonly #edit: HotSwapRunOptions["edit"];
	/** Where snapshots are written, and the report when the run was given a folder for it. */
	readonly #out: { readonly snapshots: string; readonly report: string | undefined };
	/** Whether the snapshots stay once read. */
	readonly #keep: boolean;
	/** The generation each marked facet runs now (`<plugin>/<kind>`), as its host showed it. */
	readonly #current = new Map<string, number>();
	/** The generation last written into each marked facet: an apply writes the next. */
	readonly #written = new Map<string, number>();
	/** Each edited facet's source as the run found it (`edit` changes that, never its own earlier change). */
	readonly #originals = new Map<string, string>();
	/** The plugins removed: none of their generations may live. */
	readonly #removed = new Set<string>();
	/** The applies so far: the first load is 0, each apply (a removal's too) one more. */
	#step = 0;
	/**
	 * When each generation that stopped being expected did (`<plugin>/<kind>#<gen>` → the apply that replaced, rejected
	 * or removed it): the bar lets it live until the next apply's check.
	 */
	readonly #retiredAt = new Map<string, number>();
	/** When each apply resolved (`performance.now()`, by its number): a generation it retired may live the hand-over. */
	readonly #appliedAt = new Map<number, number>();
	/** The failures recorded, by step, host and plugin (`#failed`): each once. */
	readonly #recorded = new Set<string>();
	/** What a stopped run could not place, for its report. */
	readonly #notAdopted: string[] = [];
	#snapshots = 0;
	/** The hosts read, once the world is open (`connect`). */
	#hosts: readonly HostProbe[] = [];
	/** The session whose worker is read: the workers step's host of that name is the worker's. */
	#session: string | undefined;
	/** The phase under way, read only on a timeout. */
	phase = "opening the page";
	turns = 0;
	readonly toured: string[] = [];
	readonly retained: HotSwapRetained[] = [];
	readonly applyFailures: string[] = [];
	readonly steps: string[] = [];

	constructor(
		run: string,
		files: readonly FacetFile[],
		edit: HotSwapRunOptions["edit"],
		out: { readonly snapshots: string; readonly report: string | undefined },
		keep: boolean,
	) {
		this.run = run;
		this.#files = files;
		this.#edit = edit;
		this.#out = out;
		this.#keep = keep;
	}

	/** Takes the opened world's hosts and the session whose worker is read. */
	connect(hosts: readonly HostProbe[], session: string): void {
		this.#hosts = hosts;
		this.#session = session;
	}

	/** Writes generation `gen` into `files`, through the control's `edit` when given. */
	async mark(files: readonly FacetFile[], gen: number): Promise<void> {
		const edit = this.#edit;
		if (edit !== undefined) {
			for (const file of files) {
				if (!this.#originals.has(file.path)) this.#originals.set(file.path, await readFile(file.path, "utf8"));
			}
		}
		await markGeneration(
			files,
			gen,
			this.run,
			edit === undefined ? undefined : (file) => edit(file, gen, this.#originals.get(file.path)!),
		);
		for (const file of files) this.#written.set(keyOf(file), gen);
	}

	/** Records `plugins` removed: their every generation must go. */
	remove(plugins: readonly string[]): void {
		for (const plugin of plugins) this.#removed.add(plugin);
		// Retired by the removal's apply, the next one.
		for (const file of this.#files) {
			if (!plugins.includes(file.plugin)) continue;
			const key = keyOf(file);
			this.#retiredAt.set(`${key}#${this.#current.get(key)}`, this.#step + 1);
		}
	}

	/**
	 * The first load: every host runs every generation 0, with no failure on the server or reported by the page's client
	 * (a plugin left out at load has no old code to keep); else the run ends.
	 */
	async firstLoad(page: OpenedPage, heap: DevToolsHeap): Promise<void> {
		const expected = new Map(this.#files.map((file) => [keyOf(file), 0]));
		for (const host of this.#hosts) {
			this.phase = `first load: ${host.name} generations`;
			const wanted = this.#wanted(host);
			let states = await host.peek();
			while (host.kind === "web" && heap.heard === 0 && !wanted.every((file) => runs(states, file, 0))) {
				await nextTurn();
				states = await host.peek();
			}
			const failures = host.kind === "web" ? await heap.failures(0) : [];
			const lost = wanted.filter((file) => !runs(states, file, 0)).map((file) => `${host.name} ${keyOf(file)}#0`);
			if (failures.length > 0 || lost.length > 0) {
				this.#failed("first load", "page", outcomeOf(failures));
				return this.#stop("first load", lost);
			}
		}
		if (page.server.errors.length > 0) {
			this.applyFailures.push(...page.server.errors.map((error) => `first load: server: ${String(error)}`));
			return this.#stop("first load", []);
		}
		for (const [key, gen] of expected) this.#current.set(key, gen);
		this.phase = "first load: baseline collection";
		await idle(page, this.phase);
		// The baseline proven too: every generation 0 still alive once garbage was collected.
		for (const host of this.#hosts) await this.#alive("first load", host, await host.tokens());
	}

	/**
	 * Edits `files` to their next generation and applies; a stopped rollout, or a host outcome the probe can't place,
	 * ends the run. Then every host must run each facet's expected generation: the new one, or the old one where that
	 * host kept the plugin for a reported failure (`#adopt`); then the page is idle.
	 */
	async apply(
		files: readonly FacetFile[],
		step: string,
		page: OpenedPage,
		heap: DevToolsHeap,
		context: Context,
	): Promise<void> {
		this.phase = step;
		this.#step++;
		const next = new Map<string, number>();
		for (const file of files) next.set(keyOf(file), (this.#written.get(keyOf(file)) ?? 0) + 1);
		for (const file of files) await this.mark([file], next.get(keyOf(file))!);
		const heard = heap.heard;
		const pid = this.#hosts.find((host) => host.kind === "worker")?.pid;
		const before = pid?.value;
		const result = await page.server.apply(context);
		let runnerReloaded = false;
		const outcomes = new Map<HostProbe["name"], Outcome>();
		for (const { name, hosts } of result.steps) {
			for (const host of hosts) {
				const probe = this.#hostOf(name, host.host);
				if (probe === undefined) {
					this.applyFailures.push(
						`${step}: ${name} ${host.host}: an outcome the probe can't place (${host.kind})`,
					);
					return this.#stop(step, []);
				}
				if (probe === "server" && host.kind === "reloaded" && host.report.plugins.changed.includes("runner"))
					runnerReloaded = true;
				const outcome: Outcome =
					host.kind === "reloaded"
						? {
								whole: undefined,
								plugins: new Map(host.report.failed.map(({ plugin, error }) => [plugin, String(error)])),
							}
						: { whole: host.kind === "failed" ? String(host.error) : host.kind, plugins: new Map() };
				this.#failed(step, probe, outcome);
				outcomes.set(probe, outcome);
			}
		}
		if (result.stopped !== undefined) {
			this.applyFailures.push(
				`${step}: the rollout stopped at ${result.stopped.step}: ${String(result.stopped.error)}`,
			);
			return this.#stop(step, []);
		}
		// The old runner stops its workers. The hold can still read live just before that link closes: wait for
		// the replacement worker itself before asking for its tokens.
		if (runnerReloaded && pid !== undefined)
			await until(pid, (now) => now !== before, within("the new worker's pid", context));
		for (const host of this.#hosts) {
			this.phase = `${step}: ${host.name} adopting generations`;
			const client = await this.#adopt(step, host, files, next, outcomes.get(host.name) ?? CLEAN, heap, heard);
			this.#failed(step, host.name, client);
		}
		this.phase = `${step}: applied`;
		await idle(page, this.phase);
		this.#appliedAt.set(this.#step, performance.now());
	}

	/**
	 * Records every failure of `outcome` on `host`: its whole host once, else each plugin it kept, whatever was edited;
	 * one entry per step, host and plugin however many reports name it (the page's publication and its client both may).
	 */
	#failed(step: string, host: HostProbe["name"], outcome: Outcome): void {
		const record = (what: string, why: string) => {
			const key = `${step}\u0000${host}\u0000${what}`;
			if (this.#recorded.has(key)) return;
			this.#recorded.add(key);
			this.applyFailures.push(`${step}: ${host}: ${what}: ${why}`);
		};
		if (outcome.whole !== undefined) record("the whole host", outcome.whole);
		for (const [plugin, why] of outcome.plugins) record(plugin, why);
	}

	/**
	 * Takes `host`'s expected generations of `edited` (`next`, or the current one where `outcome` or the page client's
	 * reports since `heard` say the host kept the plugin) and checks the host runs every marked facet's expected one,
	 * reading its tokens without collecting. The page is waited for until it runs them or its client reported a failure;
	 * any other host already runs what it will. Answers what the page's client reported (none on another host).
	 */
	async #adopt(
		step: string,
		host: HostProbe,
		edited: readonly FacetFile[],
		next: ReadonlyMap<string, number>,
		outcome: Outcome,
		heap: DevToolsHeap,
		heard: number,
	): Promise<Outcome> {
		const wanted = this.#wanted(host);
		const ofHost = edited.filter((file) => file.kind === host.kind && !this.#removed.has(file.plugin));
		const expected = (kept: (plugin: string) => string | undefined) =>
			new Map(
				wanted.map((file) => {
					const key = keyOf(file);
					const edits = ofHost.includes(file);
					return [key, edits && kept(file.plugin) === undefined ? next.get(key)! : (this.#current.get(key) ?? 0)];
				}),
			);
		const keptBy = (client: Outcome) => (plugin: string) =>
			outcome.whole ?? outcome.plugins.get(plugin) ?? client.whole ?? client.plugins.get(plugin);
		let client = CLEAN;
		let states = await host.peek();
		if (host.kind === "web") {
			for (;;) {
				client = outcomeOf(await heap.failures(heard));
				const want = expected(keptBy(client));
				if (wanted.every((file) => runs(states, file, want.get(keyOf(file))))) break;
				if (heap.heard > heard) {
					// The client reported: what it reports is all it will; read once more after its reload settled.
					states = await host.peek();
					break;
				}
				await nextTurn();
				states = await host.peek();
			}
		}
		const want = expected(keptBy(client));
		const lost = wanted
			.filter((file) => !runs(states, file, want.get(keyOf(file))))
			.map((file) => `${host.name} ${keyOf(file)}#${want.get(keyOf(file))}`);
		if (lost.length > 0) return this.#stop(step, lost);
		for (const [key, gen] of want) {
			const before = this.#current.get(key);
			// Replaced now: it may live until the next apply's check.
			if (before !== undefined && before !== gen) this.#retiredAt.set(`${key}#${before}`, this.#step);
			this.#current.set(key, gen);
		}
		// Rejected now (a host kept the plugin on its old code): the same.
		for (const file of ofHost) {
			const key = keyOf(file);
			if (want.get(key) !== next.get(key)) this.#retiredAt.set(`${key}#${next.get(key)}`, this.#step);
		}
		return client;
	}

	/** Ends the run unless `host` runs, in `states` (read after collecting), every marked facet's current generation. */
	async #alive(step: string, host: HostProbe, states: readonly TokenState[]): Promise<void> {
		const lost = this.#wanted(host)
			.filter((file) => !runs(states, file, this.#current.get(keyOf(file))))
			.map((file) => `${host.name} ${keyOf(file)}#${this.#current.get(keyOf(file))}, gone after collecting`);
		if (lost.length > 0) return this.#stop(step, lost);
	}

	/** The marked facets `host` evaluates, its removed plugins' left out. */
	#wanted(host: HostProbe): FacetFile[] {
		return this.#files.filter((file) => file.kind === host.kind && !this.#removed.has(file.plugin));
	}

	/**
	 * The host a rollout step's host is: Pi Roam's steps are `server` (the server), `workers` (a worker, by its session) and
	 * `web` (the page's scripts, published); `undefined` for any other (another session's worker, an unknown step).
	 */
	#hostOf(step: string, host: string): HostProbe["name"] | undefined {
		if (step === "server" && host === "server") return "server";
		if (step === "workers" && host === this.#session) return "worker";
		if (step === "web" && host === "web") return "page";
		return undefined;
	}

	/** Ends the run: `lost` names what a host doesn't run; rejects with the report's text. */
	async #stop(step: string, lost: readonly string[]): Promise<never> {
		this.#notAdopted.push(...lost.map((each) => `${step}: ${each}`));
		throw new Error(`hotSwapProbe: ${step}: the run can't go on\n\n${await this.text("stopped")}`);
	}

	/**
	 * Checks every host at once (garbage collected) against the bar, at most the current and the previous generation:
	 * each current generation alive, and every generation retired before this apply gone (the one this apply replaced
	 * or rejected may live until the next). One still alive within the hand-over bound of its retirement is read again
	 * (collected) until it is gone or the bound passed, then once more after the page settled; only then it is
	 * retained. Every host's tokens are read first; then, for each host that retained something, one snapshot and one
	 * walk for all of them.
	 */
	async check(step: string, page: OpenedPage): Promise<void> {
		this.phase = `${step}: collection`;
		await idle(page, this.phase);
		let readings = await this.#due(this.#hosts);
		// Collection proves something only while what must live does: every expected generation alive after it.
		for (const { host, states } of readings) await this.#alive(step, host, states);
		readings = readings.filter(({ due }) => due.length > 0);
		while (readings.some(({ due }) => due.some((state) => performance.now() < this.#handedOverUntil(state)))) {
			await nextTurn();
			readings = (await this.#due(readings.map(({ host }) => host))).filter(({ due }) => due.length > 0);
		}
		if (readings.length > 0) {
			this.phase = `${step}: final collection`;
			await idle(page, this.phase);
			readings = await this.#due(readings.map(({ host }) => host));
		}
		const found: string[] = [];
		for (const { host, due } of readings) {
			if (due.length === 0) continue;
			this.phase = `${step}: ${host.name} retaining paths`;
			const paths = await this.#paths(host, due);
			due.forEach((state, index) => {
				const path = paths[index] ?? ["(no strong path)"];
				this.retained.push({ step, host: host.name, plugin: state.plugin, kind: state.kind, gen: state.gen, path });
				found.push(`${host.name} ${state.plugin}/${state.kind}#${state.gen}`);
			});
		}
		this.steps.push(
			`${step}: ${found.length === 0 ? "every generation retired before it collected" : found.join(", ")}`,
		);
	}

	/** Each of `hosts`' tokens, garbage collected, with those alive that the bar wants gone (`due`). */
	async #due(
		hosts: readonly HostProbe[],
	): Promise<{ readonly host: HostProbe; readonly states: TokenState[]; readonly due: TokenState[] }[]> {
		const readings = [];
		for (const host of hosts) {
			const states = await host.tokens();
			const due = states.filter((state) => state.alive && !this.#isCurrent(state) && this.#retiredBefore(state));
			readings.push({ host, states, due });
		}
		return readings;
	}

	/** Until when `state`'s generation may still be handed over: the hand-over bound after the apply that retired it. */
	#handedOverUntil(state: TokenState): number {
		const retired = this.#retiredAt.get(`${state.plugin}/${state.kind}#${state.gen}`) ?? 0;
		return (this.#appliedAt.get(retired) ?? 0) + HAND_OVER_MS;
	}

	/** Throws unless the page is the document the run started in (a load would start every generation over). */
	async sameDocument(page: OpenedPage, where: string): Promise<void> {
		if (!(await page.browser.evaluate<boolean>("window.__hotSwapDocument === true"))) {
			throw new Error(`hotSwapProbe: the page loaded a new document (at ${where}): the run proves nothing`);
		}
	}

	/** Writes the report and answers it. */
	async report(lane: HotSwapLane): Promise<HotSwapReport> {
		const text = await this.text(lane);
		return {
			retained: this.retained,
			applyFailures: this.applyFailures,
			marked: this.#files.map(keyOf),
			toured: this.toured,
			text,
		};
	}

	/** The report's Markdown, written to `<out>/report.md` when the run has a folder for it. */
	async text(title: string): Promise<string> {
		const list = (items: readonly string[]) => (items.length === 0 ? ["none"] : items.map((each) => `- ${each}`));
		const text = [
			`# Hot swap, ${title}: ${this.#files.length} marked facets`,
			"",
			"The bar: at most the current and the previous generation. After apply k every generation up to k - 2 is gone on",
			"every host; the one apply k replaced may live until apply k + 1.",
			"",
			"## Steps",
			...list(this.steps),
			"",
			"## Retained",
			...(this.retained.length === 0
				? ["none"]
				: this.retained.flatMap((each) => [
						`### ${each.step}: ${each.host} ${each.plugin}/${each.kind}#${each.gen}`,
						"",
						...each.path.map((hop) => `    ${hop}`),
						"",
					])),
			"",
			"## Not running what they should",
			...list(this.#notAdopted),
			"",
			"## Apply failures",
			...list(this.applyFailures),
			"",
			"## Toured",
			...list(this.toured),
			"",
		].join("\n");
		if (this.#out.report !== undefined) await writeFile(join(this.#out.report, "report.md"), text);
		return text;
	}

	/** The retaining path of each of `retired` in `host`'s heap, from one snapshot read once (removed unless kept). */
	async #paths(host: HostProbe, retired: readonly TokenState[]): Promise<(readonly string[] | undefined)[]> {
		const snapshot = join(this.#out.snapshots, `${host.name}-${++this.#snapshots}.heapsnapshot`);
		try {
			await host.snapshot(snapshot);
			const graph = await readHeapSnapshot(snapshot);
			const tokens = nodesByStringProperty(graph, "hsTokenName");
			const nodes = retired.map((state) => tokens.get(tokenName(this.run, state.plugin, state.kind, state.gen)));
			const known = nodes.filter((node) => node !== undefined);
			const paths = retainingPaths(graph, known);
			return nodes.map((node) => {
				if (node === undefined) return undefined;
				return paths[known.indexOf(node)]?.map((hop) => `--${hop.edge}--> ${hop.node}`);
			});
		} finally {
			if (!this.#keep) await rm(snapshot, { force: true });
		}
	}

	/** Whether `state`'s generation stopped being expected before this apply: the bar wants it gone. */
	#retiredBefore(state: TokenState): boolean {
		return (this.#retiredAt.get(`${state.plugin}/${state.kind}#${state.gen}`) ?? 0) < this.#step;
	}

	#isCurrent(state: TokenState): boolean {
		if (this.#removed.has(state.plugin)) return false;
		return state.gen === (this.#current.get(`${state.plugin}/${state.kind}`) ?? 0);
	}
}

/** A marked facet's key, `<plugin>/<kind>`. */
function keyOf(file: FacetFile): string {
	return `${file.plugin}/${file.kind}`;
}

/** Whether `states` has `file`'s generation `gen` alive. */
function runs(states: readonly TokenState[], file: FacetFile, gen: number | undefined): boolean {
	return states.some(
		(state) => state.plugin === file.plugin && state.kind === file.kind && state.gen === gen && state.alive,
	);
}

/** The page client's failures as an outcome: an update that failed is the whole page's. */
function outcomeOf(failures: readonly PageFailure[]): Outcome {
	if (failures.length === 0) return CLEAN;
	let whole: string | undefined;
	const plugins = new Map<string, string>();
	for (const failure of failures) {
		if (failure.kind === "update") whole ??= failure.error;
		else for (const { plugin, error } of failure.failed) plugins.set(plugin, error);
	}
	return { whole, plugins };
}
