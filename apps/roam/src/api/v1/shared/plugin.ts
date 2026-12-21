// `plugin(name)`, the one way a plugin makes a name (target §2, "Names"): `<plugin name>.<short name>`.
// The plugin name is its author's to make unique (dots namespace it: `acme.polls`); the short name holds no `.`, so a
// name's plugin is everything before its last dot. The base's own names (`pi.<short>`) use the raw definers, which
// `/v1` doesn't export. `pi.things` has two code owners: the things layer (base code) keeps its stored names through
// `plugin("pi.things")`, and the things plugin declares through it only `pi.things.page`.
//
// The things layer's modules call `plugin()` at their top level while `/v1` (which re-exports this module) is still
// loading, so this module's top level is declarations only: no constant a call reads before the module ran.

import {
	type Brand,
	type Catalog,
	type CatalogShape,
	defineColumns,
	defineDocument,
	defineJob,
	defineMessages,
	defineRegistry,
	defineTable,
	type HostKind,
	hostKind,
	type KindShape,
	local,
	type MessageData,
	type Messages,
	type obj,
	remote,
	type Schema,
	type Static,
} from "@earendil-works/chord";
import type { JsonValue } from "@earendil-works/chord/json";
import { defineEntry, type Entry } from "@earendil-works/pi-durable";
import { pluginOfName, type THING_PARAMS, type ThingAdmission } from "../../../things/contract.ts";
import type { ChordTicks, Events, Methods, States } from "../../../things/declaration.ts";
import {
	type InterfaceContract,
	type InterfaceDeclaration,
	type ThingInterface,
	defineInterface as thingsInterface,
} from "../../../things/interface.ts";
import {
	type Declaration,
	type MergedContract,
	type ThingKind,
	defineThing as thingsKind,
} from "../../../things/kind.ts";
import { defineMark, type Mark, type MarkOptions, type MarkValue } from "../../../things/marks.ts";
import { defineRequest, type RequestDeclaration, type RequestType } from "../../../things/request-type.ts";
import { type PluginRole, pluginRole } from "../../../things/rungs.ts";
import {
	defineSelection,
	type RowKeyOf,
	type Selection,
	type SelectionDefinition,
	type SelectionKinds,
} from "../../../things/selection-spec.ts";
import {
	defineThingText,
	type TextMembers,
	type ThingText,
	type ThingTextOptions,
	textMembers,
} from "../../../things/thing-text.ts";
import { defineThingValue, type ThingValue, type ThingValueOptions } from "../../../things/thing-value.ts";
import { defineWorkspace, type WorkspaceDeclaration, type WorkspaceKind } from "../../../things/workspace.ts";
import { type KindName, type PluginName, VIEW_ID_PATTERN } from "./ids.ts";
import { neverLingers } from "./linger.ts";

/**
 * A personal preference's schema, default and stored-value migration (target §16): what `plugin(...).preference`
 * declares; the preferences plugin stores and serves the values.
 */
export type Preference<T extends JsonValue = JsonValue> = {
	readonly name: string;
	readonly version: number;
	readonly schema: Schema<T>;
	readonly default: T;
	readonly migrate?: (old: unknown, from: number) => T;
};

/** Chord's params of a contract (any host kind's params). */
type Params = NonNullable<KindShape["~params"]>;

/** What a local contract's members may be (Chord's `local` states it). */
type LocalMembers = Parameters<typeof local>[1]["members"];

/** A remote contract's page option (`Plugin.remote`): `linger: false`, its page references never linger. */
export type RemoteOptions = { readonly linger?: false };

/**
 * What `plugin(name)` answers: the plugin's name, and every way to make one of its names, each on `<plugin>.<short>`.
 * The definers whose name is plain text keep Chord's own type (`typeof defineTable`, its first argument then the short
 * name); the others are typed by their definer instantiated with the full name.
 */
