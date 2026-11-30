// A thing's config (target §7): the family member's readable part, stored with the thing under the member's name and
// the declaration it was written under (its version and fingerprint). Read through the member's `migrate` when older,
// as it is when the member declares none; a config written under a declaration the member's code can't read (a newer
// version, or this version declared otherwise) fails closed (the thing counts as not installed). Written through
// `writeConfig`, which the store checks in the transaction that stores it (`tree.ts`'s `setConfig`). The member's
// server part is bound to one thing here: each of the family's server functions, by name wherever the part defines it
// (its own properties or a class's prototype, a method or a getter answering one), reads the thing's config at its call
// (one keyed read) and hands it first to the member's own function, looked up in the server's registry at that call (so
// a member's reload needs no rebind).

import { ChordError, type Context, invalid, type RegistryValue, type Schema, until } from "@earendil-works/p4/v1";
import type { AccessHandle, ConfigRow } from "./contract.server.ts";
import { type Declared, declaredOf, type FamilyMembersTable, fitOf, memberFingerprint } from "./family.ts";

/** What a family member declares of its config: its version, schema (none: a workspace member) and `migrate`. */
export type ConfigData = {
	readonly version: number;
	readonly config?: Schema;
	readonly migrate?: (old: unknown, from: number) => unknown;
};

/**
 * A stored config as the member's code reads it now: current (migrated where it was older), or unreadable (written
 * under a declaration the code can't read: a newer version, or this version declared otherwise).
 */
export type ConfigRead = { readonly kind: "current"; readonly config: unknown } | { readonly kind: "unreadable" };

/** `row`'s config as the member declared by `data` reads it (see the file's head). */
export function readConfig(row: Pick<ConfigRow, "version" | "fingerprint" | "config">, data: ConfigData): ConfigRead {
	const fit = fitOf(row, { version: data.version, fingerprint: memberFingerprint(data) });
	if (fit === "other") return { kind: "unreadable" };
	if (fit === "current" || data.migrate === undefined) return { kind: "current", config: row.config };
	return { kind: "current", config: data.migrate(row.config, row.version) };
}

/**
 * Where a thing's config is read and written: the store's handle (`AccessHandles`), and the server's family members
 * now.
 */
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
 * bound to the thing's config (the file's head). The names are found along the part's prototype chain up to
 * `Object.prototype` (a class instance's methods are its prototype's; a getter counts, read only at a call); each call
 * runs the function the part registered then has under that name, with that part as `this`.
 */
export function bind<S>(part: object, of: ConfigOf, configs: ConfigStore): S {
	const bound: Record<string, (...args: unknown[]) => Promise<unknown>> = {};
	for (const name of functionNames(part)) {
		bound[name] = async (...args) => {
			// A family's server functions take a context last (`ServerFunctions`, checked in the family's types).
			const context = args[args.length - 1] as Context;
			const { config, member } = await currentConfig(of, configs, context);
			// The function the active part has under that name now (a getter's read here), with the part as `this`.
			return member[name]!.call(member, config, ...args);
		};
	}
	// `bound` has every function of the member's part with the config taken off: the family's interface.
	return bound as S;
}

/**
 * The names of `part`'s server functions but its hooks: its own and its prototypes' up to `Object.prototype`, a
 * function value or an accessor (a getter answering one, read only at a call), never a data field nor `constructor`. A
 * part is any object its plugin wrote (a literal, a class instance: a value of unknown shape here); found once per
 * part.
 */
function functionNames(part: object): ReadonlySet<string> {
	const found = NAMES.get(part);
	if (found !== undefined) return found;
	const names = new Set<string>();
	for (let at: object | null = part; at !== null && at !== Object.prototype; at = Object.getPrototypeOf(at)) {
		for (const name of Object.getOwnPropertyNames(at)) {
			if (name === "constructor" || HOOKS.has(name)) continue;
			const { value, get } = Object.getOwnPropertyDescriptor(at, name)!;
			if (typeof value === "function" || get !== undefined) names.add(name);
		}
	}
	NAMES.set(part, names);
	return names;
}

/** Each part's server function names (`functionNames`), found once: a part is its plugin's, made once per load. */
const NAMES = new WeakMap<object, ReadonlySet<string>>();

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
	if (read.kind === "unreadable") throw unreadableConfig(thing, familyMember, row, declaredOf(entry));
	// A family's server part is an object of its functions and hooks (`FamilyMemberPart`).
	return { config: read.config, member: entry.part as ServerPart };
}

/** A member's server part as registered: its functions, each with the config first (its hooks unread here). */
type ServerPart = Readonly<Record<string, (config: unknown, ...args: unknown[]) => Promise<unknown>>>;

/** The refusal of a call on a thing whose family member isn't installed now. */
export function notInstalled(familyMember: string): ChordError {
	return new ChordError({ code: "unavailable", message: `things: family member ${familyMember} is not installed` });
}

/**
 * The refusal of a call on a thing whose config was written under declaration `written` of its member, which the
 * installed one (`installed`) can't read: a newer version (a downgrade), or this version declared otherwise (another
 * plugin's): it fails closed.
 */
export function unreadableConfig(
	thing: string,
	familyMember: string,
	written: Declared,
	installed: Declared,
): ChordError {
	return new ChordError({
		code: "unavailable",
		message: `things: ${unreadableWhy(thing, familyMember, written, installed)}`,
	});
}

/** Why `thing`'s config, written under `written`, is unreadable by member `familyMember` as installed (`installed`). */
export function unreadableWhy(thing: string, familyMember: string, written: Declared, installed: Declared): string {
	return written.version > installed.version
		? `${thing}'s config is newer than ${familyMember}'s code (version ${written.version}, the code ${installed.version})`
		: `${thing}'s config was written under another declaration of ${familyMember} ${written.version} than its code's (fingerprint ${written.fingerprint}, the code ${installed.fingerprint})`;
}
