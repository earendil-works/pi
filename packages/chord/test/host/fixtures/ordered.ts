// A world for lists over an ordered source (ERNDL-1317): a runtime that keeps rows in a member's order (as the things
// layer's access index does), a provider of the ordered member over it, and screens listing it.

import { type Context, BACKGROUND_CONTEXT as context } from "../../../src/context/index.ts";
import { bool, listOf, local, method, obj, ordered, type Static, str } from "../../../src/contracts/index.ts";
import type { Op } from "../../../src/delta/index.ts";
import {
	createHost,
	defineFacet,
	type FollowAttach,
	type FollowAttachment,
	type FollowObserver,
	type Host,
	type HostError,
	sortedSplices,
} from "../../../src/host/index.ts";
import type { OrderedAttaching } from "../../../src/host/ordered-source.ts";
import { following } from "../../support.ts";

export const Row = obj({ id: str(), name: str(), hidden: bool() });
export type Row = Static<typeof Row>;

/** Rows by `hidden` (shown ones first), then name, then id. */
export const Rows = ordered(Row, { key: ["id"], order: ["hidden", "name"] });

/** The provider: one source per group, its rows the runtime's. */
export const Source = local("app.source", {
	version: 1,
	params: { group: str() },
	members: { rows: Rows, touch: method() },
});

/** A screen: one list of a group's rows. */
export const Screen = local("app.screen", {
	version: 1,
	params: { view: str(), group: str() },
	members: { list: listOf(Row), more: method() },
});

/** An observer the runtime calls while attached. */
type Observation = { readonly observer: FollowObserver<unknown> };

/**
 * A runtime keeping one group's rows sorted by `Rows`: its rows change whole (`set`, ops by `sortedSplices`) or by the
 * ops a test gives (`change`); it counts attachments and detaches, and may refuse attaching.
 */
export class Runtime {
	rows: Row[];
	/** The attached observers (a detached one is let go of, as a runtime must). */
	readonly attached: Observation[] = [];
	attaches = 0;
	detaches = 0;
	/** What the next attachments do: resolve (at once, or once `gate` resolves), reject, or answer `undefined`. */
	refuse: "no" | "reject" | "absent" = "no";
	gate: Promise<void> | undefined;

	constructor(rows: Row[] = []) {
		this.rows = sorted(rows);
	}

	readonly attach = async (
		observer: FollowObserver<unknown>,
		_context: Context,
	): Promise<FollowAttachment<Row[]> | undefined> => {
		this.attaches++;
		if (this.gate !== undefined) await this.gate;
		if (this.refuse === "reject") throw new Error("the index is down");
		if (this.refuse === "absent") return undefined;
		const observation: Observation = { observer };
		this.attached.push(observation);
		return {
			value: this.rows,
			detach: () => {
				this.attached.splice(this.attached.indexOf(observation), 1);
				this.detaches++;
			},
		};
	};

	/** The rows become `next` (sorted here): one call with the ops `sortedSplices` gives. */
	set(next: Row[]): Op[] {
		const after = sorted(next);
		const ops = sortedSplices(this.rows, after, Rows);
		this.rows = after;
		this.tell(ops);
		return ops;
	}

	/** The rows become `next` (as given, already sorted), told with `ops`. */
	change(next: Row[], ops: Op[]): void {
		this.rows = next;
		this.tell(ops);
	}

	/** A failure call to every attached observer. */
	fail(error: unknown): void {
		for (const { observer } of [...this.attached]) observer.advance({ kind: "failed", error }, context);
	}

	/** Ends every attached observer. */
	end(end: { readonly kind: "ended" } | { readonly kind: "failed"; readonly error: unknown }): void {
		for (const { observer } of [...this.attached]) observer.end(end);
	}

	tell(ops: Op[]): void {
		for (const { observer } of [...this.attached]) {
			observer.advance({ kind: "value", value: this.rows, ops, retired: false }, context);
		}
	}
}

/** A fixed source's attach (`self.ordered(attach)`) as `OrderedSource` takes it. */
export function fixed(attach: FollowAttach<unknown[]>): OrderedAttaching {
	return { kind: "fixed", attach };
}

/** `rows` in `Rows`' order, a new array. */
export function sorted(rows: readonly Row[]): Row[] {
	return [...rows].sort((a, b) => Rows.compare(a, b));
}

/** A row named `name` (shown), its id the name. */
export function row(name: string, hidden = false): Row {
	return { id: name, name, hidden };
}

/** Rows named by the letters of `names`. */
export function rowsOf(names: string): Row[] {
	return [...names].map((name) => row(name));
}

/** The ids of a list's rows, joined. */
export function idsOf(list: { readonly rows: readonly Row[] }): string {
	return list.rows.map((each) => each.id).join("");
}

/** What a world's facets count. */
export type Counts = { sources: number; screens: number };