export type Plugin<P extends string> = {
	readonly name: PluginName;
	/** `<plugin>.<short>`: the name every method below declares. */
	id<const S extends string>(short: S): `${P}.${S}`;
	/** A kind (target §3): the things layer's `defineThing`. */
	thing<
		const S extends string,
		const V extends number,
		const T extends ChordTicks,
		const St extends States = Record<never, never>,
		const M extends Methods = Record<never, never>,
		const E extends Events = Record<never, never>,
		const I extends Schema = ReturnType<typeof obj<Record<never, never>>>,
		const F extends ThingInterface | undefined = undefined,
	>(
		short: S,
		declaration: Declaration<`${P}.${S}`, V, St, M, E, T, I, F>,
	): ThingKind<MergedContract<`${P}.${S}`, V, St, M, E, T, F>, Static<I>, F>;
	/**
	 * A value per thing of `Kind`, one of the plugin's own kinds (target §4, "A value per thing"): stored, versioned and
	 * retired with its thing by the base; `thingServer(host, Kind, { values })` serves it.
	 */
	thingValue<K extends ThingKind, T extends JsonValue>(
		Kind: K,
		short: string,
		options: ThingValueOptions<T>,
	): ThingValue<K, T>;
	/**
	 * A shared text's members, named after `short` (target §4, "A text per thing"): spread its `state`, `methods` and
	 * `events` into a kind's declaration, and its `reads` and `writes` into the ticks' `gives`.
	 */
	text<const S extends string>(short: S): TextMembers<S>;
	/**
	 * The server side of `text`, a shared text of each of `Kind`'s things, one of the plugin's own kinds: its owner per
	 * thing, its store, its source; `thingServer(host, Kind, { texts })` serves it.
	 */
	textServer<K extends ThingKind, S extends string>(
		Kind: K,
		text: TextMembers<S>,
		options?: ThingTextOptions<K>,
	): ThingText<K, S>;
	/** A workspace kind (target §8). */
	workspace<const I extends Schema>(short: string, declaration: WorkspaceDeclaration<I>): WorkspaceKind<Static<I>>;
	/** A type of request that a person may answer. */
	request<const I extends Schema, const A extends Schema = Schema<Record<never, never>>, R = Static<A>>(
		short: string,
		declaration: RequestDeclaration<I, A, R>,
	): RequestType<Static<I>, Static<A>>;
	/** An interface (target §7). */
	interface<
		const S extends string,
		const V extends number,
		const T extends ChordTicks,
		const St extends States = Record<never, never>,
		const M extends Methods = Record<never, never>,
		const E extends Events = Record<never, never>,
	>(
		short: S,
		declaration: InterfaceDeclaration<`${P}.${S}`, V, St, M, E, T>,
	): ThingInterface<InterfaceContract<`${P}.${S}`, V, St, M, E, T>>;
	/** A local contract: Chord's `local`. */
	local<const S extends string, const Pa extends Params, const V extends number, const M extends LocalMembers>(
		short: S,
		declaration: Parameters<typeof local<`${P}.${S}`, Pa, V, M>>[1],
	): ReturnType<typeof local<`${P}.${S}`, Pa, V, M>>;
	/**
	 * A remote contract: Chord's `remote`; `options.linger: false` gives a page's reference back at the turn's end once
	 * no component uses it, never lingering (`linger.ts`: a contract whose holding counts, as a session's presence).
	 */
	remote<
		const S extends string,
		const Pa extends Params,
		const V extends number,
		const St extends States = Record<never, never>,
		const M extends Methods = Record<never, never>,
		const E extends Events = Record<never, never>,
		const T extends ChordTicks = Record<never, never>,
		A extends Schema = never,
	>(
		short: S,
		declaration: Parameters<typeof remote<`${P}.${S}`, Pa, V, St, M, E, T, A>>[1],
		options?: RemoteOptions,
	): ReturnType<typeof remote<`${P}.${S}`, Pa, V, St, M, E, T, A>>;
	/** A table: Chord's `defineTable`. */
	table: typeof defineTable;
	/** A job: Chord's `defineJob`. */
	job: typeof defineJob;
	/** A document: Chord's `defineDocument`. */
	document: typeof defineDocument;
	/** A registry: Chord's `defineRegistry<C, V>`. */
	registry: typeof defineRegistry;
	/** A column set other plugins' conditions and joins read: Chord's `defineColumns`. */
	columns: typeof defineColumns;
	/** A host kind: Chord's `hostKind`. */
	hostKind<const S extends string, const Pa extends Params = Record<never, never>>(
		short: S,
		params?: Parameters<typeof hostKind<`${P}.${S}`, Pa>>[1],
	): HostKind<`${P}.${S}`, Pa>;
	/** The plugin's catalog: Chord's `defineMessages`, its namespace the plugin's name. */
	messages<M extends Catalog>(catalogs: { readonly [locale: string]: CatalogShape<M> }): Messages<P, CatalogShape<M>>;
	/** A second catalog of the plugin's own, `<plugin>.<short>` (one base files need apart from the page's). */
	messages<M extends Catalog, const S extends string>(
		catalogs: { readonly [locale: string]: CatalogShape<M> },
		short: S,
	): Messages<`${P}.${S}`, CatalogShape<M>>;
	/** A mark (target §14). */
	mark<S extends Schema<MarkValue>>(
		short: string,
		schema: S,
		fallback: Static<S>,
		options?: MarkOptions,
	): Mark<Static<S>>;
	/** A personal preference (target §16). */
	preference<T extends JsonValue>(short: string, declaration: Omit<Preference<T>, "name">): Preference<T>;
	/**
	 * A Selection (target §14), its rows keyed by its kinds' ids: a workspace's over workspace kinds only, a thing's
	 * over thing kinds only, either otherwise.
	 */
	selection<const K extends SelectionKinds>(
		short: string,
		definition: SelectionDefinition & { readonly kinds: K },
	): Selection<RowKeyOf<K>>;
	/** A view's id (target §21, a `ViewId`). */
	view<const S extends string>(short: S): Brand<`${P}.${S}`, "view">;
	/** An app's id (target §21). */
	app<const S extends string>(short: S): Brand<`${P}.${S}`, "view">;
	/** A modal route's id (target §21, "Modal routes"): what the address's `?modal=` names first. */
	modalRoute<const S extends string>(short: S): Brand<`${P}.${S}`, "modal-route">;
	/**
	 * A kind's name (a `KindName`) where no token names it: the name the things layer keeps the `Workspace` contract's
	 * own rows under (`pi.things.workspace`).
	 */
	kindName<const S extends string>(short: S): Brand<`${P}.${S}`, "kind">;
	/**
	 * A plugin role (target §11): an extra on a role row, read only by the kinds naming it in a tick's `atLeast`; its
	 * label is what Share shows.
	 */
	role<const S extends string>(short: S, options: { readonly label: MessageData }): PluginRole<`${P}.${S}`>;
	/** An HTTP route's path, `/x/<plugin>/<path>` (`path` without a leading `/`). */
	route(path: string): string;
	/** A Durable entry kind: `defineEntry<D>`. */
	entry<D extends JsonValue = never>(short: string): Entry<D>;
};

