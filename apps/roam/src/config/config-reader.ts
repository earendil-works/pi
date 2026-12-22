// The config reader (target §28): one per server, made by `openConfig` before anything starts and owned by the server.
// It holds one publisher per declared file name: `pi.json`, the base's own, from the start; a plugin's from its
// declaration in `ConfigFiles` (the incumbent keeps a name while its plugin still declares it; a newcomer's attach is
// refused; a winner change is a new publication, never a transfer). It watches what each declaration looked at
// (`watch-plan.ts`, on a Chord file watcher of its own whose read limiter every config read shares), reconciles every
// file at each apply and `check`, keeps the owners' reports beside the states, and reports the base's own entries of
// `pi.json` (`pi.config`). Nothing of a value leaves it but through a file's display or an owner's validated value.

import { homedir } from "node:os";
import { join } from "node:path";
import { type FollowAttach, type RegistryValue, unknown } from "@earendil-works/chord";
import {
	awaitWithContext,
	BACKGROUND_CONTEXT,
	type Context,
	withAbortSignal,
	withCancel,
} from "@earendil-works/chord/context";
import { type ContentReads, FileWatcher } from "@earendil-works/chord/files";
import type { JsonValue } from "@earendil-works/chord/json";
import { reportError } from "@earendil-works/pi-roam/v1";
import { type ConfigLayer, type ConfigProblem, configSourceText } from "../api/v1/shared/config-layer.ts";
import type { ConfigFileReport } from "../api/v1/shared/config-report.ts";
import type { PluginPath } from "../api/v1/shared/ids.ts";
import { offlinePolicyReport } from "../plugin-policy.ts";
import {
	ATTACH_DECLARED,
	CONFIG_FILE,
	type ConfigCandidates,
	type ConfigCheck,
	type ConfigEntryReport,
	type ConfigFileDef,
	type ConfigFileToken,
	type ConfigGeneration,
	type ConfigReport,
	type ConfigState,
	foundFile,
	type LayerRead,
	notDeclarer,
	type ServerConfig,
} from "./config-file.ts";
import { type ConfigDisplay, pointerOf, shownLeaves, shownPointer } from "./display.ts";
import type { ConfigFormat } from "./formats.ts";
import { lookedFolders, observe } from "./observation.ts";
import {
	type AdminPiConfig,
	type Listening,
	ownsPointer,
	PI_CONFIG_REPORTER,
	type PiConfig,
	PiConfigFile,
	piConfigReport,
	reporterOwns,
} from "./pi-config.ts";
import type { AdminPlaces, ConfigPlaces } from "./places.ts";
import { type AnyState, Publisher } from "./publisher.ts";
import { type ConfigIo, codeOf, codeText, NODE_IO } from "./walk.ts";
import { WatchPlan } from "./watch-plan.ts";

/** How long `check` waits in all for every file to settle and every reporter to report. */
export const CHECK_MS = 30_000;

/** A declaration holding its name: its plugin (`base` for `pi.json`), its token and its publisher. */
type Winner = { readonly plugin: PluginPath | "base"; readonly token: ConfigFileToken; readonly publisher: Publisher };

/** How a reader follows its files: live (watched, a server's), or read once (an offline check's: no watcher). */
export type Following = { readonly kind: "live" } | { readonly kind: "once" };

const LIVE: Following = { kind: "live" };

/** What `openConfig` gives: the reader, and `pi.json`'s first state (generation g₀), checked. */
export type OpenedConfig = { readonly reader: ConfigReader; readonly boot: ConfigState<PiConfig, AdminPiConfig> };

/** A start refused by the config: the device policy's `pi.json` unreadable, or the Pi's own config untrusted. */
export class ConfigRefused extends Error {
	readonly problems: readonly ConfigProblem[];

	constructor(problems: readonly ConfigProblem[]) {
		super(problems.map((problem) => `pi-roam: ${problemLine(problem)}`).join("\n"));
		this.name = "ConfigRefused";
		this.problems = problems;
	}
}

/**
 * Opens the config at `places`: reads `pi.json` once (settling once when it may be passing), and refuses (closing the
 * reader) when the device policy's layer is unreadable or the Pi's own is untrusted.
 */
