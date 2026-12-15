// `hotSwapProbe` (`/v1/testing`): whether a plugin's retired generations are collected after applies, on the page, the
// server and a session's worker (Chord's Loader D: each facet script evaluated alone, no module map, old generations
// reclaimed by the GC; design §21). The plugins under test are copied and each facet file of theirs ends with a
// generation token (`generations.ts`); a real server, a session's worker and one page document run them. Each apply
// edits the marked facets, waits until every host runs the new generation and the page is idle, then collects garbage
// on each host and checks at once: every current generation alive, every replaced or removed one gone. A retained one
// is reported with its retaining path from that host's heap snapshot (`heap-snapshot.ts`).
//
// Lanes: `together` edits every marked facet per apply and tours the page between (`tour.ts`); `idle` the same with no
// tour (readers that never render again, the strictest case for React); `alone` applies one plugin at a time, the
// others untouched (a kept plugin or the base holding a reloaded one's values).

import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Context } from "@earendil-works/chord/context";
import { type PersonId, sessionOf, until, type WorkspaceId } from "@earendil-works/p4/v1";
import { Project } from "@earendil-works/p4/v1/coding";
import { ThisDevice } from "@earendil-works/p4/v1/environments";
import { OneThing } from "@earendil-works/p4/v1/server";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { AgentStore } from "../../../../../plugins/sessions/store.ts";
import { ROOT } from "../../../../install.ts";
import { DESKTOP, type Viewport } from "../browser.ts";
import { owner as machineOwner } from "../identities.ts";
import { type OpenedPage, openPage } from "../open-page.ts";
import { ids } from "../test-ids.ts";
import { TEST_MODEL_PROVIDER, testModelProvider } from "../test-model-provider.ts";
import type { TestServer } from "../test-server.ts";
import { thingsStore } from "../things-store.ts";
import { eventually, within } from "../waits.ts";
import { DevToolsHeap, recordPageSockets } from "./devtools-heap.ts";
import {
	copyBuiltIns,
	copyPlugins,
	type FacetFile,
	type FacetKind,
	facetFiles,
	markGeneration,
	type TokenState,
	tokenClass,
} from "./generations.ts";
import { nodesByStringProperty, nodesNamed, readHeapSnapshot, retainingPaths } from "./heap-snapshot.ts";
import { type HostProbe, pageHost, serverHost, workerHost } from "./hosts.ts";
import { answerText, type HotSwapTarget, idle, tour } from "./tour.ts";

/** The probe plugin: the map app the tour reads, a session worker's tokens and heap. */
export const HOT_SWAP_PROBE = join(ROOT, "src", "api", "v1", "testing", "hot-swap", "plugin");

/** A probe's lane (the file head). */
export type HotSwapLane = "together" | "idle" | "alone";

/** What `hotSwapProbe` takes. */
export type HotSwapProbeOptions = {
	readonly lane: HotSwapLane;
	/** The plugins under test (folders, as `testServer` takes them): copied, every facet of theirs marked. */
	readonly plugins?: readonly string[];
	/** `marked`: the built-in plugins are a copy whose facets are marked too (p4's own suite); default: as they ship. */
	readonly builtIns?: "marked" | "shipped";
	/** Marked facets left out, `<plugin>/<kind>`, each with its reason (a facet whose apply fails for another cause). */
	readonly unmarked?: Readonly<Record<string, string>>;
	/** The facet kinds marked: all three by default. */
	readonly kinds?: readonly FacetKind[];
	/** Applies per lane (`alone`: per plugin); 3 by default (two retired generations and the current one). */
	readonly applies?: number;
	/** Folder names of `plugins` removed after the applies, applied once more: every generation of theirs must go. */
	readonly remove?: readonly string[];
	/** A change of a marked facet's source at a generation, on top of its token (a control: a setup that throws). */
	readonly edit?: (file: FacetFile, gen: number, source: string) => string;
	/** More places the tour visits (an author's own things or workspaces), made on the started server. */
	readonly targets?: (server: TestServer, made: HotSwapMade, context: Context) => Promise<readonly HotSwapTarget[]>;
	/** Where the report goes (and the snapshots, kept with `keepSnapshots`): a new temporary directory by default. */
	readonly out?: string;
	/** Keep each host's heap snapshot of a step that retained something (hundreds of MB each); read and removed by default. */
	readonly keepSnapshots?: boolean;
	readonly viewport?: Viewport;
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
	/** Current generations not running where they should (a host still on an older one, or none alive). */
	readonly notAdopted: readonly string[];
	/** Each apply's failures (a plugin kept on its old code), `<step>: <host>: <plugin>: <error>`. */
	readonly applyFailures: readonly string[];
	/** The marked facets, `<plugin>/<kind>`. */
	readonly marked: readonly string[];
	/** What the tours visited. */
	readonly toured: readonly string[];
	/** The report as Markdown, also written to `<out>/report.md`. */
	readonly text: string;
	readonly out: string;
};