/**
 * The maker of every name plugin `name` declares (`plugin("acme.polls")`, the built-ins'
 * `plugin("pi.markdown-documents")`). Throws for a name that is no plugin name (dot-separated segments of lowercase
 * letters, digits, `_` and `-`) and for `pi`, the base's.
 */
export function plugin<const P extends string>(name: P): Plugin<P> {
	// Declaration policy: JavaScript callers reach this check.
	const problem = typeof name === "string" ? pluginNameProblem(name) : "expected a string";
	if (problem !== undefined) throw new Error(`plugin ${JSON.stringify(name)}: ${problem}`);
	const id = <const S extends string>(short: S): `${P}.${S}` => {
		checkShort(name, short);
		return `${name}.${short}`;
	};
	function messages(catalogs: { readonly [locale: string]: Catalog }, short?: string) {
		return defineMessages(short === undefined ? name : id(short), catalogs);
	}
	return {
		// The one place a plugin's name is made, checked above.
		name: name as string as PluginName,
		id,
		thing: (short, declaration) => thingsKind(id(short), declaration, remote),
		thingValue: (Kind, short, options) => {
			// Declaration policy: another plugin's kind is another bundle's object, which this plugin never serves.
			if (pluginOfName(Kind.name) !== (name as string))
				throw new Error(`plugin "${name}": thing value "${short}" is of kind ${Kind.name}, another plugin's`);
			return defineThingValue(id(short), Kind, options, { local, document: defineDocument });
		},
		text: (short) => textMembers(id(short), short),
		textServer: (Kind, text, options) => {
			// Declaration policy: another plugin's kind is another bundle's object, which this plugin never serves.
			if (pluginOfName(Kind.name) !== (name as string))
				throw new Error(`plugin "${name}": text "${text.short}" is of kind ${Kind.name}, another plugin's`);
			return defineThingText(Kind, text, options ?? {}, { local, document: defineDocument });
		},
		workspace: (short, declaration) => defineWorkspace(id(short), declaration),
		request: (short, declaration) => defineRequest(id(short), declaration),
		interface: (short, declaration) => thingsInterface(id(short), declaration, remote),
		// The declaration is `local`'s (`remote`'s) own for the full name, which TypeScript can't infer again through the
		// definer's `NoInfer` parts.
		local: (short, declaration) => local(id(short), declaration as never) as never,
		remote: (short, declaration, options) => {
			const contract = remote(id(short), declaration as never);
			if (options?.linger === false) neverLingers(contract);
			return contract as never;
		},
		table: (short, options) => defineTable(id(short), options),
		job: (short, options) => defineJob(id(short), options),
		// `defineDocument`'s overloads differ only in the type of `persist`; the call passes `options` as it came.
		document: ((short: string, options: never) => defineDocument(id(short), options)) as typeof defineDocument,
		registry: (short, options) => defineRegistry(id(short), options),
		columns: (short, options) => defineColumns(id(short), options),
		// The params are `hostKind`'s own for the full name, which TypeScript can't infer again through its `NoInfer`.
		hostKind: (short, params) => hostKind(id(short), params as never) as never,
		messages: messages as Plugin<P>["messages"],
		mark: (short, schema, fallback, options) => defineMark(id(short), schema, fallback, options),
		preference: (short, declaration) => {
			const key = id(short);
			if (!new RegExp(VIEW_ID_PATTERN).test(key))
				throw new Error(`plugin "${name}": "${key}" is longer than a preference name may be`);
			return { ...declaration, name: key };
		},
		selection: (short, definition) => defineSelection(id(short), definition),
		// A view's, an app's and a modal route's ids are made here.
		view: (short) => viewIdOf(name, id(short)) as Brand<`${P}.${typeof short}`, "view">,
		app: (short) => viewIdOf(name, id(short)) as Brand<`${P}.${typeof short}`, "view">,
		modalRoute: (short) => viewIdOf(name, id(short)) as Brand<`${P}.${typeof short}`, "modal-route">,
		// A kind's name is made here too, as `thing` and `workspace` make theirs.
		kindName: (short) => id(short) as Brand<`${P}.${typeof short}`, "kind">,
		role: (short, { label }) => pluginRole(id(short), label),
		route: (path) => `/x/${name}/${path}`,
		entry: (short) => defineEntry(id(short)),
	};
}