export async function openConfig(
	places: ConfigPlaces,
	context: Context,
	io: ConfigIo = NODE_IO,
	env: NodeJS.ProcessEnv = process.env,
): Promise<OpenedConfig> {
	const reader = new ConfigReader(places, io, env);
	try {
		const boot = await reader.boot(context);
		const refusing = [
			...(boot.layers.admin.kind === "unreadable" ? boot.layers.admin.problems : []),
			...boot.problems.filter((problem) => problem.layer === "pi" && problem.kind === "ownership"),
		];
		if (refusing.length > 0) throw new ConfigRefused(refusing.map((problem) => shownProblem(problem, PiConfigFile)));
		return { reader, boot };
	} catch (error) {
		reader.close();
		throw error;
	}
}

/** The owners of pi's and Pi Roam's known files, which an offline check names as what it couldn't check. */
const KNOWN_OWNERS: Readonly<Record<string, { readonly owner: string; readonly format: ConfigFormat }>> = {
	"keybindings.json": { owner: "pi.commands", format: "jsonc" },
	"mcp.json": { owner: "pi.mcp", format: "json" },
	"models.json": { owner: "pi.providers", format: "jsonc" },
};

/**
 * What `pi-roam config` says with no server running: `pi.json` read and checked whole (its schemas, the device policy's
 * rules), and every other config file found (`*.json` in the Pi's config folder, in the device policy's folder, and
 * each `<stem>.d/`'s file) read for its sources, chains, ownership and whether it parses, never a key or a value: no
 * display is known for it, and what only its owner checks is said not checked. `skip` names files in the config
 * folder that are no config (Pi Roam's own, where `--dir` puts the config and the data in one folder).
 */
export async function offlineReports(
	places: ConfigPlaces,
	skip: ReadonlySet<string>,
	context: Context,
	io: ConfigIo = NODE_IO,
	env: NodeJS.ProcessEnv = process.env,
): Promise<readonly ConfigFileReport[]> {
	const reader = new ConfigReader(places, io, env, { kind: "once" });
	try {
		// The names first, then every file read and settled once (pi.json among them): one read of each source.
		const { names, unlisted } = await configNames(places, skip, io);
		const unchecked = new Map<string, string>();
		for (const name of names) {
			if (name === PiConfigFile.name) continue;
			const known = KNOWN_OWNERS[name];
			const owner = known?.owner ?? "its plugin";
			unchecked.set(name, `not checked offline: ${name}'s entries (${owner}): start the Pi`);
			// A name found on disk, any spelling: never a plugin's declaration, so never its naming rule.
			reader.readAlso(
				foundFile({
					name,
					format: known?.format ?? "jsonc",
					schema: unknown(),
					adminSchema: unknown(),
					display: {},
					reporters: [],
				}),
			);
		}
		await reader.reconcile(context);
		const serverOnly = serverReported(reader.piConfig, reader);
		if (serverOnly !== undefined) unchecked.set(PiConfigFile.name, serverOnly);
		// The device policy's plugins section, as the next start would compile it: a base reporter, answered offline too.
		reader.report(PiConfigFile.name, await offlinePolicyReport(reader.piConfig, places.admin, homedir(), context));
		const reports = await reader.reports(context);
		return reports.map((report) => {
			const text = unchecked.get(report.name);
			const withText = text === undefined ? report : { ...report, unchecked: text };
			// A folder that couldn't be listed hides files: pi.json's report says so, so the check fails.
			if (report.name !== PiConfigFile.name || unlisted.length === 0) return withText;
			return { ...withText, problems: [...withText.problems, ...unlisted] };
		});
	} finally {
		reader.close();
	}
}

/**
 * Offline, `pi.json`'s reporters that only a running server reports: each given an empty report, so the check waits
 * for none of them, and what of the file they cover named as not checked (each pointer where a part of theirs begins,
 * with its reporter); `undefined` when the file sets nothing of theirs.
 */
