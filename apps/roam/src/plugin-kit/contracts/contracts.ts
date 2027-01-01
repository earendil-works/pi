// What plugins are built against, as data (`PluginContracts`): the contracts, registries and component tokens that a
// plugin's contract files export, with what serves them. Read of Pi Roam's own by `scripts/contracts/contracts-now.ts`;
// two of them compared, an older release's and today's: `contract-breaks.ts`.

import type { JsonValue } from "@earendil-works/chord/json";
import type { DeclaredVersion } from "./contract-files.ts";
import type { Shape, Shapes } from "./type-shapes.ts";

/** An object's contract (a kind's and an interface's too): its versions' fingerprints, and those served. */
export type ObjectContract = {
	readonly kind: "object";
	readonly versions: Readonly<Record<number, string>>;
	/** The versions a facet here serves; empty for one nothing here does (an interface). */
	readonly served: readonly number[];
	/** What each version is made of, where that is read: a break then says what was and what is. */
	readonly made?: Readonly<Record<number, DeclaredVersion>>;
	/** An interface, which other plugins' kinds implement: nothing maps an older one. */
	readonly implemented?: true;
};

/** A registry: its version, the older ones its provider takes, what a plugin contributes and what it reads. */
export type RegistryContract = {
	readonly kind: "registry";
	readonly version: number;
	readonly accepts: readonly number[];
	readonly entry: Shape;
	readonly value: Shape;
	/** What serves it wasn't found, or its `accepts` couldn't be read: `accepts` here says nothing. */
	readonly unseen?: true;
	/** Where who reads and who contributes are told apart: `accepts` are the readers' versions, these the contributors'. */
	readonly adds?: readonly number[];
};

/** A component token: its props, which who draws it gives and who replaces it gets. */
export type ComponentContract = { readonly kind: "component"; readonly props: Shape };

/**
 * A React context by name (`namedContext`), exported or not: a contract file's hook reads it in every plugin that carries
 * the hook, and what fills it may be another copy's. Its value.
 */
export type ContextContract = { readonly kind: "context"; readonly value: Shape };

/** A schema other plugins import, perhaps into their tables: its fingerprint, and itself. */
export type SchemaContract = { readonly kind: "schema"; readonly fingerprint: string; readonly schema: JsonValue };

/** Anything else a contract file exports, under its export's name: a function, an id, a constant. Its type. */
export type ValueContract = { readonly kind: "value"; readonly type: Shape };

/** One thing plugins are built against, where it is exported (`plugins/sign-in/contract.server.ts SignIns`). */
export type PluginContract = (
	| ObjectContract
	| RegistryContract
	| ComponentContract
	| ContextContract
	| SchemaContract
	| ValueContract
) & { readonly at: string };

/** All of it, by name, with the named types the shapes refer to. */
export type PluginContracts = {
	readonly contracts: Readonly<Record<string, PluginContract>>;
	readonly types: Shapes;
	/**
	 * What a plugin's code serves and no contract file exports: its contracts by name with the versions served (`unread`
	 * where they aren't written out), and whether there are registries and component tokens, which have no name there.
	 */
	readonly unexported?: {
		readonly objects: Readonly<Record<string, readonly number[] | "unread">>;
		readonly registries: boolean;
		readonly components: boolean;
	};
};

/** How a registry's provider takes the older versions, by version (Chord's `RegistryAccepts`). */
export type RegistryMappings = Readonly<Record<number, { readonly contribution?: unknown; readonly value?: unknown }>>;

/**
 * The older versions of a registry with the entries `entry` that `mappings` serve whole: who contributes and who reads.
 * Chord leaves out the entries of a version without `contribution`, and refuses its readers without `value`. One
 * nobody contributes to (`never`) has readers alone.
 */
export function registryAccepts(mappings: RegistryMappings, entry: Shape): readonly number[] {
	return Object.entries(mappings).flatMap(([version, { contribution, value }]) =>
		value !== undefined && (contribution !== undefined || entry === "never") ? [Number(version)] : [],
	);
}
