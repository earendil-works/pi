// `hotSwapProbe` (`/v1/testing`): whether a plugin's retired generations are collected after applies, on the page, the
// server and a session's worker (Chord's Loader D: each facet script evaluated alone, no module map, old generations
// reclaimed by the GC; design §21). The plugins under test are copied and every facet file of theirs that Chord's
// discovery finds ends with a generation token (`generations.ts`); a real server, a session's worker and one page
// document run them. The first load must succeed with every generation 0 alive. Each apply edits the marked facets;
// the server and the workers run the new code once the apply resolves, the page once it took the published scripts
// (or failed: a page error, which keeps the plugin on its old code there); then the page is idle, every host's garbage
// is collected and checked at once: every current generation alive, every replaced or removed one gone. A retained one
// is reported with its retaining path from that host's heap snapshot (`heap-snapshot.ts`). A stopped rollout, or a
// generation a host neither runs nor keeps for a reported failure, ends the run at once, rejecting with the report.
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
import { type PersonId, sessionOf, until, type WorkspaceId } from "@earendil-works/p4/v1";
import { Project } from "@earendil-works/p4/v1/coding";
import { ThisDevice } from "@earendil-works/p4/v1/environments";
import { OneThing } from "@earendil-works/p4/v1/server";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { ROOT } from "../../../../install.ts";
import { DESKTOP, type Viewport } from "../browser.ts";
import { FAUX_MODELS } from "../faux-model-provider/contract.ts";
import { owner as machineOwner } from "../identities.ts";
import { type OpenedPage, openPage } from "../open-page.ts";
import { agentModel } from "../test-harness.ts";
import { TEST_MODEL_PROVIDER, testModelProvider } from "../test-model-provider.ts";
import type { TestServer } from "../test-server.ts";
import { thingsStore } from "../things-store.ts";
import { within } from "../waits.ts";
import { DevToolsHeap } from "./devtools-heap.ts";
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
import { answerText, type HotSwapTarget, idle, tour } from "./tour.ts";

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
	/** Applies per lane (`alone`: per plugin); 3 by default (two retired generations and the current one). */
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
 * What p4's own runs take besides (`test/hot-swap-*.test.ts`): the built-in plugins marked too (a copy), marked facets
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
	/** Where the run makes its folders (copies, the project's folder, snapshots): the system's temporary folder by default. */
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
	/** Current generations a host does not run (neither the new one nor, after a reported failure, the old one). */
	readonly notAdopted: readonly string[];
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
 * Runs the probe in `options.lane` over `options.plugins` and reports what it found; a test asserts `retained`,
 * `notAdopted` and `applyFailures` empty. Rejects, with the report, when the run cannot go on (see the file head).
 */
export function hotSwapProbe(options: HotSwapProbeOptions, context: Context): Promise<HotSwapReport> {
	return hotSwapRun(options, context);
}