function serverReported(state: ConfigState<PiConfig, AdminPiConfig>, reader: ConfigReader): string | undefined {
	const file = PiConfigFile[CONFIG_FILE];
	const servers = file.reporters.filter(({ by }) => by === "server").map(({ id }) => id);
	for (const reporter of servers) {
		reader.report(PiConfigFile.name, { generation: state.generation, reporter, entries: [] });
	}
	const covered = new Set<string>();
	for (const layer of ["admin", "pi"] as const) {
		const read = state.layers[layer];
		const value = read.kind === "read" ? read.value : read.kind === "unreadable" ? read.held?.value : undefined;
		// The layer's value is the parsed file, JSON throughout (its type is the schema's view of it).
		if (value !== undefined) coveredBy(servers, layer, value as JsonValue, [], file.display, covered);
	}
	return covered.size === 0 ? undefined : `not checked offline: pi.json's ${[...covered].join(", ")}: start the Pi`;
}

/**
 * Adds to `covered` each pointer at or below `segments` in `value` where a part of one of `reporters` begins (the
 * reporter owns it, not its parent), cut back by `display`, with that reporter's name.
 */
function coveredBy(
	reporters: readonly string[],
	layer: ConfigLayer,
	value: JsonValue,
	segments: readonly string[],
	display: ConfigDisplay,
	covered: Set<string>,
): void {
	const parent = segments.slice(0, -1);
	for (const reporter of reporters) {
		if (segments.length > 0 && ownsPointer(reporter, layer, segments) && !ownsPointer(reporter, layer, parent)) {
			covered.add(`${shownPointer(pointerOf(segments), display)} (${reporter})`);
		}
	}
	if (value === null || typeof value !== "object" || Array.isArray(value)) return;
	for (const [key, child] of Object.entries(value)) {
		coveredBy(reporters, layer, child, [...segments, key], display, covered);
	}
}

/**
 * The names of the config files at `places` (`*.json` in the Pi's folder and the device policy's, and drop-in folders'
 * stems), and each folder that exists but couldn't be listed, as a problem (a missing folder holds nothing).
 */
async function configNames(
	places: ConfigPlaces,
	skip: ReadonlySet<string>,
	io: ConfigIo,
): Promise<{ readonly names: readonly string[]; readonly unlisted: readonly ConfigProblem[] }> {
	const unlisted: ConfigProblem[] = [];
	const listed = (folder: string, layer: ConfigLayer) =>
		io.readdir(folder).catch((error: unknown) => {
			const code = codeOf(error);
			if (code !== "ENOENT" && code !== "ENOTDIR") {
				const text = `the folder can't be listed: ${codeText(code)}`;
				unlisted.push({
					layer,
					source: { kind: "file", path: folder },
					kind: "unreadable",
					text,
					applied: "left-out",
				});
			}
			return [] as string[];
		});
	const names = new Set<string>([PiConfigFile.name]);
	for (const name of await listed(places.configDir, "pi")) {
		if (name.endsWith(".json") && !name.startsWith(".") && !skip.has(name)) names.add(name);
	}
	if (places.admin.kind === "system" && places.admin.folder !== undefined) {
		for (const name of await listed(places.admin.folder, "admin")) {
			if (name.startsWith(".")) continue;
			if (name.endsWith(".json")) names.add(name);
			else if (name.endsWith(".d")) names.add(`${name.slice(0, -".d".length)}.json`);
		}
	}
	return { names: [...names].sort(), unlisted };
}

/** One server's config files: read, watched, reconciled, reported. */
export class ConfigReader implements ServerConfig {
	#places: ConfigPlaces;
	readonly #io: ConfigIo;
	readonly #env: NodeJS.ProcessEnv;
	readonly #own = withCancel(BACKGROUND_CONTEXT);
	/** The watcher and its plan of a live reader; none for one reading once (an offline check). */
	readonly #watch: { readonly files: FileWatcher; readonly plan: WatchPlan<Publisher> } | undefined;
	readonly #winners = new Map<string, Winner>();
	readonly #base: Publisher;
	#candidates: ConfigCandidates | undefined;
	#detach: (() => void) | undefined;
	/** The problem every state carries once watching stopped (one array: compared by identity). */
	#watching: readonly ConfigProblem[] = [];
	/** Where the server listens, once it does (`pi.config`'s report of `/port` and `/host`). */
	#running: Listening | undefined;
	#closed = false;
	/** Called when the declarations change (a winner came, changed or went): `check`'s waits. */
	readonly #declarationsChanged = new Set<() => void>();