/**
 * Chord's `remote` as a type: what `plugin()` hands the things layer's `defineThing` and `defineInterface`, which make
 * a kind's or an interface's contract with it (`/v1` exports no `remote` the things layer could import).
 */
export type Remote = typeof remote;

/** Chord's `local` as a type: what `plugin()` hands `defineThingValue` to make a value's owner with. */
export type Local = typeof local;

/** Chord's `defineDocument` as a type: what `plugin()` hands `defineThingValue` to make a value's document with. */
export type DocumentDefiner = typeof defineDocument;

/** The declaration Chord's `remote` takes for a kind or an interface of these members (the things layer's params). */
export type ThingRemoteInput<
	N extends string,
	V extends number,
	S extends States,
	M extends Methods,
	E extends Events,
	T extends ChordTicks,
> = Parameters<typeof remote<N, typeof THING_PARAMS, V, S, M, E, T, typeof ThingAdmission>>[1];

/** The contract Chord's `remote` makes for a kind or an interface of these members. */
export type ThingRemoteContract<
	N extends string,
	V extends number,
	S extends States,
	M extends Methods,
	E extends Events,
	T extends ChordTicks,
> = ReturnType<typeof remote<N, typeof THING_PARAMS, V, S, M, E, T, typeof ThingAdmission>>;

