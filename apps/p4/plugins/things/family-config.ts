// A thing's config (target §7): the family member's readable part, stored with the thing under the member's name and
// the version it was written at. Read through the member's `migrate` when older, as it is when the member declares
// none; a config newer than the member's code fails closed (the thing counts as not installed). Written through
// `writeConfig`, checked against the installed member's schema. The member's server part is bound to one thing here:
// each of the family's server functions reads the thing's config at its call (one keyed read) and hands it first to
// the member's own function, looked up in the server's registry at that call (so a member's reload needs no rebind).

import {
	ChordError,
	type Context,
	type Ctx,
	invalid,
	type P4Principal,
	type Reference,
	type Schema,
} from "@earendil-works/p4/v1";
import { checkValue } from "@earendil-works/p4/v1/server";
import type { ConfigRow, ThingsStore } from "./contract.server.ts";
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

/** Where a thing's config is read and written: the things store, and the server's family members now. */
export type ConfigStore = {
	readonly store: Reference<typeof ThingsStore>;
	members(): FamilyMembersTable;
};

/** Which thing a binding or a write is for: its id, family and family member. */
export type ConfigOf = { readonly thing: string; readonly family: string; readonly familyMember: string };

/** The hooks a server part carries beside the family's functions (`thingServer`'s): never bound. */
const HOOKS: ReadonlySet<string> = new Set(["making", "made", "deleted", "workspaceGone", "exported", "imported"]);

/**
 * The family's interface `S` for thing `of.thing`: each server function of its member's part (as registered now, its
 * hooks left out; a family's server part holds only functions, `ServerFunctions`) bound to the thing's config (the
 * file's head).
 */
export function bind<S>(part: object, of: ConfigOf, configs: ConfigStore): S {
	const bound: Record<string, (...args: unknown[]) => Promise<unknown>> = {};
	for (const name of Object.keys(part)) {
		if (HOOKS.has(name)) continue;
		bound[name] = async (...args) => {
			// A family's server functions take a context last (`ServerFunctions`, checked in the family's types).
			const context = args[args.length - 1] as Context;
			const { config, member } = await currentConfig(of, configs, context);
			return member[name]!(config, ...args);
		};
	}
	// `bound` has every function of the member's part with the config taken off: the family's interface.
	return bound as S;
}

/**
 * Thing `of.thing`'s config read now, with its member's server part as registered now: `invalid` for a thing of another
 * kind or member (a type the binding can't check), `unavailable` while the member isn't installed or the config is
 * newer than its code.
 */
async function currentConfig(
	{ thing, family, familyMember }: ConfigOf,
	{ store, members }: ConfigStore,
	context: Context,
): Promise<{ readonly config: unknown; readonly member: ServerPart }> {
	const [row] = (await store.configs.one.page({ thing }, 1, context)).items;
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

/**
 * Writes `config` as thing `of.thing`'s (target §7, `writeConfig`): checked against its installed member's schema (a
 * trust boundary: a family's `setConfig` hands on what a caller sent), stored at the member's current version.
 */
export async function writeConfig(
	config: unknown,
	of: ConfigOf,
	configs: ConfigStore,
	ctx: Ctx<P4Principal>,
): Promise<null> {
	const entry = configs.members().get(of.family)?.get(of.familyMember)?.value;
	if (entry === undefined) throw notInstalled(of.familyMember);
	// A family's members are declared with its helpers: their data has a version and a config schema.
	const data = entry.data as ConfigData;
	if (data.config === undefined) throw invalid("args", `things: ${of.familyMember} has no config`);
	const failed = checkValue(data.config, config);
	if (failed !== undefined) throw invalid("args", `things: config of ${of.familyMember}: ${failed}`);
	await configs.store.setConfig(
		{ thing: of.thing, familyMember: of.familyMember, version: data.version, config },
		ctx,
	);
	return null;
}

/** The refusal of a call on a thing whose family member isn't installed now. */
function notInstalled(familyMember: string): ChordError {
	return new ChordError({ code: "unavailable", message: `things: family member ${familyMember} is not installed` });
}

/** The refusal of a call on a thing whose config is newer than its member's code (a downgrade): it fails closed. */
function newerConfig(thing: string, familyMember: string): ChordError {
	return new ChordError({
		code: "unavailable",
		message: `things: ${thing}'s config is newer than ${familyMember}'s code`,
	});
}