/**
 * Runs the probe in `options.lane` and reports what it found; asserts nothing (the test does: `retained`, `notAdopted`
 * and `applyFailures` empty, or the control's expected entries).
 */
export async function hotSwapProbe(options: HotSwapProbeOptions, context: Context): Promise<HotSwapReport> {
	const sockets = recordPageSockets();
	const kinds = options.kinds ?? ["server", "worker", "web"];
	const unmarked = options.unmarked ?? {};
	const marked = (file: FacetFile) => unmarked[`${file.plugin}/${file.kind}`] === undefined;
	const builtIn = options.builtIns === "marked" ? await copyBuiltIns() : undefined;
	const copies = await copyPlugins(options.plugins ?? []);
	const files = [
		...(builtIn === undefined ? [] : await facetFiles(builtIn, kinds)),
		...(await facetFiles(copies.root, kinds)),
	].filter(marked);
	const out = options.out ?? (await mkdtemp(join(tmpdir(), "p4-hot-swap-out-")));
	await mkdir(out, { recursive: true });
	const folder = await realpath(await mkdtemp(join(tmpdir(), "p4-hot-swap-folder-")));
	const applies = options.applies ?? 3;
	const groups: readonly (readonly string[] | undefined)[] =
		options.lane === "alone" ? [...new Set(files.map((file) => file.plugin))].map((plugin) => [plugin]) : [undefined];
	// One agent turn per tour: the first, and one after each apply unless the lane is idle.
	const tours = 1 + (options.lane === "idle" ? 0 : applies * groups.length);
	const run = new ProbeRun(files, options.edit, out, options.keepSnapshots === true);
	await run.mark(files, 0);
	let made: HotSwapMade | undefined;
	const page = await openPage(
		{
			plugins: [TEST_MODEL_PROVIDER, HOT_SWAP_PROBE, ...copies.copies],
			...(builtIn === undefined ? {} : { builtIn }),
			viewport: options.viewport ?? DESKTOP,
			as: async (server, ctx) => {
				made = await makeWorld(server, folder, tours, ctx);
				return { kind: "person", person: made.owner, name: "Anna" };
			},
		},
		context,
	);
	let heap: DevToolsHeap | undefined;
	try {
		const world = made!;
		const pageSocket = sockets.at(-1);
		if (pageSocket === undefined) throw new Error("hotSwapProbe: the driver's page socket was not seen");
		heap = await DevToolsHeap.open(pageSocket);
		// The sign-in page loads no plugins: the session's app page does. From here on one document.
		await page.open(`/w/${world.pi}/${world.project}/${world.session}?app=pi.coding.app`);
		const hosts: HostProbe[] = [pageHost(page, heap)];
		if (kinds.includes("server")) hosts.push(serverHost());
		if (kinds.includes("worker")) hosts.push(await workerHost(page.server.host, sessionOf(world.session), context));
		const tourWorld = {
			page,
			session: [world.pi, world.project, world.session] as const,
			targets: [
				{ path: `/w/${world.pi}/p/${world.owner}` },
				...((await options.targets?.(page.server, world, context)) ?? []),
			],
		};
		run.hosts = hosts;
		await run.adopted();
		await page.browser.evaluate("void (window.__hotSwapDocument = true)");
		const tourOnce = async () => {
			run.toured.push(...(await tour(tourWorld, ++run.turns, (where) => run.sameDocument(page, where))));
		};
		await tourOnce();
		for (const group of groups) {
			const edited = group === undefined ? files : files.filter((file) => group.includes(file.plugin));
			for (let apply = 1; apply <= applies; apply++) {
				const step = `${group === undefined ? "" : `${group.join(",")} `}apply ${apply}`;
				await run.apply(edited, step, page, context);
				await run.check(step, page);
				if (options.lane !== "idle") await tourOnce();
			}
		}
		for (const plugin of options.remove ?? []) {
			await rm(join(copies.root, plugin), { recursive: true, force: true });
			run.removed(plugin);
		}
		if ((options.remove ?? []).length > 0) {
			await run.apply([], "removal", page, context);
			await run.check("removal", page);
		}
		await run.sameDocument(page, "the end");
		return await run.report(options.lane);
	} finally {
		heap?.close();
		await page.close(context);
		await rm(folder, { recursive: true, force: true });
		await rm(copies.root, { recursive: true, force: true });
		if (builtIn !== undefined) await rm(builtIn, { recursive: true, force: true });
	}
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
		const agents = await ctx.get(AgentStore, {});
		const [row] = (await agents.agents.ofSession.page({ session: sessionOf(session) }, 1, ctx)).items;
		await agents.setModel(
			{ agentThing: row!.agentThing, model: { provider, model: ids.model("faux-1"), thinking: "off" } },
			ctx,
		);
		return { pi: store.pi, project, session, owner };
	}, context);
}

