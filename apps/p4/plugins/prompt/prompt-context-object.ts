// `PromptContext` served on the session's worker (`prompt-context.ts`), admitted from the caller's answer on the
// session's agent thing (`admitBySessionAccess`), and behind it one local object per conversation
// (`FollowedFiles`) that follows the files once, however many people hold the context (Chord makes one `PromptContext`
// per principal). Its `agentsFiles` are the AGENTS.md files the conversation's agent gets now, their paths
// with the home of the machine each was read on shown as `~` (the prompt keeps the full path): the nearest
// AGENTS.md files thing the agents hold (the one the part uses, the last of its slot in `HeldThings`; none held or no
// Read: no files), by its switches, as the worker's loads read them for the conversation's location through the
// environment the harness gives there (none there: only the server's file, as a request gets), with that thing's id
// so the page can tell whether the list is the one of the thing it shows. While followed, it reads again whenever
// something it depends on changes: what the agents hold, the nearest thing's switches, the open harness or where the
// conversations work, and every watcher report of the loads (a file created, edited or removed). No timers: where
// nothing reports a change (an environment that can't watch), the list stays as last read. `reading` until the holding
// and the harness are there and the first read ended; while the holding is between two values (`null`, a hand-over)
// the last list stays; a read that fails shows `failed` until a later change reads again. No linger: a follower left
// after its last holder would keep the worker from its idle stop.

import {
	awaitWithContext,
	type Context,
	ConversationKey,
	type FacetHost,
	type NativeWatchable,
	type P4Principal,
	reportError,
	type Watchable,
	withCancel,
	withTicks,
} from "@earendil-works/p4/v1";
import {
	admitBySessionAccess,
	type HeldThing,
	HeldThings,
	type Holding,
	type OpenHarness,
	SessionHarness,
} from "@earendil-works/p4/v1/worker";
import { AgentsFilesKind, type AgentsFilesSwitches } from "./contract.ts";
import type { AgentsLoads } from "./loads.ts";
import { promptPlugin } from "./plugin.ts";
import { AgentsFilesRead, PromptContext } from "./prompt-context.ts";

/** One conversation's AGENTS.md files, followed once for every holder of its `PromptContext`. */
export const FollowedFiles = promptPlugin.local("followed-files", {
	version: 1,
	params: { conversation: ConversationKey },
	members: { agentsFiles: AgentsFilesRead },
});

/** Serves `PromptContext` on `host` and the one follow per conversation behind it, through `loads` (the part's too). */
export function servePromptContext(host: FacetHost<P4Principal>, loads: AgentsLoads): void {
	host.serve(FollowedFiles, ({ conversation }, self) => {
		const shown = self.writable<AgentsFilesRead>(READING);
		const from: Sources = {
			conversation,
			loads,
			held: self.registry(HeldThings),
			harnesses: self.registry(SessionHarness),
			show: (read) => shown.set(read),
		};
		self.onLive((ctx) => followAgentsFiles(from, ctx));
		// A writable is a native value: the member is its JSON derive.
		return { agentsFiles: self.derive([shown], ([read]) => read) };
	});
	host.serve(
		PromptContext,
		({ conversation }, _principal, _admitted, self) => {
			const followed = self.get(FollowedFiles, { conversation });
			return { agentsFiles: () => followed.agentsFiles };
		},
		{ admit: admitBySessionAccess(PromptContext) },
	);
}

/** Before the first read. */
const READING: AgentsFilesRead = { kind: "reading" };

/** The last read failed. */
const FAILED: AgentsFilesRead = { kind: "failed" };

/** No file: no AGENTS.md files thing held, or no Read on it. */
const NONE: AgentsFilesRead = { kind: "read", thing: null, files: [] };

/** What the object reads from, and where it shows what it read. */
type Sources = {
	readonly conversation: ConversationKey;
	readonly loads: AgentsLoads;
	readonly held: NativeWatchable<Holding | undefined | null>;
	readonly harnesses: NativeWatchable<OpenHarness | undefined>;
	readonly show: (read: AgentsFilesRead) => void;
};