	constructor(places: ConfigPlaces, io: ConfigIo, env: NodeJS.ProcessEnv, following: Following = LIVE) {
		this.#places = places;
		this.#env = env;
		if (following.kind === "once") {
			this.#watch = undefined;
			this.#io = io;
		} else {
			const files = this.#watcher(places);
			this.#watch = { files, plan: new WatchPlan(files) };
			this.#io = limited(io, files.reads, this.#own.context);
		}
		this.#base = this.#publisher(PiConfigFile);
		this.#winners.set(PiConfigFile.name, { plugin: "base", token: PiConfigFile, publisher: this.#base });
	}

	/** The file watcher of a live reader: a change asks the declarations watching there; its failure is said on each file. */
	#watcher(places: ConfigPlaces): FileWatcher {
		return new FileWatcher({
			changed: ({ content, entries }) => this.#touched([...content, ...entries]),
			failed: (error) => {
				reportError("pi-roam: config files are no longer watched", error);
				this.#watching = [
					{
						layer: "pi",
						source: { kind: "file", path: places.configDir },
						kind: "watching",
						text: "watching stopped: changes show at the next apply, `pi-roam config check` or start",
						applied: "held",
					},
				];
				for (const { publisher } of this.#winners.values()) publisher.request();
			},
			unread: (paths) => this.#touched(paths),
		});
	}

	/** `pi.json`'s first state. */
	async boot(context: Context): Promise<ConfigState<PiConfig, AdminPiConfig>> {
		// Cancelled already: no read started, so nothing is left to reject unheard when the caller closes the reader.
		context.abortSignal?.throwIfAborted();
		return typed(await awaitWithContext(this.#base.first(), context));
	}

	get piConfig(): ConfigState<PiConfig, AdminPiConfig> {
		return typed(this.#base.state!);
	}

	state<T, A>(file: ConfigFileDef<T, A>): ConfigState<T, A> | undefined {
		const winner = this.#winners.get(file.name);
		return winner?.token === file ? typed(winner.publisher.state) : undefined;
	}

	attach<T, A>(file: ConfigFileDef<T, A>): FollowAttach<ConfigState<T, A>> {
		const winner = this.#winners.get(file.name);
		if (winner?.token !== file) throw notDeclarer(file.name, winner?.plugin ?? "no plugin");
		const { publisher } = winner;
		return async (observer) => {
			const attachment = await publisher.attach(observer);
			return { value: typed<T, A>(attachment.value), detach: attachment.detach };
		};
	}

	[ATTACH_DECLARED]<T, A>(file: ConfigFileDef<T, A>, candidates: ConfigCandidates): FollowAttach<ConfigState<T, A>> {
		this.#sync(candidates);
		return this.attach(file);
	}

	current(name: string, generation: ConfigGeneration): boolean {
		return this.#winners.get(name)?.publisher.current(generation) ?? false;
	}

	report(name: string, report: ConfigReport): boolean {
		const winner = this.#winners.get(name);
		if (winner === undefined) return false;
		const file = winner.token[CONFIG_FILE];
		if (!file.reporters.some(({ id }) => id === report.reporter)) {
			reportError(`pi-roam: ${name} has no reporter ${report.reporter}`, "its report is dropped");
			return false;
		}
		const owned = report.entries.filter((entry) => {
			const owns = name === PiConfigFile.name ? reporterOwns(report.reporter, entry) : true;
			if (!owns)
				reportError(
					`pi-roam: ${report.reporter}'s report of ${name}`,
					`an entry at ${entry.at} outside its part is dropped`,
				);
			return owns;
		});
		return winner.publisher.report({ ...report, entries: owned });
	}

	/** Where the device policy is read on this machine, and who may own its elements. */
	get adminPlaces(): AdminPlaces {
		return this.#places.admin;
	}

	/** Where the server listens: `pi.config` reports `/port` and `/host` against it from now on. */
	listening(address: Listening): void {
		this.#running = address;
		this.#reportPiConfig(this.#base);
	}

	/** Reads `token`'s file too, held by the base (an offline check's files that no plugin declares there). */
	readAlso(token: ConfigFileToken): void {
		this.#winners.set(token.name, { plugin: "base", token, publisher: this.#publisher(token) });
		this.#declared();
	}

	/** Follows `ConfigFiles`: the declarations now, and each composition after (in a microtask: an observer only records). */
	declarations(registry: RegistryValue<ConfigCandidates>, context: Context): void {
		this.#sync(registry.value);
		// Only the detach is kept: the observation's `value` is the first composition, which would keep its
		// declarations (and the plugin generations that made them) for the reader's life.
		const { detach } = registry.observe(
			{
				advance: (call) => {
					if (call.kind === "value") queueMicrotask(() => this.#sync(call.value));
				},
				end: () => {},
			},
			context,
		);
		this.#detach = detach;
	}

	async reconcile(context: Context): Promise<void> {
		await this.#ownersAgain(context);
		await Promise.all([...this.#winners.values()].map(({ publisher }) => publisher.settled(context)));
	}

	/** Who may own the Pi's config, judged again (`piAgain`) before a full reconciliation reads every file. */
	async #ownersAgain(context: Context): Promise<void> {
		const again = this.#places.piAgain;
		if (again !== undefined) this.#places = { ...this.#places, pi: await awaitWithContext(again(), context) };
	}

	/**
	 * Reads every file again and waits, within one deadline (`CHECK_MS`), until the declarations stand still, each file
	 * is quiet (no observation or settle under way) and every reporter reported its current generation; a file that came
	 * or changed meanwhile is joined. What it answers is judged and projected in one synchronous step, so the files are
	 * those the verdict is about.
	 */
	async check(context: Context): Promise<ConfigCheck> {
		const deadline = withAbortSignal(AbortSignal.timeout(CHECK_MS), context);
		const joined = new Set<Publisher>();
		try {
			// A full reconciliation, as an apply's: the owners judged again first, within the one deadline.
			await this.#ownersAgain(deadline);
			for (;;) {
				// Closed meanwhile: nothing more is read, and nothing it answers is checked.
				if (this.#closed) return { files: this.#reportsNow(), checked: false };
				const winners = [...this.#winners.values()];
				// Each file observed again once, whatever the watcher said (a declaration that came meanwhile too).
				const fresh = winners.filter(({ publisher }) => !joined.has(publisher));
				for (const { publisher } of fresh) joined.add(publisher);
				await Promise.all(fresh.map(({ publisher }) => publisher.settled(deadline)));
				if (!this.#stillDeclared(winners)) continue;
				if (this.#checkedNow(winners)) return { files: this.#reportsNow(), checked: true };
				await this.#nextChange(winners, deadline);
			}
		} catch {
			// The deadline, or an observation that failed: what is there is answered, the silent reporters pending.
			return { files: this.#reportsNow(), checked: false };
		}
	}

	async reports(_context: Context): Promise<readonly ConfigFileReport[]> {
		return this.#reportsNow();
	}

	/** Every declared file's report now; one not read yet with its reporters pending. */
	#reportsNow(): ConfigFileReport[] {
		return [...this.#winners.values()].map((winner) => {
			const state = winner.publisher.state;
			return state === undefined ? unreadReport(winner) : fileReport(winner, state);
		});
	}

	/**
	 * Whether `winners` are still the declarations, each quiet with a state and a report of each of its reporters for
	 * that state's generation (a publisher keeps only the current generation's reports).
	 */
	#checkedNow(winners: readonly Winner[]): boolean {
		if (!this.#stillDeclared(winners)) return false;
		return winners.every(({ publisher, token }) => {
			if (!publisher.quiet || publisher.state === undefined) return false;
			return token[CONFIG_FILE].reporters.every(({ id }) => publisher.reports.has(id));
		});
	}

	/** Whether `winners` are the declarations now, each as it was. */
	#stillDeclared(winners: readonly Winner[]): boolean {
		if (winners.length !== this.#winners.size) return false;
		return winners.every((winner) => this.#winners.get(winner.token.name) === winner);
	}

	/** Resolves at the next change of `winners`' publishers (an observation ended, a publication, a report) or of the declarations. */
	#nextChange(winners: readonly Winner[], context: Context): Promise<void> {
		const signal = context.abortSignal;
		if (signal?.aborted === true) return Promise.reject(signal.reason);
		return new Promise<void>((resolve, reject) => {
			const stops: (() => void)[] = [];
			const finish = () => {
				for (const stop of stops) stop();
				signal?.removeEventListener("abort", abort);
			};
			const changed = () => {
				finish();
				resolve();
			};
			const abort = () => {
				finish();
				reject(signal?.reason);
			};
			for (const { publisher } of winners) stops.push(publisher.onChange(changed));
			this.#declarationsChanged.add(changed);
			stops.push(() => void this.#declarationsChanged.delete(changed));
			signal?.addEventListener("abort", abort, { once: true });
		});
	}

	/** Closes every publisher (ending its followers), stops watching. */
	close(): void {
		if (this.#closed) return;
		this.#closed = true;
		this.#detach?.();
		for (const { publisher } of this.#winners.values()) publisher.close();
		this.#winners.clear();
		this.#own.cancel(new Error("pi-roam: the config reader closed"));
		this.#watch?.files.close();
	}

	/** A publisher for `token`'s file, observing through this reader's places, io and watch plan. */
	#publisher(token: ConfigFileToken): Publisher {
		const watch = this.#watch;
		const declared = () => !this.#closed && this.#winners.get(token.name)?.publisher === publisher;
		let armedFirst = false;
		const publisher: Publisher = new Publisher(token[CONFIG_FILE], {
			observe: async (file) => {
				// Arm, then read: the folders every observation looks in are watched and listed before the first, so only a
				// chain that leads elsewhere costs a second one.
				if (watch !== undefined && !armedFirst) {
					armedFirst = true;
					const looked = { folders: lookedFolders(file.name, this.#places), walks: [] };
					await watch.plan.update(publisher, looked, this.#own.context);
				}
				const observation = await observe(file, this.#places, this.#io, this.#env);
				// A publisher closed meanwhile (the reader's close, its name withdrawn or won by another) takes no watch.
				if (watch === undefined || !declared()) return { observation, armed: false };
				const armed = await watch.plan.update(publisher, observation.looked, this.#own.context);
				return { observation, armed };
			},
			extraProblems: () => this.#watching,
			piSource: { kind: "file", path: join(this.#places.configDir, token.name) },
			published: (published) => {
				if (published === this.#base) this.#reportPiConfig(published);
			},
		});
		return publisher;
	}

	/** Reports `pi.config`'s entries for `pi.json`'s current state. */
	#reportPiConfig(publisher: Publisher): void {
		const state = publisher.state;
		if (state === undefined) return;
		const entries = piConfigReport(typed(state), publisher.dropped, this.#running);
		publisher.report({ generation: state.generation, reporter: PI_CONFIG_REPORTER, entries });
	}

	/** Takes the declarations `candidates`: the incumbent keeps each name; a name nobody holds goes to the first. */
	#sync(candidates: ConfigCandidates): void {
		if (this.#closed || candidates === this.#candidates) return;
		this.#candidates = candidates;
		const names = new Set([...this.#winners.keys(), ...candidates.keys()]);
		for (const name of names) {
			const winner = this.#winners.get(name);
			if (winner?.plugin === "base") continue;
			const entries = candidates.get(name) ?? [];
			const kept = winner === undefined ? undefined : entries.find(({ plugin }) => plugin === winner.plugin);
			if (winner !== undefined && kept?.token === winner.token) continue;
			if (winner !== undefined) this.#end(name, winner);
			const next = kept ?? entries[0];
			if (next === undefined) continue;
			this.#winners.set(name, { plugin: next.plugin, token: next.token, publisher: this.#publisher(next.token) });
		}
		this.#declared();
	}

	/** Tells the waits on the declarations (`check`'s) they changed. */
	#declared(): void {
		for (const listener of [...this.#declarationsChanged]) listener();
	}

	/** Ends `winner`'s hold of `name`: its publisher closed, its watches released. */
	#end(name: string, winner: Winner): void {
		winner.publisher.close();
		this.#watch?.plan.release(winner.publisher);
		this.#winners.delete(name);
	}

	/** A change at `paths`: the declarations watching there observe. */
	#touched(paths: readonly string[]): void {
		const owners = new Set<Publisher>();
		const plan = this.#watch?.plan;
		if (plan === undefined) return;
		for (const path of paths) for (const owner of plan.ownersOf(path)) owners.add(owner);
		for (const owner of owners) owner.request();
	}
}

/** A published state as its declaration's types: the token's schemas checked what its publisher publishes. */
function typed<T, A>(state: AnyState): ConfigState<T, A>;
function typed<T, A>(state: AnyState | undefined): ConfigState<T, A> | undefined;
function typed<T, A>(state: AnyState | undefined): ConfigState<T, A> | undefined {
	// The one narrowing of a state: its values passed the declaration's schemas (`observation.ts`).
	return state as ConfigState<T, A> | undefined;
}

/** `io` with every file system call taking its turn in the watcher's read limiter (one descriptor budget). */
function limited(io: ConfigIo, reads: ContentReads, context: Context): ConfigIo {
	return {
		lstat: (path) => reads.perform(() => io.lstat(path), context),
		readlink: (path) => reads.perform(() => io.readlink(path), context),
		readdir: (path) => reads.perform(() => io.readdir(path), context),
		realpath: (path) => reads.perform(() => io.realpath(path), context),
		read: (path) => reads.perform(() => io.read(path), context),
		run: (program, args, input, timeoutMs) => io.run(program, args, input, timeoutMs),
	};
}

/** A declared file not read yet (no state): its name and plugin, every reporter pending. */
function unreadReport({ plugin, token }: Winner): ConfigFileReport {
	const file = token[CONFIG_FILE];
	return {
		name: file.name,
		declaredBy: plugin,
		layers: [],
		problems: [],
		entries: [],
		pending: file.reporters.map(({ id }) => id),
	};
}

/** `winner`'s file as a report shows it: through its display only. */
function fileReport({ plugin, token, publisher }: Winner, state: AnyState): ConfigFileReport {
	const file = token[CONFIG_FILE];
	const seen = publisher.published;
	const layers = (["admin", "pi"] as const).map((layer) => {
		const read = state.layers[layer];
		const shown = layerShown(read);
		// Each source the state's observation saw, once: read, kept (its last good value stands) or unreadable. The
		// leaves are what the layer applies (held while it is unreadable), apart from them. A source read is the very
		// object of the observation it was published from: told apart by identity.
		const kept = new Set(
			read.kind === "read" ? read.sources.filter((source) => source.kept).map(({ source }) => source) : [],
		);
		const sources = (seen?.layers[layer].sources ?? []).map(({ source, endsAt, outcome }) => ({
			source,
			...(endsAt === undefined ? {} : { endsAt }),
			state:
				outcome.kind === "good"
					? ("read" as const)
					: kept.has(source)
						? ("kept" as const)
						: ("unreadable" as const),
		}));
		return {
			layer,
			state: read.kind,
			looked: [...(seen?.layers[layer].looked ?? [])],
			sources,
			leaves: shown === undefined ? [] : shownLeaves(shown.value, file.display),
		};
	});
	const entries = [...publisher.reports.values()].flatMap(({ reporter, entries }) =>
		entries.map((entry: ConfigEntryReport) => ({ reporter, ...entry, at: shownPointer(entry.at, file.display) })),
	);
	return {
		name: file.name,
		declaredBy: plugin,
		layers,
		problems: state.problems.map((problem) => shownProblem(problem, token)),
		entries,
		pending: file.reporters.filter(({ id }) => !publisher.reports.has(id)).map(({ id }) => id),
	};
}

/** The value a layer applies and its sources: its read value, or what it holds while unreadable. */
function layerShown(read: LayerRead<JsonValue>) {
	if (read.kind === "read") return read;
	return read.kind === "unreadable" ? read.held : undefined;
}

/** `problem` with its pointer cut back by `token`'s display. */
function shownProblem(problem: ConfigProblem, token: ConfigFileToken): ConfigProblem {
	return problem.at === undefined ? problem : { ...problem, at: shownPointer(problem.at, token[CONFIG_FILE].display) };
}

/** A problem in one line: its source, where in it, and the text. */
function problemLine(problem: ConfigProblem): string {
	const at =
		problem.line !== undefined
			? ` line ${problem.line}, column ${problem.column}`
			: problem.at !== undefined
				? ` ${problem.at}`
				: "";
	return `${configSourceText(problem.source)}${at}: ${problem.text}`;
}
