// A thing's config (target §7): the family member's readable part, stored with the thing under the member's name and
// the version it was written at. Read through the member's `migrate` when older, as it is when the member declares
// none; a config newer than the member's code fails closed (the thing counts as not installed). Written through
// `writeConfig`, which the store checks in the transaction that stores it (`tree.ts`'s `setConfig`). The member's server
// part is bound to one thing here: each of the family's server functions, wherever the part defines it (its own
// properties or a class's prototype), reads the thing's config at its call (one keyed read) and hands it first to the
// member's own function, looked up in the server's registry at that call (so a member's reload needs no rebind).

import { ChordError, type Context, invalid, type RegistryValue, type Schema, until } from "@earendil-works/p4/v1";
import type { AccessHandle, ConfigRow } from "./contract.server.ts";
import type { FamilyMembersTable } from "./family.ts";

/** What a family member declares of its config: its version, schema (none: a workspace member) and `migrate`. */
export type ConfigData = {
	readonly version: number;
	readonly config?: Schema;
	readonly migrate?: (old: unknown, from: number) => unknown;
};

/** A stored config as the member's code reads it now: current (migrated where it was older), or newer than the code. */
export type ConfigRead = { readonly kind: "current"; readonly config: unknown } | { readonly kind: "newer" };

/** `row`'s config as `data`'s member reads it (see the file's head). */
export function readConfig(row: Pick<ConfigRow, "version" | "config">, data: ConfigData): ConfigRead {
	if (row.version > data.version) return { kind: "newer" };
	if (row.version === data.version || data.migrate === undefined) return { kind: "current", config: row.config };
	return { kind: "current", config: data.migrate(row.config, row.version) };
}

/** Where a thing's config is read and written: the store's handle (`AccessHandles`), and the server's family members now. */
export type ConfigStore = {
	readonly handles: RegistryValue<AccessHandle | undefined>;
	members(): FamilyMembersTable;
};

/** The store's handle, once its object contributes it (a store reloading contributes it again). */
export async function storeHandle(
	handles: RegistryValue<AccessHandle | undefined>,
	context: Context,
): Promise<AccessHandle> {
	// The registry's value is the store's handle once `until` answers.
	return handles.value ?? ((await until(handles, (handle) => handle !== undefined, context)) as AccessHandle);
}

/** Which thing a binding or a write is for: its id, family and family member. */
export type ConfigOf = { readonly thing: string; readonly family: string; readonly familyMember: string };

/** The hooks a server part carries beside the family's functions (`thingServer`'s): never bound. */
const HOOKS: ReadonlySet<string> = new Set(["making", "made", "deleted", "workspaceGone", "exported", "imported"]);

/**
 * The family's interface `S` for thing `of.thing`: each server function of its member's part, its hooks left out,
 * bound to the thing's config (the file's head). The functions are found along the part's prototype chain up to
 * `Object.prototype` (a class instance's methods are its prototype's); each call runs the part registered then, with
 * that part as `this`.
 */
export function bind<S>(part: object, of: ConfigOf, configs: ConfigStore): S {
	const bound: Record<string, (...args: unknown[]) => Promise<unknown>> = {};
	for (const name of functionNames(part)) {
		bound[name] = async (...args) => {
			// A family's server functions take a context last (`ServerFunctions`, checked in the family's types).
			const context = args[args.length - 1] as Context;
			const { config, member } = await currentConfig(of, configs, context);
			return member[name]!.call(member, config, ...args);
		};
	}
	// `bound` has every function of the member's part with the config taken off: the family's interface.
	return bound as S;
}

/**
 * The names of `part`'s functions but its hooks, its own and its prototypes' up to `Object.prototype`. A part is any
 * object its plugin wrote (a literal, a class instance: a value of unknown shape here), so its properties are told
 * apart by what they hold: a class's fields and its constructor are no function of the family's.
 */
function functionNames(part: object): ReadonlySet<string> {
	const names = new Set<string>();
	for (let at: object | null = part; at !== null && at !== Object.prototype; at = Object.getPrototypeOf(at)) {
		for (const name of Object.getOwnPropertyNames(at)) {
			if (name === "constructor" || HOOKS.has(name)) continue;
			if (typeof Object.getOwnPropertyDescriptor(at, name)?.value === "function") names.add(name);
		}
	}
	return names;
}

/**
 * Thing `of.thing`'s config read now, with its member's server part as registered now: `invalid` for a thing of another
 * kind or member (a type the binding can't check), `unavailable` while the member isn't installed or the config is
 * newer than its code.
 */
async function currentConfig(
	{ thing, family, familyMember }: ConfigOf,
	{ handles, members }: ConfigStore,
	context: Context,
): Promise<{ readonly config: unknown; readonly member: ServerPart }> {
	const row = await (await storeHandle(handles, context)).config(thing, context);
	if (row === undefined || row.kind !== family || row.familyMember !== familyMember) {
		throw invalid("args", `things: ${thing} is no thing of ${family}'s ${familyMember}`);
	}
	const entry = members().get(family)?.get(familyMember)?.value;
	if (entry === undefined) throw notInstalled(familyMember);
	// A family's members are declared with its helpers: their data has a version, a config schema and `migrate`.
	const read = readConfig(row, entry.data as ConfigData);
	if (read.kind === "newer") throw newerConfig(thing, familyMember);
	// A family's server part is an object of its functions and hooks (`FamilyMemberPart`).
	return { config: read.config, member: entry.part as ServerPart };
}

/** A member's server part as registered: its functions, each with the config first (its hooks unread here). */
type ServerPart = Readonly<Record<string, (config: unknown, ...args: unknown[]) => Promise<unknown>>>;

/** The refusal of a call on a thing whose family member isn't installed now. */
export function notInstalled(familyMember: string): ChordError {
	return new ChordError({ code: "unavailable", message: `things: family member ${familyMember} is not installed` });
}

/** The refusal of a call on a thing whose config is newer than its member's code (a downgrade): it fails closed. */
export function newerConfig(thing: string, familyMember: string): ChordError {
	return new ChordError({
		code: "unavailable",
		message: `things: ${thing}'s config is newer than ${familyMember}'s code`,
	});
}