/** One probe run's state: the generations each marked facet should run, what was found, the hosts. */
class ProbeRun {
	readonly #files: readonly FacetFile[];
	readonly #edit: HotSwapProbeOptions["edit"];
	readonly #out: string;
	/** The generation each marked facet runs now (`<plugin>/<kind>`), as the applies' reports say. */
	readonly #current = new Map<string, number>();
	/** The generation last written into each marked facet (`<plugin>/<kind>`): an apply writes the next. */
	readonly #written = new Map<string, number>();
	/** Each edited facet's source as the run found it (`edit` changes that, never its own earlier change). */
	readonly #originals = new Map<string, string>();
	/** The plugins removed: none of their generations may live. */
	readonly #removed = new Set<string>();
	hosts: readonly HostProbe[] = [];
	turns = 0;
	readonly toured: string[] = [];
	readonly retained: HotSwapRetained[] = [];
	readonly notAdopted: string[] = [];
	readonly applyFailures: string[] = [];
	readonly steps: string[] = [];
	#snapshots = 0;
	/** This run's id, in every token it writes: letters only, as a token's name takes it. */
	readonly #run =
		randomUUID()
			.replace(/[^a-f]/g, "")
			.slice(0, 8) || "run";
	/** Whether the snapshots stay in `out` once read. */
	readonly #keep: boolean;

	constructor(files: readonly FacetFile[], edit: HotSwapProbeOptions["edit"], out: string, keep: boolean) {
		this.#files = files;
		this.#edit = edit;
		this.#out = out;
		this.#keep = keep;
	}

	/** `host`'s tokens of this run (an earlier run in the same process may have left tokens there). */
	async #tokensOf(host: HostProbe): Promise<TokenState[]> {
		return (await host.tokens()).filter((state) => state.run === this.#run);
	}

