// The skills lists a session's worker holds: one `SkillsList` per location a conversation of the session works at now
// (the open harness's `locations`, followed by the worker facet's object), held as the session's agents (the machine
// rule: Work on the machine) in a child of the skills part's effect context, so a hold ends with it, and its skills
// followed for as long as it is held. A location appearing is held at once (a move warms the new place's list), one
// left is let go: its child context ends, so nothing of it stays (a move back and forth keeps no listener per move). The server finds the skills and follows them (a
// skill created or removed changes the list); the worker only reads what arrived last: the prompt's section and the
// `@` mention's expansion ask for the list of a conversation's location, waiting for its first look. A location asked
// for before the follower heard of it (a run pinned before `locations` changed) is held at once, kept by the next sync
// if a conversation works there.

import {
	awaitWithContext,
	type Context,
	followMembers,
	type Reference,
	until,
	type WorkspaceId,
	withCancel,
} from "@earendil-works/p4/v1";
import type { ConversationKey, Location } from "@earendil-works/p4/v1/harness";
import { hold } from "@earendil-works/p4/v1/worker";
import type { OpenHarness, SessionObjects } from "@earendil-works/p4/v1/worker/harness";
import { locationKey } from "./listed-location.ts";
import { type SkillRow, SkillsList } from "./skills-list.ts";

/** One held list, and the end of its hold (its child context's). */
type Held = { readonly ref: Reference<typeof SkillsList>; readonly release: () => void };

/** Where the lists are held: the session's workspace, and the context that ends them. */
type Holder = { readonly workspace: WorkspaceId; readonly context: Context };

/** The worker's skills lists (see the file's head). */
export class SkillsHeld {
	#harness: OpenHarness | undefined;
	/** The locations the conversations work at, by key. */
	#wanted: ReadonlyMap<string, Location> = new Map();
	#holder: Holder | undefined;
	readonly #held = new Map<string, Held>();
	/** Settles once the locations were synced and a holder given: what is held is what the conversations want. */
	readonly #synced = Promise.withResolvers<void>();
	readonly #holding = Promise.withResolvers<void>();

	/** Takes `harness` (a reload's new one; `undefined`: none) for where each conversation works. */
	attach(harness: OpenHarness | undefined): void {
		this.#harness = harness;
	}

	/** Holds a list for each location of `locations` not held, lets go of those no conversation works at any more. */
	sync(locations: Readonly<Record<ConversationKey, Location>>): void {
		this.#wanted = new Map(Object.values(locations).map((location) => [locationKey(location), location]));
		this.#reconcile();
		this.#synced.resolve();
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
		this.#reconcile();
		this.#holding.resolve();
	}

	/**
	 * Resolves once the conversations' locations are known, the lists held, and each had its first look (or was
	 * refused): the part's readiness, so the first request lists its skills; rejects when `context` ends.
	 */
	async ready(context: Context): Promise<void> {
		await awaitWithContext(Promise.all([this.#synced.promise, this.#holding.promise]), context);
		await Promise.all([...this.#held.values()].map(({ ref }) => looked(ref, context)));
	}

	/** Where `conversation` works now; `undefined` while no harness is open or it works nowhere. */
	location(conversation: ConversationKey, context: Context): Promise<Location | undefined> {
		return this.#harness?.location(conversation, context) ?? Promise.resolve(undefined);
	}

	/**
	 * The skills found at `location`, in the order found, once its list had its first look; `undefined` when nothing
	 * holds lists (no effect) or the agents may not have it (no Work there), the machine can't be reached, or it went
	 * away.
	 */
	async at(location: Location, context: Context): Promise<readonly SkillRow[] | undefined> {
		const held = this.#heldAt(location);
		if (held === undefined) return undefined;
		const { ref } = held;
		await looked(ref, context);
		if (ref.state.value.kind !== "live" || ref.status.value !== "found") return undefined;
		return (await until(ref.skills, () => true, context)).rows;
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

	/** Holds the wanted lists not held, while a holder is there; lets go of those not wanted. */
	#reconcile(): void {
		for (const [key, { release }] of this.#held) {
			if (this.#wanted.has(key)) continue;
			release();
			this.#held.delete(key);
		}
		const holder = this.#holder;
		if (holder === undefined) return;
		for (const [key, location] of this.#wanted)
			if (!this.#held.has(key)) this.#held.set(key, this.#holdNow(location, holder));
	}

	/**
	 * `location`'s list, held as the session's agents, its skills followed, until it is let go or `holder`'s context
	 * ends (a child context of it, ended at the let go).
	 */
	#holdNow({ machine, folder }: Location, holder: Holder): Held {
		const child = withCancel(holder.context);
		const ref = hold(SkillsList, { workspace: holder.workspace, machine, folder }, child.context);
		followMembers(ref, SKILLS);
		return { ref, release: () => child.cancel() };
	}
}

/** What a held list is followed for: its skills (a list reads only while followed). */
const SKILLS = ["skills"];

/** Resolves once `ref` had its first look, or isn't live (refused, ended); rejects when `context` ends. */
async function looked(ref: Held["ref"], context: Context): Promise<void> {
	const state = await until(ref.state, (value) => value.kind !== "loading", context);
	if (state.kind === "live") await until(ref.status, (status) => status !== "reading", context);
}
