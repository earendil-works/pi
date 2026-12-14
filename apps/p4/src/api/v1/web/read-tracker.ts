// Which read members a holder uses (page.md, "Holds"): `read` is what a hold follows and what renders its holder again,
// so a member a component reads and never uses costs it a render at each change of it. Each hook call (`useHeldEach`,
// and `useHeld`, `useThing`, `useWorkspace` over it) answers its ready holds through a `ReadTracker`: a wrapper per
// answer whose `held.data` is a `Proxy` over the shared data, recording each member got (in render, in an effect or a
// handler, in a child given `held` or `held.data`) and answering its value as it is; `can`, `plain` and the snapshot's
// `Resource` are the shared objects. The wrapper is made once per answer (kept by the answer, wherever it moves in the
// list), so it is new exactly when the answer is, and the array is new exactly when an element is: the identity rule
// holds per hook call.
// When the component unmounts (checked a microtask later, so a remount in the same commit checks nothing), and for
// every component still mounted when the page hides (`pagehide`), each member some ready answer offered and nothing
// got is reported once per page, component and member (`reportWarning`). The component is named by its registration
// where the base knows it (a kind's view or Settings part), else by the hook's call site: the first frame of a stack
// captured at the hook's first render outside the hooks (its file, `use…` functions), formatted only when a warning is
// reported. A page hold (`pageHold`) is tracked by none: it exists to keep a hold, with its follow set, for the page's
// life, so the first answer carries what later readers need, and reads members it never renders by design; the base
// renders it inside `untracked`, whose context turns tracking off for every hook below it. Base page code (`/v1/web`'s
// holds).

import { type ComponentType, createContext, createElement } from "react";
import { BACKGROUND_CONTEXT, type Contract, reportWarning } from "../index.ts";
import { RESOURCE, type Read } from "./access.ts";
import type { Hold } from "./held.ts";

/** A hold of any contract as the tracker wraps it: a ready one's `held` gets a recording `data`. */
type AnyHold = Hold<Contract, Read<Contract>>;

const NO_HOLDS: readonly AnyHold[] = [];

/** Who holds: a name the base gives, or the stack captured at the hook's first render, read only for a warning. */
export type Holder =
	| { readonly kind: "named"; readonly name: string }
	| { readonly kind: "site"; readonly site: Error; readonly contract: string };

/** One hook call's tracker (see the file's head): created at its first render, checked when it unmounts. */
export class ReadTracker {
	readonly #page: object;
	readonly #holder: Holder;
	/** The members some ready answer offered. */
	readonly #offered = new Set<string>();
	/** The members something got. */
	readonly #touched = new Set<string>();
	/** The answers wrapped last and their wrappers (the array answered while the answers are the same). */
	#answers: readonly AnyHold[] = NO_HOLDS;
	#wrapped: readonly AnyHold[] = NO_HOLDS;
	/** Each ready answer's wrapper, by the answer: one moved in the list keeps its wrapper. */
	readonly #wrappers = new WeakMap<AnyHold, AnyHold>();
	/** How many mounts are live (a remount in one commit unmounts and mounts again). */
	#mounts = 0;
	readonly #record: ProxyHandler<object>;

