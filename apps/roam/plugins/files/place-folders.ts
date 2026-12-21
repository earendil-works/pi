// `PlaceFoldersOf { workspace, machine }` served: every place kind's folders source (`PlaceFolders`) followed for one
// place and machine, their folders together, each once, sorted, the same array while the set is the same.
//
// Each source is held for itself (`host.hold`, as the server: a follow's attachment has a plain context, no `ctx.get`)
// and has a state of its own: waiting for its first outcome, folders, failed or ended. A source that failed or ended
// counts as none (Read reaches less, never more) and never fails the member; one that recovers is told by the change of
// the set it makes. The registry is followed by this attachment too: a source contributed is held, and the set told,
// once its first outcome came; one withdrawn or replaced (a reload contributes a new entry) is let go of only then, so
// no change of a source that stays is lost meanwhile, and a reload finding the same folders keeps the same array.

import {
	type Context,
	type FacetHost,
	type FolderPath,
	type FollowAttachment,
	type FollowObserver,
	type Host,
	type PiRoamPrincipal,
	type Reference,
	type RefState,
	type RegistryValue,
	type TableItem,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import {
	PlaceFolders,
	type PlaceFoldersEntry,
	PlaceFoldersOf,
	type PlaceFoldersSource,
	type ReachAt,
	sameFolders,
} from "./contract.server.ts";

/** How long a place's folders stay followed after their last holder: a review's calls one after another find them warm. */
const LINGER_MS = 60_000;

/** Serves `PlaceFoldersOf` on `host`. */
export function servePlaceFoldersOf(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		PlaceFoldersOf,
		({ workspace, machine }, self) => {
			const entries = self.registry(PlaceFolders);
			const runtime = self.registry(ServerRuntime);
			return {
				folders: self.follow((observer, context) =>
					new PlaceSources(runtime.value.host, entries, { workspace, machine }, observer).attach(context),
				),
			};
		},
		{ linger: LINGER_MS },
	);
}

/** The registry's value: the entries by workspace kind. */
type Entries = ReadonlyMap<string, TableItem<PlaceFoldersEntry>>;

/** One source's state: before its first outcome, its folders, or failed or ended (none: Read reaches less). */
type SourceState =
	| { readonly kind: "waiting" }
	| { readonly kind: "folders"; readonly folders: readonly FolderPath[] }
	| { readonly kind: "failed" }
	| { readonly kind: "ended" };

const WAITING: SourceState = { kind: "waiting" };
const FAILED: SourceState = { kind: "failed" };
const ENDED: SourceState = { kind: "ended" };

/** No folders: one value. */
const NONE: FolderPath[] = [];

/** A held source's reference, and the watches of its `folders` and of its state. */
type SourceRef = Reference<PlaceFoldersSource>;
type FoldersWatch = Awaited<ReturnType<SourceRef["folders"]["watch"]>>;
type StateWatch = Awaited<ReturnType<SourceRef["state"]["watch"]>>;

/**
 * One attachment of a place's folders: the registry followed, each source held with its state, the set told to
 * `observer` at each change.
 */
class PlaceSources {
	readonly #host: Host<PiRoamPrincipal>;
	readonly #entries: RegistryValue<Entries>;
	readonly #at: ReachAt;
	readonly #observer: FollowObserver<unknown>;
	readonly #held = new Map<PlaceFoldersSource, HeldSource>();
	/** The set told last. */
	#told: FolderPath[] = NONE;
	/** The registry's changes, taken one at a time. */
	#changing: Promise<void> = Promise.resolve();
	#context: Context | undefined;
	/** Whether the attachment's first value was given: a change before it is in that value. */
	#attached = false;

	constructor(
		host: Host<PiRoamPrincipal>,
		entries: RegistryValue<Entries>,
		at: ReachAt,
		observer: FollowObserver<unknown>,
	) {
		this.#host = host;
		this.#entries = entries;
		this.#at = at;
		this.#observer = observer;
	}