/** Reads the files, and again at every change of what they depend on (see the file's head), until `ctx` ends. */
async function followAgentsFiles(from: Sources, ctx: Context): Promise<void> {
	let wake = Promise.withResolvers<void>();
	const poke = () => wake.resolve();
	const stopReports = from.loads.onChange(poke);
	const scope = withCancel(ctx);
	const locations = new WatchesOf(poke, scope.context);
	const switches = new WatchesOf(poke, scope.context);
	try {
		await Promise.all([
			pokeOnChange(from.held, poke, scope.context),
			pokeOnChange(from.harnesses, poke, scope.context),
		]);
		let last: AgentsFilesRead = READING;
		for (;;) {
			// A fresh wake before the read: a change while it runs reads again after it.
			wake = Promise.withResolvers<void>();
			const harness = from.harnesses.value;
			const holding = from.held.value;
			// No holding yet, or between two (`null`: the holding plugin's hand-over): what was shown stays.
			if (harness !== undefined && holding !== undefined && holding !== null) {
				await locations.follow(harness, [harness.locations]);
				const nearest = nearestOf(holding);
				const read = nearest === undefined ? undefined : withTicks(nearest.ref, "read");
				await switches.follow(
					read === undefined ? undefined : nearest?.ref,
					read === undefined ? [] : [read.serverGlobal, read.machineGlobal, read.workingFolder],
				);
				const next =
					nearest === undefined || read === undefined
						? NONE
						: await readFiles(
								from,
								harness,
								nearest,
								{
									serverGlobal: read.serverGlobal.value,
									machineGlobal: read.machineGlobal.value,
									workingFolder: read.workingFolder.value,
								},
								ctx,
							);
				if (!sameRead(next, last)) from.show(next);
				last = next;
			}
			await awaitWithContext(wake.promise, ctx);
		}
	} finally {
		stopReports();
		scope.cancel(new Error("prompt: the prompt context stopped"));
	}
}

/** The nearest AGENTS.md files thing the agents hold: the last of its kind's slot, as the part gets it. */
function nearestOf(holding: Holding): HeldThing<typeof AgentsFilesKind> | undefined {
	// The kind's slot holds only things of the kind (the harness gives the part this very list).
	return holding.things.get(AgentsFilesKind.name)?.at(-1) as HeldThing<typeof AgentsFilesKind> | undefined;
}

/**
 * The files `nearest` gives by `switches`, read now for the conversation; a read that fails is reported and answers
 * `failed`: the next change reads again.
 */
async function readFiles(
	from: Sources,
	harness: OpenHarness,
	nearest: HeldThing<typeof AgentsFilesKind>,
	switches: AgentsFilesSwitches,
	ctx: Context,
): Promise<AgentsFilesRead> {
	try {
		const { files, serverHome, sessionHome } = await from.loads.current(harness, from.conversation, switches, ctx);
		return {
			kind: "read",
			thing: nearest.thing,
			// The server's global file was read on the server's machine, the others on the session's.
			files: files.map(({ source, path }) => homeShort(path, source === "serverGlobal" ? serverHome : sessionHome)),
		};
	} catch (error) {
		if (ctx.abortSignal?.aborted === true) throw error;
		reportError("prompt: reading the AGENTS.md files for the prompt context", error, ctx);
		return FAILED;
	}
}

/** `path` with `home` (the home of the machine it was read on) shown as `~`; as it is outside it or with no home. */
function homeShort(path: string, home: string | undefined): string {
	if (home === undefined || home === "/") return path;
	if (path === home) return "~";
	return path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
}

/** Whether two reads show the same, field by field: an unchanged list keeps its value (no frame for the holders). */
function sameRead(a: AgentsFilesRead, b: AgentsFilesRead): boolean {
	if (a.kind !== "read" || b.kind !== "read") return a.kind === b.kind;
	return a.thing === b.thing && a.files.length === b.files.length && a.files.every((path, i) => path === b.files[i]);
}

/** A source the object reads again at each change of. */
type Watched = Watchable<unknown> | NativeWatchable<unknown>;

/** Calls `poke` at each change of `source` while `context` lasts. */
async function pokeOnChange(source: Watched, poke: () => void, context: Context): Promise<void> {
	const handle = await source.watch(context);
	handle.start(async () => poke());
}

/** The watches of the sources one value gives (a harness's locations, a thing's switches), kept while it stays. */
class WatchesOf {
	readonly #poke: () => void;
	readonly #context: Context;
	#of: object | undefined;
	#cancel: ((reason: unknown) => void) | undefined;

	constructor(poke: () => void, context: Context) {
		this.#poke = poke;
		this.#context = context;
	}

	/** Watches `sources` for `of`, the earlier value's watches ended; nothing when `of` is the one watched. */
	async follow(of: object | undefined, sources: readonly Watched[]): Promise<void> {
		if (of === this.#of) return;
		this.#cancel?.(new Error("prompt: another value to watch"));
		this.#of = of;
		const scope = withCancel(this.#context);
		this.#cancel = scope.cancel;
		await Promise.all(sources.map((source) => pokeOnChange(source, this.#poke, scope.context)));
	}
}