/** `id` as a view's or an app's id; throws when it is longer than one may be (`VIEW_ID_PATTERN`: 256). */
function viewIdOf(name: string, id: string): string {
	// Declaration policy: an id past the address's bound is refused here, never minted unusable.
	if (!new RegExp(VIEW_ID_PATTERN).test(id))
		throw new Error(`plugin "${name}": "${id}" is longer than a view id may be`);
	return id;
}

/**
 * Whether `part` follows the grammar of every part of a plugin's name and of every short name it makes: kebab case,
 * lowercase letters and digits in words joined by single `-`, starting with a letter (a name starting with a digit
 * makes no JS identifier in code mode). An agent sees a kind's name as a JS identifier, `.` written `__` and `-`
 * written `_` (`pi.environments.this-device` as `pi__environments__this_device`): reversible only when no name holds
 * `_` or `--`.
 */
function kebab(part: string): boolean {
	// A function, not a constant: the things layer calls `plugin()` while this module is still loading.
	return new RegExp(`^${kebabPart()}$`).test(part);
}

/**
 * One kebab-case part of a name, as a regular expression's source (no anchors): `kebab`'s rule, and the manifest
 * schema's name pattern built from it. Not exported from `/v1`.
 */
export function kebabPart(): string {
	return "[a-z][a-z0-9]*(-[a-z0-9]+)*";
}

/**
 * Why `name` is no plugin name, or `undefined` when it is one: dot-separated kebab-case parts, each starting with a
 * letter (`acme.polls`), at most `pluginNameMax()` characters, not the base's `pi`, and not starting with `mcp` (its
 * agent forms would read `mcp__…`: MCP servers' tools, names.md). `plugin()` throws it; the manifest's reader refuses a
 * `plugin.json` naming it.
 */
export function pluginNameProblem(name: string): string | undefined {
	if (!name.split(".").every(kebab))
		return "expected dot-separated kebab-case names starting with a letter (acme.polls, my-app)";
	if (name.length > pluginNameMax()) return `longer than ${pluginNameMax()} characters`;
	if (name === "pi") return "pi's names are the base's";
	if (name.split(".")[0] === "mcp") return "mcp__ names are MCP servers' tools";
	return undefined;
}

/**
 * `text` as a kind's name, by the rule `plugin()` makes them by (`<plugin name>.<short name>`: a plugin name
 * `pluginNameProblem` accepts, a kebab-case short name); `undefined` when it is none. For names read from a file.
 */
export function kindNameOf(text: string): KindName | undefined {
	const dot = text.lastIndexOf(".");
	if (dot < 0 || !kebab(text.slice(dot + 1)) || pluginNameProblem(text.slice(0, dot)) !== undefined) return undefined;
	// Checked above by the rule every kind's name is made by.
	return text as KindName;
}

/**
 * The longest plugin name, 128 characters: every name a plugin makes is `<name>.<short>`, and a view id is at most 256
 * (`VIEW_ID_PATTERN`). `MANIFEST_BOUNDS.name` is this. A function, not a constant: `plugin()` runs while this module is
 * still loading (the file's head).
 */
export function pluginNameMax(): number {
	return 128;
}

/** Throws unless `short` is a short name: kebab case starting with a letter (no `.`, `_`, `--`, `/` or `@`). */
function checkShort(name: string, short: string): void {
	// Declaration policy: JavaScript callers reach this check.
	if (typeof short !== "string" || !kebab(short))
		throw new Error(
			`plugin "${name}": ${JSON.stringify(short)} is no short name (kebab case: words of [a-z0-9] joined by -, starting with a letter)`,
		);
}
