// For a list without React: `List: withoutReact(mount)`. The list gets an element to fill and the chat (`Chat`), and asks
// for a row's content to be put into an element of its own; the rows stay the app's components, drawn there through portals.
//
// A row is in its element as `render` returns. Calls from the list may come at any time but inside React's own
// commit, so the bridge tells it of changes in a microtask after one: still before the frame is painted.

import { memo, type ReactNode, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal, flushSync } from "react-dom";
import column from "../plugins/transcript/column.module.css";
import stays from "./lists/stays.module.css";
import type { ListPlug, ListProps } from "./plug.ts";

/**
 * The classes of the app's column, for the two elements the rows lie in (`host` around `column`) and for a row's own
 * element, which `render` sets: a row as wide as the column with its padding, 8 px above and below.
 */
export const LOOK = { host: column.host!, column: column.column!, row: stays.row! } as const;

/** What changed: the keys (a page came, rows at the end came or went), or one row's content. A growing answer changes only its height: observe it. */
export type Change = { readonly kind: "rows" } | { readonly kind: "row"; readonly key: string } | { readonly kind: "growing" };

export interface Chat {
	/** The loaded rows' keys, oldest first; the first is `edge`, the chat's upper edge, which stays. */
	keys(): readonly string[];
	/** Puts row `key`'s content into `into` (and its class and `data-row-key` on it); the answer takes it out again. */
	render(key: string, into: HTMLElement): () => void;
	/** Runs `all`'s calls of `render` as one: the rows are there as `batch` returns. */
	batch(all: () => void): void;
	/** Whether older entries are left to load, and asks for a page of them (again while one is out: nothing). */
	more(): boolean;
	loadEarlier(): void;
	/** Whether rows at the end may grow: a run goes on, or its text still appears. */
	growing(): boolean;
	on(hear: (change: Change) => void): () => void;
}

/** A mounted list. `place` and `restore`: where the reader is, as the list itself writes it down. */
export interface Mounted {
	toEnd(): void;
	place(): unknown;
	restore(place: unknown): void;
	destroy(): void;
	/** Whether it follows its end now. */
	following?(): boolean;
}

export type Mount = (host: HTMLElement, chat: Chat) => Mounted;

/** The list as mounted last, for the bench and the console. */
let mounted: Mounted | undefined;

/** `mount`'s list as a plug's `List`; its `following` for the plug: `following: () => mountedList()?.following?.() ?? false`. */
export function withoutReact(mount: Mount): ListPlug["List"] {
	return function WithoutReact<R extends { readonly key: string }>(props: ListProps<R>) {
		const host = useRef<HTMLDivElement>(null);
		const [bridge] = useState(() => new Bridge<R>(props));
		const drawn = useSyncExternalStore(bridge.subscribe, bridge.drawn);
		useLayoutEffect(() => bridge.take(props));
		useLayoutEffect(() => {
			const element = host.current!;
			let gone = false;
			// After this commit: the list may draw rows at once.
			queueMicrotask(() => {
				if (gone) return;
				mounted = mount(element, bridge);
				props.scrollerRef?.(element.querySelector("[data-transcript-scroller]"));
			});
			return () => {
				gone = true;
				props.scrollerRef?.(null);
				mounted?.destroy();
				mounted = undefined;
			};
			// biome-ignore lint/correctness/useExhaustiveDependencies: once per list.
		}, []);
		return (
			<>
				<div className={stays.list} ref={host} />
				{drawn.map(({ key, into }) => {
					const row = bridge.row(key);
					return row === undefined ? null : createPortal(<Content renderRow={props.renderRow} row={row} />, into, key);
				})}
			</>
		);
	};
}

export function mountedList(): Mounted | undefined {
	return mounted;
}

const Content = memo(function Content<R>(props: {
	readonly row: R;
	readonly renderRow: (row: R, visit: object | undefined) => ReactNode;
}) {
	return props.renderRow(props.row, undefined);
}) as <R>(props: { readonly row: R; readonly renderRow: (row: R, visit: object | undefined) => ReactNode }) => ReactNode;

type Drawn = { readonly key: string; readonly into: HTMLElement };

class Bridge<R extends { readonly key: string }> implements Chat {
	#props: ListProps<R>;
	#keys: readonly string[];
	#rows: ReadonlyMap<string, R>;
	#drawn: readonly Drawn[] = [];
	#batching = false;
	readonly #renders = new Set<() => void>();
	readonly #hears = new Set<(change: Change) => void>();

	constructor(props: ListProps<R>) {
		this.#props = props;
		this.#rows = new Map(props.rows.map((row) => [row.key, row]));
		this.#keys = props.rows.map(({ key }) => key);
	}

	/** Takes the props a commit drew with, and tells the list after it. */
	take(props: ListProps<R>): void {
		const before = this.#props;
		this.#props = props;
		const changes: Change[] = [];
		if (before.rows !== props.rows) {
			const held = this.#rows;
			this.#rows = new Map(props.rows.map((row) => [row.key, row]));
			const keys = props.rows.map(({ key }) => key);
			for (const [key, row] of this.#rows) if (held.has(key) && held.get(key) !== row) changes.push({ kind: "row", key });
			if (keys.length !== this.#keys.length || keys.some((key, n) => key !== this.#keys[n])) {
				this.#keys = keys;
				changes.unshift({ kind: "rows" });
			}
		}
		if (before.growing !== props.growing) changes.push({ kind: "growing" });
		if (changes.length > 0)
			queueMicrotask(() => {
				for (const change of changes) for (const hear of this.#hears) hear(change);
			});
	}

	row(key: string): R | undefined {
		return this.#rows.get(key) ?? this.#props.rows.find((row) => row.key === key);
	}

	readonly subscribe = (render: () => void): (() => void) => {
		this.#renders.add(render);
		return () => this.#renders.delete(render);
	};

	readonly drawn = (): readonly Drawn[] => this.#drawn;

	keys(): readonly string[] {
		return this.#keys;
	}

	render(key: string, into: HTMLElement): () => void {
		into.classList.add(LOOK.row);
		into.dataset.rowKey = key;
		const drawn = { key, into };
		this.#draw([...this.#drawn.filter((each) => each.key !== key), drawn]);
		return () => this.#draw(this.#drawn.filter((each) => each !== drawn));
	}

	batch(all: () => void): void {
		if (this.#batching) return all();
		this.#batching = true;
		try {
			all();
		} finally {
			this.#batching = false;
			this.#flush();
		}
	}

	#draw(drawn: readonly Drawn[]): void {
		this.#drawn = drawn;
		if (!this.#batching) this.#flush();
	}

	#flush(): void {
		flushSync(() => {
			for (const render of this.#renders) render();
		});
	}

	more(): boolean {
		return this.#props.earlier;
	}

	loadEarlier(): void {
		if (this.#props.earlier) this.#props.onEarlier();
	}

	growing(): boolean {
		return this.#props.growing;
	}

	on(hear: (change: Change) => void): () => void {
		this.#hears.add(hear);
		return () => this.#hears.delete(hear);
	}
}