	/** Writes generation `gen` into `files`. */
	async mark(files: readonly FacetFile[], gen: number): Promise<void> {
		const edit = this.#edit;
		if (edit !== undefined) {
			for (const file of files)
				if (!this.#originals.has(file.path)) this.#originals.set(file.path, await readFile(file.path, "utf8"));
		}
		await markGeneration(
			files,
			gen,
			this.#run,
			edit === undefined ? undefined : (file) => edit(file, gen, this.#originals.get(file.path)!),
		);
	}

	/**
	 * Edits `files` to their next generation, applies, records each host's failures (a failed plugin keeps the
	 * generation it ran), and waits until every host runs what it should and the page is idle.
	 */
	async apply(files: readonly FacetFile[], step: string, page: OpenedPage, context: Context): Promise<void> {
		const next = new Map<string, number>();
		for (const file of files) next.set(keyOf(file), (this.#written.get(keyOf(file)) ?? 0) + 1);
		for (const file of files) {
			await this.mark([file], next.get(keyOf(file))!);
			this.#written.set(keyOf(file), next.get(keyOf(file))!);
		}
		const result = await page.server.apply(context);
		// A plugin a host kept on its old code (`<plugin>/<kind>`): its generation there stays.
		const kept = new Set<string>();
		for (const { name, hosts } of result.steps) {
			for (const host of hosts) {
				if (host.kind !== "reloaded") {
					this.applyFailures.push(`${step}: ${name} ${host.host}: ${host.kind}`);
					continue;
				}
				for (const { plugin, error } of host.report.failed) {
					this.applyFailures.push(`${step}: ${name} ${host.host}: ${plugin}: ${String(error)}`);
					kept.add(`${plugin}/${kindOfStep(name)}`);
				}
			}
		}
		for (const [key, gen] of next) if (!kept.has(key)) this.#current.set(key, gen);
		await this.adopted();
		await idle(page);
	}

	/** Waits until every host runs each current generation (its token there), polled a turn apart. */
	async adopted(): Promise<void> {
		for (const host of this.hosts) {
			const wanted = this.#files.filter((file) => file.kind === host.kind && !this.#removed.has(file.plugin));
			await eventually(
				() => this.#tokensOf(host),
				(states) => wanted.every((file) => states.some((state) => matches(state, file, this.#genOf(file)))),
			);
		}
	}

	/** Records `plugin` removed: its every generation must go. */
	removed(plugin: string): void {
		this.#removed.add(plugin);
	}

	/**
	 * Checks every host at once (garbage collected): each current generation alive, every other one gone; a retained one
	 * is recorded with its retaining path from the host's heap snapshot.
	 */
	async check(step: string, page: OpenedPage): Promise<void> {
		await idle(page);
		const found: string[] = [];
		for (const host of this.hosts) {
			const states = await this.#tokensOf(host);
			const retired = states.filter((state) => state.alive && !this.#isCurrent(state));
			for (const file of this.#files.filter((each) => each.kind === host.kind && !this.#removed.has(each.plugin))) {
				const gen = this.#genOf(file);
				if (!states.some((state) => matches(state, file, gen) && state.alive)) {
					this.notAdopted.push(`${step}: ${host.name} ${file.plugin}/${file.kind}#${gen}`);
				}
			}
			if (retired.length === 0) continue;
			const snapshot = join(this.#out, `${host.name}-${++this.#snapshots}.heapsnapshot`);
			await host.snapshot(snapshot);
			const graph = await readHeapSnapshot(snapshot);
			const tokens = nodesByStringProperty(graph, "hsTokenName");
			for (const state of retired) {
				const node = tokens.get(tokenClass(this.#run, state.plugin, state.kind, state.gen));
				const [hops] = retainingPaths(graph, node === undefined ? [] : [node]);
				const path = hops === undefined ? ["(no strong path)"] : hops.map((hop) => `--${hop.edge}--> ${hop.node}`);
				this.retained.push({ step, host: host.name, plugin: state.plugin, kind: state.kind, gen: state.gen, path });
				found.push(`${host.name} ${state.plugin}/${state.kind}#${state.gen}`);
			}
			const code = graph.nodeTypes.indexOf("code");
			const scripts = nodesNamed(graph, host.script).filter((node) => graph.nodes[node * graph.nodeFields] === code);
			found.push(`(${host.name} holds ${scripts.length} plugin scripts)`);
			if (!this.#keep) await rm(snapshot);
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
		const marked = this.#files.map(keyOf);
		const text = [
			`# Hot swap, lane ${lane}: ${marked.length} marked facets`,
			"",
			"## Steps",
			...this.steps.map((step) => `- ${step}`),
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
			"## Not adopted",
			...(this.notAdopted.length === 0 ? ["none"] : this.notAdopted.map((each) => `- ${each}`)),
			"",
			"## Apply failures",
			...(this.applyFailures.length === 0 ? ["none"] : this.applyFailures.map((each) => `- ${each}`)),
			"",
			"## Toured",
			...this.toured.map((each) => `- ${each}`),
			"",
		].join("\n");
		await writeFile(join(this.#out, "report.md"), text);
		return {
			retained: this.retained,
			notAdopted: this.notAdopted,
			applyFailures: this.applyFailures,
			marked,
			toured: this.toured,
			text,
			out: this.#out,
		};
	}

	#genOf(file: FacetFile): number {
		return this.#current.get(keyOf(file)) ?? 0;
	}

	#isCurrent(state: TokenState): boolean {
		if (this.#removed.has(state.plugin)) return false;
		const gen = this.#current.get(`${state.plugin}/${state.kind}`) ?? 0;
		return state.gen === gen;
	}
}

/** The facet kind a rollout step reloads: p4's steps are the server, the session workers, then the pages. */
function kindOfStep(name: string): FacetKind {
	if (name === "server") return "server";
	return name.includes("worker") ? "worker" : "web";
}

/** A marked facet's key, `<plugin>/<kind>`. */
function keyOf(file: FacetFile): string {
	return `${file.plugin}/${file.kind}`;
}

/** Whether `state` is `file`'s generation `gen`. */
function matches(state: TokenState, file: FacetFile, gen: number): boolean {
	return state.plugin === file.plugin && state.kind === file.kind && state.gen === gen;
}