/** `hotSwapProbe` with p4's own run options (`HotSwapRunOptions`). */
export async function hotSwapRun(options: HotSwapRunOptions, context: Context): Promise<HotSwapReport> {
	const run = randomUUID();
	const kinds = options.kinds ?? FACET_KINDS;
	const ends: (() => Promise<void> | void)[] = [];
	const temp = options.temp ?? tmpdir();
	try {
		// Snapshots go to `out`, else to a folder of the run's own, removed at its end.
		const out = options.out;
		if (out !== undefined) await mkdir(out, { recursive: true });
		const snapshots = out ?? (await mkdtemp(join(temp, "p4-hot-swap-snapshots-")));
		if (out === undefined) ends.push(() => removeTree(snapshots));
		const builtIn = options.builtIns === "marked" ? await copyBuiltIns(temp) : undefined;
		if (builtIn !== undefined) ends.push(() => removeTree(builtIn));
		const pluginsRoot = await mkdtemp(join(temp, "p4-hot-swap-plugins-"));
		ends.push(() => removeTree(pluginsRoot));
		const copies = await copyPlugins(options.plugins ?? [], pluginsRoot);
		const discovered: Discovered[] = [await discover(pluginsRoot, kinds, context)];
		if (builtIn !== undefined) discovered.push(await discover(builtIn, kinds, context));
		const files = markedFiles(discovered, options.unmarked ?? {});
		const removed = removedPlugins(discovered[0]!, options.remove ?? []);
		const folder = await realpath(await mkdtemp(join(temp, "p4-hot-swap-folder-")));
		ends.push(() => removeTree(folder));
		const state = new ProbeRun(run, files, options.edit, { snapshots, report: out }, options.keepSnapshots === true);
		ends.push(() => releaseTokens(run));
		await state.mark(files, 0);
		const applies = options.applies ?? 3;
		const groups: readonly (readonly string[] | undefined)[] =
			options.lane === "alone"
				? (options.alone ?? [...new Set(files.map((file) => file.plugin))]).map((plugin) => [plugin])
				: [undefined];
		for (const group of groups) {
			if (group !== undefined && !files.some((file) => group.includes(file.plugin))) {
				throw new Error(`hotSwapProbe: no marked facet of ${group.join(", ")} to apply`);
			}
		}
		// One agent turn per tour: the first, and one after each apply unless the lane is idle.
		const tours = 1 + (options.lane === "idle" ? 0 : applies * groups.length);
		let made: HotSwapMade | undefined;
		const page = await openPage(
			{
				plugins: [TEST_MODEL_PROVIDER, HOT_SWAP_PROBE, ...copies],
				...(builtIn === undefined ? {} : { builtIn }),
				viewport: options.viewport ?? DESKTOP,
				as: async (server, ctx) => {
					made = await makeWorld(server, folder, tours, ctx);
					return { kind: "person", person: made.owner, name: "Anna" };
				},
			},
			context,
		);
		ends.push(() => page.close(context));
		const world = made!;
		const heap = await DevToolsHeap.open(page.browser);
		ends.push(() => heap.close());
		// The sign-in page loads no plugins: the session's app page does. From here on one document.
		await page.open(`/w/${world.pi}/${world.project}/${world.session}?app=pi.coding.app`);
		const hosts: HostProbe[] = [pageHost(page, heap, run)];
		if (kinds.includes("server")) hosts.push(serverHost(run));
		if (kinds.includes("worker"))
			hosts.push(await workerHost(page.server.host, sessionOf(world.session), run, context));
		state.hosts = hosts;
		await state.adopt("first load", page, new Map(files.map((file) => [keyOf(file), 0])), new Set(), 0);
		if (page.server.errors.length > 0) {
			throw new Error(
				`hotSwapProbe: the first load failed on the server: ${page.server.errors.map(String).join("; ")}`,
			);
		}
		await page.browser.evaluate("void (window.__hotSwapDocument = true)");
		const tourWorld = {
			page,
			session: [world.pi, world.project, world.session] as const,
			targets: [
				{ path: `/w/${world.pi}/p/${world.owner}` },
				...((await options.targets?.(page.server, world, context)) ?? []),
			],
		};
		const tourOnce = async () => {
			state.toured.push(...(await tour(tourWorld, ++state.turns, (where) => state.sameDocument(page, where))));
		};
		await tourOnce();
		for (const group of groups) {
			const edited = group === undefined ? files : files.filter((file) => group.includes(file.plugin));
			for (let apply = 1; apply <= applies; apply++) {
				const step = `${group === undefined ? "" : `${group.join(",")} `}apply ${apply}`;
				await state.apply(edited, step, page, context);
				await state.check(step, page);
				await options.afterStep?.(page, step);
				if (options.lane !== "idle") await tourOnce();
			}
		}
		if (removed.folders.length > 0) {
			for (const name of removed.folders) await rm(join(pluginsRoot, name), { recursive: true, force: true });
			state.remove(removed.plugins);
			await state.apply([], "removal", page, context);
			await state.check("removal", page);
			await options.afterStep?.(page, "removal");
		}
		await state.sameDocument(page, "the end");
		return await state.report(options.lane);
	} finally {
		await endAll(ends.reverse());
	}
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
		const location = { machine: device, folder };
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

/** One probe run's state: the generations each marked facet should run, what was found, the hosts. */
class ProbeRun {
	readonly #run: string;
	readonly #files: readonly FacetFile[];
	readonly #edit: HotSwapRunOptions["edit"];
	/** Where snapshots are written, and the report when the run was given a folder for it. */
	readonly #out: { readonly snapshots: string; readonly report: string | undefined };
	/** Whether the snapshots stay once read. */
	readonly #keep: boolean;
	/** The generation each marked facet runs now (`<plugin>/<kind>`), as the hosts showed it. */
	readonly #current = new Map<string, number>();
	/** The generation last written into each marked facet: an apply writes the next. */
	readonly #written = new Map<string, number>();
	/** Each edited facet's source as the run found it (`edit` changes that, never its own earlier change). */
	readonly #originals = new Map<string, string>();
	/** The plugins removed: none of their generations may live. */
	readonly #removed = new Set<string>();
	#snapshots = 0;
	hosts: readonly HostProbe[] = [];
	turns = 0;
	readonly toured: string[] = [];
	readonly retained: HotSwapRetained[] = [];
	readonly notAdopted: string[] = [];
	readonly applyFailures: string[] = [];
	readonly steps: string[] = [];

	constructor(
		run: string,
		files: readonly FacetFile[],
		edit: HotSwapRunOptions["edit"],
		out: { readonly snapshots: string; readonly report: string | undefined },
		keep: boolean,
	) {
		this.#run = run;
		this.#files = files;
		this.#edit = edit;
		this.#out = out;
		this.#keep = keep;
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
			this.#run,
			edit === undefined ? undefined : (file) => edit(file, gen, this.#originals.get(file.path)!),
		);
		for (const file of files) this.#written.set(keyOf(file), gen);
	}

	/** Records `plugins` removed: their every generation must go. */
	remove(plugins: readonly string[]): void {
		for (const plugin of plugins) this.#removed.add(plugin);
	}

	/**
	 * Edits `files` to their next generation and applies; a stopped rollout ends the run. Each host's failures are kept
	 * (a whole host failing is a failure of every plugin there); then every host must run each edited facet's new
	 * generation, or keep its old one for a failure (`adopt`), and the page is idle.
	 */
	async apply(files: readonly FacetFile[], step: string, page: OpenedPage, context: Context): Promise<void> {
		const next = new Map<string, number>();
		for (const file of files) next.set(keyOf(file), (this.#written.get(keyOf(file)) ?? 0) + 1);
		for (const file of files) await this.mark([file], next.get(keyOf(file))!);
		const errors = page.browser.errors.length;
		const result = await page.server.apply(context);
		const failed = new Set<string>();
		let wholeHost = false;
		for (const { name, hosts } of result.steps) {
			for (const host of hosts) {
				if (host.kind !== "reloaded") {
					wholeHost = true;
					this.applyFailures.push(`${step}: ${name} ${host.host}: ${host.kind}`);
					continue;
				}
				for (const { plugin, error } of host.report.failed) {
					this.applyFailures.push(`${step}: ${name} ${host.host}: ${plugin}: ${String(error)}`);
					failed.add(plugin);
				}
			}
		}
		if (result.stopped !== undefined) {
			this.applyFailures.push(
				`${step}: the rollout stopped at ${result.stopped.step}: ${String(result.stopped.error)}`,
			);
			throw new Error(`hotSwapProbe: ${step}: the rollout stopped\n\n${await this.text("stopped")}`);
		}
		const expected = new Map(this.#current);
		for (const [key, gen] of next) expected.set(key, gen);
		await this.adopt(step, page, expected, wholeHost ? new Set(files.map((file) => file.plugin)) : failed, errors);
	}

	/**
	 * Takes `expected` as each host's current generations where the host runs them. The server and the workers run what
	 * they will once the apply resolved; the page once it took the published scripts or logged a failure after
	 * `errorsFrom` (its client keeps a failing plugin's old code and reports it on its console). A facet a host doesn't
	 * run the expected generation of, but its earlier one alive with its plugin among `failed` (or a page failure), stays
	 * at its earlier one, recorded; anything else ends the run: the probe can't tell what that host runs.
	 */
	async adopt(
		step: string,
		page: OpenedPage,
		expected: ReadonlyMap<string, number>,
		failed: ReadonlySet<string>,
		errorsFrom: number,
	): Promise<void> {
		for (const host of this.hosts) {
			const wanted = this.#files.filter((file) => file.kind === host.kind && !this.#removed.has(file.plugin));
			const runs = (states: readonly TokenState[], file: FacetFile, gen: number | undefined) =>
				states.some((state) => matches(state, file, gen) && state.alive);
			// Neither running the expected generation nor kept on its earlier one for a reported failure (yet).
			const pending = (states: readonly TokenState[]) =>
				wanted.some(
					(file) =>
						!runs(states, file, expected.get(keyOf(file))) &&
						!(failed.has(file.plugin) && runs(states, file, this.#current.get(keyOf(file)))),
				);
			let states = await host.tokens();
			// The page takes the published scripts after the apply: wait until it runs them, or logged a failure.
			while (host.kind === "web" && page.browser.errors.length === errorsFrom && pending(states)) {
				await nextTurn();
				states = await host.tokens();
			}
			const pageFailed = host.kind === "web" && page.browser.errors.length > errorsFrom;
			if (pageFailed) {
				await idle(page);
				states = await host.tokens();
				const lines = page.browser.errors.slice(errorsFrom).join(" | ");
				this.applyFailures.push(`${step}: page: ${lines}`);
			}
			const lost: string[] = [];
			for (const file of wanted) {
				const key = keyOf(file);
				const gen = expected.get(key);
				if (runs(states, file, gen)) {
					this.#current.set(key, gen ?? 0);
					continue;
				}
				const before = this.#current.get(key);
				const kept = (failed.has(file.plugin) || pageFailed) && runs(states, file, before);
				if (!kept) lost.push(`${host.name} ${key}#${gen}`);
			}
			if (lost.length > 0) {
				this.notAdopted.push(...lost.map((each) => `${step}: ${each}`));
				throw new Error(`hotSwapProbe: ${step}: not running ${lost.join(", ")}\n\n${await this.text("stopped")}`);
			}
		}
		await idle(page);
	}

	/**
	 * Checks every host at once (garbage collected): each current generation alive, every other one gone. Every host's
	 * tokens are read first; then, for each host that retained something, one snapshot and one walk for all of them.
	 */
	async check(step: string, page: OpenedPage): Promise<void> {
		await idle(page);
		const readings = [];
		for (const host of this.hosts) readings.push({ host, states: await host.tokens() });
		const found: string[] = [];
		for (const { host, states } of readings) {
			const retired = states.filter((state) => state.alive && !this.#isCurrent(state));
			if (retired.length === 0) continue;
			const paths = await this.#paths(host, retired);
			retired.forEach((state, index) => {
				const path = paths[index] ?? ["(no strong path)"];
				this.retained.push({ step, host: host.name, plugin: state.plugin, kind: state.kind, gen: state.gen, path });
				found.push(`${host.name} ${state.plugin}/${state.kind}#${state.gen}`);
			});
		}
		this.steps.push(`${step}: ${found.length === 0 ? "all retired generations collected" : found.join(", ")}`);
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
			notAdopted: this.notAdopted,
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
			"## Not adopted",
			...list(this.notAdopted),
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
			const nodes = retired.map((state) => tokens.get(tokenName(this.#run, state.plugin, state.kind, state.gen)));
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

	#isCurrent(state: TokenState): boolean {
		if (this.#removed.has(state.plugin)) return false;
		return state.gen === (this.#current.get(`${state.plugin}/${state.kind}`) ?? 0);
	}
}

/** A marked facet's key, `<plugin>/<kind>`. */
function keyOf(file: FacetFile): string {
	return `${file.plugin}/${file.kind}`;
}

/** Whether `state` is `file`'s generation `gen`. */
function matches(state: TokenState, file: FacetFile, gen: number | undefined): boolean {
	return state.plugin === file.plugin && state.kind === file.kind && state.gen === gen;
}
