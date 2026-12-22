// The skills lists a session's worker holds: one `SkillsList` per location a conversation of the session works at now.
// Each is held as the session's agents (the machine rule: Work on the machine) in a child of the skills part's effect
// context, so a hold ends with it. A location appearing is held at once (a move warms the new place's list); one left
// is let go with its child context, so a move back and forth keeps no listener per move. The server finds and follows
// the skills; the worker only reads what arrived last. A location asked for before the follower heard of it (a request
// prepared before `locations` changed) is held at once, kept by the next sync if a conversation works there.

import {
	awaitWithContext,
	type Context,
	type NativeWatchable,
	type Reference,
	until,
	type WorkspaceId,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import type { ConversationKey, Location } from "@earendil-works/pi-roam/v1/harness";
import { hold } from "@earendil-works/pi-roam/v1/worker";
import type { OpenHarness, SessionObjects } from "@earendil-works/pi-roam/v1/worker/harness";
import { locationKey } from "./listed-location.ts";
import { type Skill, SkillsList } from "./skills-list.ts";

/** One held list, and the end of its hold (its child context's). */
type Held = { readonly ref: Reference<typeof SkillsList>; readonly release: () => void };

/** Where the lists are held: the session's workspace, and the context that ends them. */
type Holder = { readonly workspace: WorkspaceId; readonly context: Context };

/** The registry of the open harness (`SessionHarness`): `undefined` while none is open. */
type Harnesses = NativeWatchable<OpenHarness | undefined>;

/** The worker's skills lists (see the file's head). */
export class SkillsHeld {
	/** Where the open harness is read (`attach`); let go of at `close`. */
	#harnesses: Harnesses | undefined;
	#holder: Holder | undefined;
	readonly #held = new Map<string, Held>();
	/** Settle once the harness registry was handed over and once a holder was given, for good. */
	readonly #attached = Promise.withResolvers<void>();
	readonly #holding = Promise.withResolvers<void>();

	/** Takes `harnesses` (the registry of the open harness), read for where each conversation works. */
	attach(harnesses: Harnesses): void {
		this.#harnesses = harnesses;
		this.#attached.resolve();
	}

	/** Lets go of the harness (the object's end); the lists held end with their holder. */
	close(): void {
		this.#harnesses = undefined;
	}

	/**
	 * Holds a list for each location the open harness's conversations work at now, lets go of the others (every one
	 * while none is open). It reads the locations itself, so a late caller never brings back earlier ones.
	 */
	sync(): void {
		const locations = Object.values(this.#harnesses?.value?.locations.value ?? {});
		const wanted = new Set(locations.map((location) => locationKey(location)));
		for (const [key, { release }] of this.#held) {
			if (wanted.has(key)) continue;
			release();
			this.#held.delete(key);
		}
		for (const location of locations) this.#heldAt(location);
	}

	/**
	 * Holds the lists as the agents of `objects`' session until `context` ends (the skills part's effect context: its
	 * end lets every list go, and the next effect holds them again).
	 */
	hold(objects: SessionObjects, context: Context): void {
		const holder: Holder = { workspace: objects.here.info.value.workspace, context };
		this.#holder = holder;
		// Held under the earlier context, which lets them go at its end.
		this.#held.clear();
		context.abortSignal?.addEventListener(
			"abort",
			() => {
				if (this.#holder !== holder) return;
				this.#holder = undefined;
				this.#held.clear();
			},
			{ once: true },
		);
		this.sync();
		this.#holding.resolve();
	}

	/**
	 * Resolves once a holder is given and each list of the locations the open harness's conversations work at now had its
	 * first look or was refused before it: the part's readiness, which the open harness asks for, so the first request
	 * lists its skills; rejects when `context` ends (one refused while its first look runs is waited for until then).
	 */
	async ready(context: Context): Promise<void> {
		await awaitWithContext(Promise.all([this.#attached.promise, this.#holding.promise]), context);
		// Now, not when the follower hears of the locations: that comes later than the settings that changed them.
		this.sync();
		await Promise.all([...this.#held.values()].map(({ ref }) => looked(ref, context)));
	}

	/** Where `conversation` works now; `undefined` while no harness is open or it works nowhere. */
	location(conversation: ConversationKey, context: Context): Promise<Location | undefined> {
		return this.#harnesses?.value?.location(conversation, context) ?? Promise.resolve(undefined);
	}

	/**
	 * The skills found at `location`, in the order found, once its list had its first look; `undefined` when nothing
	 * holds lists (no effect) or the agents may not have it (no Work there), the machine can't be reached, or it went
	 * away.
	 */
	async at(location: Location, context: Context): Promise<readonly Skill[] | undefined> {
		const held = this.#heldAt(location);
		if (held === undefined) return undefined;
		const { ref } = held;
		const look = await looked(ref, context);
		// Read again: the list may have been let go of (a move) or refused after its look was found, before this goes on.
		return ref.state.value.kind === "live" && look?.kind === "found" ? look.skills : undefined;
	}

	/** `location`'s list: held already, or held now when a holder is there. */
	#heldAt(location: Location): Held | undefined {
		const key = locationKey(location);
		const held = this.#held.get(key);
		if (held !== undefined || this.#holder === undefined) return held;
		const made = this.#holdNow(location, this.#holder);
		this.#held.set(key, made);
		return made;
	}

	/**
	 * `location`'s list, held as the session's agents until it is let go or `holder`'s context ends (a child context of
	 * it, ended at the let go).
	 */
	#holdNow({ machine, folder }: Location, holder: Holder): Held {
		const child = withCancel(holder.context);
		const ref = hold(SkillsList, { workspace: holder.workspace, machine, folder }, child.context);
		return { ref, release: () => child.cancel() };
	}
}

/**
 * `ref`'s first look, once it had one; `undefined` when it was refused or ended before; rejects when `context` ends,
 * also for one refused while its first look runs.
 */
async function looked(ref: Held["ref"], context: Context) {
	const state = await until(ref.state, (value) => value.kind !== "loading", context);
	return state.kind === "live" ? until(ref.looked, ({ kind }) => kind !== "reading", context) : undefined;
}