	/** Attaches: the sources now held and their first outcomes in, the set; the registry followed from then on. */
	async attach(parent: Context): Promise<FollowAttachment<FolderPath[]>> {
		const { context, cancel } = withCancel(parent);
		this.#context = context;
		const registry = await this.#entries.watch(context);
		await this.#take(registry.value);
		this.#told = this.#together();
		this.#attached = true;
		registry.start(async (call) => {
			// A registry that failed keeps the sources held as they are until its next value.
			if (call.kind === "value") this.#change(call.value);
		});
		return {
			value: this.#told,
			detach: () => {
				cancel();
				void registry.stop();
				for (const held of this.#held.values()) held.release();
				this.#held.clear();
			},
		};
	}

	/** Takes registry value `entries` after the changes before it. */
	#change(entries: Entries): void {
		this.#changing = this.#changing.then(async () => {
			await this.#take(entries);
			this.#tell();
		});
	}

	/**
	 * Holds the sources `entries` names that aren't held yet and waits for their first outcomes, then lets go of those
	 * it no longer names: the ones that stay are followed throughout.
	 */
	async #take(entries: Entries): Promise<void> {
		const sources = new Set([...entries.values()].map((item) => item.value.source));
		const added: HeldSource[] = [];
		for (const source of sources) {
			if (this.#held.has(source)) continue;
			const held = new HeldSource(this.#host, source, this.#at, () => this.#tell(), this.#context!);
			this.#held.set(source, held);
			added.push(held);
		}
		await Promise.all(added.map((held) => held.settled));
		for (const [source, held] of this.#held) {
			if (sources.has(source)) continue;
			held.release();
			this.#held.delete(source);
		}
	}

	/** Tells the set when it changed. */
	#tell(): void {
		if (!this.#attached) return;
		const next = this.#together();
		if (sameFolders(this.#told, next)) return;
		this.#told = next;
		this.#observer.advance({ kind: "value", value: next, ops: [["r", next]], retired: false }, this.#context!);
	}

	/** The held sources' folders together, each once, sorted (by UTF-16 code unit, as Chord compares). */
	#together(): FolderPath[] {
		const all = new Set<FolderPath>();
		for (const held of this.#held.values()) {
			if (held.state.kind === "folders") for (const folder of held.state.folders) all.add(folder);
		}
		return all.size === 0 ? NONE : [...all].sort();
	}
}

/**
 * One source held for a place (as the server), its state followed: the reference's (failed, ended, live again) and its
 * `folders` member's (a value, a failure, the watch's end). `settled` resolves at its first outcome.
 */
class HeldSource {
	state: SourceState = WAITING;
	readonly settled: Promise<void>;
	readonly #ref: SourceRef;
	readonly #changed: () => void;
	readonly #settle: () => void;
	#folders: FoldersWatch | undefined;
	#stateWatch: StateWatch | undefined;
	#released = false;

	constructor(
		host: Host<PiRoamPrincipal>,
		source: PlaceFoldersSource,
		at: ReachAt,
		changed: () => void,
		context: Context,
	) {
		this.#ref = host.hold(source, at, context, { follow: "all" });
		this.#changed = changed;
		const settled = Promise.withResolvers<void>();
		this.settled = settled.promise;
		this.#settle = settled.resolve;
		void this.#followState(context);
		void this.#followFolders(context);
	}

	/** Lets go of the source: its watches stopped, its reference released. */
	release(): void {
		this.#released = true;
		void this.#folders?.stop();
		void this.#stateWatch?.stop();
		this.#ref.release();
	}

	/** Follows the reference's state: failed or ended counts as none, live again as the member's value. */
	async #followState(context: Context): Promise<void> {
		const watch = await this.#ref.state.watch(context);
		this.#stateWatch = watch;
		this.#onState(watch.value);
		watch.start(async (call) => {
			if (call.kind === "value") this.#onState(call.value);
		});
	}

	/**
	 * The reference's state: failed or ended counts as none; live again after a failure, the member's value as its watch
	 * last had it (one equal to it sends no call); loading (a link down, an object restarting) keeps the folders as they
	 * were, so a reload finding the same ones changes nothing.
	 */
	#onState(state: RefState): void {
		if (state.kind === "failed") this.#set(FAILED);
		else if (state.kind === "ended") this.#set(ENDED);
		else if (state.kind === "live" && this.#folders !== undefined && this.state.kind === "failed") {
			this.#set({ kind: "folders", folders: this.#folders.value });
		}
	}

	/** Follows `folders`: its values, its failures (none until its next value), and its watch's end (ended). */
	async #followFolders(context: Context): Promise<void> {
		let watch: FoldersWatch;
		try {
			// Waits for a first value through failures: the reference's state tells those meanwhile.
			watch = await this.#ref.folders.watch(context);
		} catch {
			// The source ended before a first value, or this was let go of.
			this.#set(ENDED);
			return;
		}
		this.#folders = watch;
		if (this.#released) {
			await watch.stop();
			return;
		}
		this.#set({ kind: "folders", folders: watch.value });
		watch.start(async (call) => {
			this.#set(call.kind === "value" ? { kind: "folders", folders: call.value } : FAILED);
		});
		void watch.closed.then((end) => {
			if (end.kind !== "stopped" && end.kind !== "aborted") this.#set(ENDED);
		});
	}

	#set(state: SourceState): void {
		if (this.#released) return;
		this.state = state;
		this.#settle();
		this.#changed();
	}
}