/** The provider plugin: a source per group over `runtimes` (a new facet each call: a reload restarts its objects). */
export function sourcePlugin(runtimes: Map<string, Runtime>, counts: Counts) {
	return {
		name: "@test/source",
		facet: defineFacet((h) => {
			h.serve(Source, ({ group }, self) => {
				counts.sources++;
				const runtime = runtimes.get(group)!;
				return { rows: self.ordered<Row>(runtime.attach), touch: async () => null };
			});
		}),
	};
}

/** The screens' plugin: pages of `first` rows (a new facet each call). */
export function screenPlugin(first: number, counts: Counts) {
	return {
		name: "@test/screen",
		facet: defineFacet((h) => {
			h.serve(Screen, ({ group }, self) => {
				counts.screens++;
				const list = self.list("rows", self.get(Source, { group }).rows, { first });
				return { list: list.value, more: (ctx) => list.more(ctx) };
			});
		}),
	};
}

/** A provider over a changing input: its rows those of the runtime of the words searched last (`search`). */
export const Searched = local("app.searched", {
	version: 1,
	params: { group: str() },
	members: { rows: Rows, search: method(str()) },
});

/** A screen listing a searched provider's rows, its `search` the provider's. */
export const SearchScreen = local("app.search-screen", {
	version: 1,
	params: { view: str(), group: str() },
	members: { list: listOf(Row), more: method(), search: method(str()) },
});

/**
 * The searched provider's plugin (a new facet each call): `self.ordered(over, attach)` over a writable of the words,
 * each attached to the runtime of those words in `runtimes`, every attach and detach recorded in `log` as
 * `attach <words>`, `detach <words>`.
 */
export function searchedPlugin(runtimes: Map<string, Runtime>, log: string[]) {
	return {
		name: "@test/searched",
		facet: defineFacet((h) => {
			h.serve(Searched, (_params, self) => {
				const words = self.writable("");
				const rows = self.ordered<string, Row>(words, async (input, observer, ctx) => {
					log.push(`attach ${input}`);
					const attached = await runtimes.get(input)!.attach(observer, ctx);
					if (attached === undefined) return undefined;
					return {
						value: attached.value,
						detach: () => {
							log.push(`detach ${input}`);
							attached.detach();
						},
					};
				});
				return {
					rows,
					search: async (input) => {
						words.set(input);
						return null;
					},
				};
			});
		}),
	};
}

/** The search screens' plugin: pages of `first` rows (a new facet each call). */
export function searchScreenPlugin(first: number) {
	return {
		name: "@test/search-screen",
		facet: defineFacet((h) => {
			h.serve(SearchScreen, ({ group }, self) => {
				const source = self.get(Searched, { group });
				const list = self.list("rows", source.rows, { first });
				return {
					list: list.value,
					more: (ctx) => list.more(ctx),
					search: (input, ctx) => source.search(input, ctx),
				};
			});
		}),
	};
}

/**
 * A host serving searched providers over `runtimes` (one per words searched, "" the start) and their screens of pages
 * of `first` rows.
 */
export async function searchedWorld(runtimes: Map<string, Runtime>, first: number) {
	const errors: HostError[] = [];
	const log: string[] = [];
	const plugins = { searched: searchedPlugin(runtimes, log), screen: searchScreenPlugin(first) };
	const host: Host = createHost({ onError: (error) => errors.push(error) });
	await host.load([plugins.searched, plugins.screen], context);
	const screen = async (view: string) =>
		following(await host.get(SearchScreen, { view, group: "g" }, context), "list");
	return { host, errors, log, plugins, screen };
}

/** A host serving a source per group over `runtimes` and screens of pages of `first` rows. */
export async function orderedWorld(runtimes: Map<string, Runtime>, first: number) {
	const errors: HostError[] = [];
	const counts: Counts = { sources: 0, screens: 0 };
	const plugins = { source: sourcePlugin(runtimes, counts), screen: screenPlugin(first, counts) };
	const host: Host = createHost({ onError: (error) => errors.push(error) });
	await host.load([plugins.source, plugins.screen], context);
	const screen = async (view: string, group = "g") =>
		following(await host.get(Screen, { view, group }, context), "list");
	return { host, errors, counts, screen, plugins };
}

/** `rows` with a count of the slices taken of them: `[start, end]` each (a source's copies of a change's new rows). */
export function slicesOf(rows: Row[]): { readonly rows: Row[]; readonly slices: [number, number][] } {
	const slices: [number, number][] = [];
	const counted = new Proxy(rows, {
		get(target, key, receiver) {
			if (key !== "slice") return Reflect.get(target, key, receiver);
			return (start: number, end: number) => {
				slices.push([start, end]);
				return target.slice(start, end);
			};
		},
	});
	return { rows: counted, slices };
}