	constructor(page: object, holder: Holder) {
		this.#page = page;
		this.#holder = holder;
		const touched = this.#touched;
		this.#record = {
			get: (data, member, receiver) => {
				// A read member by name; anything else (a symbol a tool probes) records nothing.
				if (typeof member === "string" && Object.hasOwn(data, member)) touched.add(member);
				return Reflect.get(data, member, receiver);
			},
		};
	}

	/**
	 * `answers` with each ready one wrapped: an answer wrapped before keeps its wrapper, wherever it is in the list, and
	 * the array is the last one while every element is.
	 */
	wrap<H>(answers: readonly H[]): readonly H[] {
		const holds = answers as readonly AnyHold[];
		if (holds === this.#answers) return this.#wrapped as readonly H[];
		const wrapped = holds.map((hold) => this.#wrapOne(hold));
		const same = wrapped.length === this.#wrapped.length && wrapped.every((hold, at) => hold === this.#wrapped[at]);
		this.#answers = holds;
		if (!same) this.#wrapped = wrapped;
		return this.#wrapped as readonly H[];
	}

	/** Mounts the tracker; answers its unmount (`useEffect`'s setup and cleanup). */
	mount(): () => void {
		this.#mounts += 1;
		liveOf(this.#page).add(this);
		return () => {
			this.#mounts -= 1;
			queueMicrotask(() => {
				if (this.#mounts > 0) return;
				liveOf(this.#page).delete(this);
				this.check();
			});
		};
	}

	/** Reports each member offered and never got, once per page, holder and member. */
	check(): void {
		if (this.#offered.size === this.#touched.size) return;
		let name: string | undefined;
		const told = toldOf(this.#page);
		for (const member of this.#offered) {
			if (this.#touched.has(member)) continue;
			name ??= nameOf(this.#holder);
			const key = `${name}\u0000${member}`;
			if (told.has(key)) continue;
			told.add(key);
			reportWarning(
				`p4: ${name} reads "${member}" but never uses it: it re-renders on every change to it. Drop it from read.`,
				BACKGROUND_CONTEXT,
			);
		}
	}

	/** `hold` as this tracker answers it: a ready one with a recording `data` (made once per answer), the rest as they are. */
	#wrapOne(hold: AnyHold): AnyHold {
		if (hold.kind !== "ready") return hold;
		const known = this.#wrappers.get(hold);
		if (known !== undefined) return known;
		const { data, can, plain } = hold.held;
		for (const member of Object.keys(data)) this.#offered.add(member);
		// The snapshot's `Resource` with it: the wrapper names the same object (`useAction`).
		const held = { data: new Proxy<typeof data>(data, this.#record), can, plain, [RESOURCE]: hold.held[RESOURCE] };
		const wrapper: AnyHold = { kind: "ready", held, connection: hold.connection };
		this.#wrappers.set(hold, wrapper);
		return wrapper;
	}
}

/** Whether the hooks below track what they read: off under a page hold. */
export const Tracking = createContext(true);

/** `Hold` rendered with tracking off for every hook below it (a page hold: see the file's head). */
export function untracked(Hold: ComponentType): ComponentType {
	const Untracked = () => createElement(Tracking.Provider, { value: false }, createElement(Hold));
	Untracked.displayName = Hold.displayName ?? Hold.name;
	return Untracked;
}

/** A holder named by the base: a kind's view or Settings part by its registration. */
export function namedHolder(name: string): Holder {
	return { kind: "named", name };
}

/**
 * The holder of a hook of `contract` called from a component, by the stack at its first render (read only for a
 * warning).
 */
export function siteHolder(contract: string): Holder {
	return { kind: "site", site: new Error("p4: where a hold was taken"), contract };
}

/** A holder's name: its registration's, else its call site's first frame outside the hooks. */
function nameOf(holder: Holder): string {
	if (holder.kind === "named") return holder.name;
	const frames = (holder.site.stack ?? "").split("\n").slice(1).map(frameOf);
	const own = frames[0]?.file;
	const caller = frames.find(({ fn, file }) => file !== own && !/^(use[A-Z]|use$)/.test(fn) && fn !== "");
	// Every frame the hooks' own (a base component in the page's bundle): the contract it holds says which.
	if (caller === undefined) return `a component holding ${holder.contract}`;
	return caller.fn === "" ? caller.at : `${caller.fn} (${caller.at})`;
}

/**
 * One frame of a V8 stack: its function's name (`""` for none), its file (no `file://`) and where in it, line and column
 * (a minified bundle's lines are long: the column finds the code).
 */
function frameOf(stackLine: string): { readonly fn: string; readonly file: string; readonly at: string } {
	const line = stackLine.replace("file://", "");
	const named = /^\s*at (?:async )?(\S+) \((.*):(\d+):(\d+)\)$/.exec(line);
	if (named !== null) return { fn: named[1]!, file: named[2]!, at: `${named[2]}:${named[3]}:${named[4]}` };
	const bare = /^\s*at (?:async )?(.*):(\d+):(\d+)$/.exec(line);
	if (bare !== null) return { fn: "", file: bare[1]!, at: `${bare[1]}:${bare[2]}:${bare[3]}` };
	return { fn: "", file: "", at: line.trim() };
}

/** Each page's live trackers, checked at `pagehide`. */
const lives = new WeakMap<object, Set<ReadTracker>>();

/** `page`'s live trackers, its `pagehide` check started with the first. */
function liveOf(page: object): Set<ReadTracker> {
	let live = lives.get(page);
	if (live === undefined) {
		const made = new Set<ReadTracker>();
		live = made;
		lives.set(page, made);
		// A page that hides (a tab closed, a navigation away) unmounts nothing: what its mounted components never used
		// is reported now.
		window.addEventListener("pagehide", () => {
			for (const tracker of made) tracker.check();
		});
	}
	return live;
}

/** Each page's warnings told, by holder and member. */
const tolds = new WeakMap<object, Set<string>>();

/** `page`'s warnings told. */
function toldOf(page: object): Set<string> {
	let told = tolds.get(page);
	if (told === undefined) {
		told = new Set();
		tolds.set(page, told);
	}
	return told;
}
