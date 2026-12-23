// The page stand-ins' media queries (`matchMedia`, which jsdom lacks), from the stand-in's viewport and colour scheme.
// One for the process, as the page's own query for its form is (`useNarrowViewport` makes its list once per process): the
// lists listened to are kept while they have listeners, so a page stand-in's change reaches a list an earlier one made;
// a page stand-in's end lets go of every listener.

import type { Viewport } from "../browser.ts";

/** What the queries answer from: the viewport and its colour scheme. */
export type MediaState = { readonly viewport: Viewport; readonly colorScheme: "light" | "dark" };

/** The process's media: the state now and the lists listened to. */
export class StandInMedia {
	#state: MediaState;
	readonly #heard = new Set<StandInMediaList>();

	constructor(state: MediaState) {
		this.#state = state;
	}

	/** The state the queries answer from now. */
	get state(): MediaState {
		return this.#state;
	}

	/** `matchMedia(query)`: a list answering `query` from this media. */
	readonly matchMedia = (query: string): StandInMediaList => new StandInMediaList(query, this);

	/** Sets the state: each list listened to whose answer changes tells its listeners. */
	set(state: MediaState): void {
		this.#state = state;
		for (const list of [...this.#heard]) list.changed();
	}

	/**
	 * The page stand-in using the media ended: every list listened to lets go of its listeners, so none fires for the
	 * next page's media (each list stays usable: a component of the next page subscribes afresh).
	 */
	end(): void {
		for (const list of this.#heard) list.forget();
		this.#heard.clear();
	}

	/** `list` has listeners now (`heard`), or none any more. */
	heard(list: StandInMediaList, heard: boolean): void {
		if (heard) this.#heard.add(list);
		else this.#heard.delete(list);
	}
}

/** One media query's list (`MediaQueryList`'s members a page uses). */
export class StandInMediaList {
	readonly media: string;
	onchange: ((event: { readonly matches: boolean; readonly media: string }) => void) | null = null;
	readonly #from: StandInMedia;
	readonly #listeners = new Set<(event: { readonly matches: boolean; readonly media: string }) => void>();
	/** The answer its listeners were last told of, from their first one's arrival (a change crossing it is told). */
	#told: boolean;

	constructor(media: string, from: StandInMedia) {
		this.media = media;
		this.#from = from;
		this.#told = answers(media, from.state);
	}

	/** Whether the query matches now (read at each call, as a browser's list answers). */
	get matches(): boolean {
		return answers(this.media, this.#from.state);
	}

	addEventListener(_type: "change", listener: (event: { readonly matches: boolean; readonly media: string }) => void) {
		if (this.#listeners.size === 0) this.#told = this.matches;
		this.#listeners.add(listener);
		this.#from.heard(this, true);
	}

	removeEventListener(
		_type: "change",
		listener: (event: { readonly matches: boolean; readonly media: string }) => void,
	) {
		this.#listeners.delete(listener);
		if (this.#listeners.size === 0) this.#from.heard(this, false);
	}

	/** Lets go of every listener (`StandInMedia.end`). */
	forget(): void {
		this.#listeners.clear();
		this.onchange = null;
	}

	/** The media changed: tells the listeners when this query's answer did. */
	changed(): void {
		const matches = this.matches;
		if (matches === this.#told) return;
		this.#told = matches;
		const event = { matches, media: this.media };
		this.onchange?.(event);
		for (const listener of [...this.#listeners]) listener(event);
	}
}

/** Pixels per `rem`: the browser's default root font size. */
const REM = 16;

/** Whether `query` matches in `state`: conditions joined by `and`, or by `or`, any of them a group in parentheses. */
function answers(query: string, state: MediaState): boolean {
	const text = query.trim();
	const either = parts(text, " or ");
	if (either.length > 1) return either.some((part) => answers(part, state));
	const all = parts(text, " and ");
	if (all.length > 1) return all.every((part) => answers(part, state));
	return text.startsWith("((") ? answers(text.slice(1, -1), state) : holds(text, state);
}

/** `text` cut at each `joint` that stands outside parentheses. */
function parts(text: string, joint: string): string[] {
	const found: string[] = [];
	let from = 0;
	let depth = 0;
	for (let at = 0; at < text.length; at++) {
		if (text[at] === "(") depth++;
		else if (text[at] === ")") depth--;
		else if (depth === 0 && text.startsWith(joint, at)) {
			found.push(text.slice(from, at));
			from = at + joint.length;
		}
	}
	return [...found, text.slice(from)];
}

/** Whether one parenthesized condition holds in `state` (the screen a phone's page fills, so its size the viewport's). */
function holds(condition: string, { viewport, colorScheme }: MediaState): boolean {
	const range = /^\(\s*(?:device-)?(width|height)\s*(<=|>=|<|>)\s*([\d.]+)(px|rem)\s*\)$/.exec(condition);
	if (range !== null)
		return compared(range[1] === "width" ? viewport.width : viewport.height, range[2]!, length(range[3]!, range[4]!));
	const feature = /^\(\s*([a-z-]+)\s*:\s*([a-z\d.-]+?)(px|rem)?\s*\)$/.exec(condition);
	if (feature === null) return false;
	const [, name, value, unit] = feature;
	switch (name) {
		case "min-width":
			return viewport.width >= length(value!, unit ?? "px");
		case "max-width":
			return viewport.width <= length(value!, unit ?? "px");
		case "prefers-color-scheme":
			return value === colorScheme;
		case "pointer":
			return value === (viewport.phone ? "coarse" : "fine");
		case "hover":
			return value === (viewport.phone ? "none" : "hover");
		default:
			return false;
	}
}

/** `value` of `unit` in pixels. */
function length(value: string, unit: string): number {
	return Number(value) * (unit === "rem" ? REM : 1);
}

/** `side` against `bound` by `op`. */
function compared(side: number, op: string, bound: number): boolean {
	switch (op) {
		case "<":
			return side < bound;
		case "<=":
			return side <= bound;
		case ">":
			return side > bound;
		default:
			return side >= bound;
	}
}
