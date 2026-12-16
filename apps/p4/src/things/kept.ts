// Things kept from config files (target §8, "Kept things"): a keyed thing a plugin (its keeper) keeps in step with an
// entry of a config file. Its row records the keeper, the entry's layer and the file (`Things`' version 2), written in
// the make's first commit and never added to a live thing. It lives only in Pi: nobody moves it, and only server code
// removes it (its keeper, by convention: the store can't tell plugins' server code apart); people and agents rename,
// share, disable below Pi and sign in to it as to any thing.
//
// Every write a keeper decides from a state of its file is fenced by that state's generation at its commit (the
// file's `current`): the make's first commit, the live step's layer write, the removal. A write decided from an older
// state commits nothing (`staleConfig`).

import { type ConfigLayer, invalid, isChordError, type ThingId } from "@earendil-works/p4/v1";
import type { KeptFrom } from "./contract.ts";
import { messages } from "./messages.ts";
import { NOT_KEPT } from "./tables.ts";

/** A thing row's kept columns (`Things`' version 2). */
export type KeptColumns = {
	readonly keptBy: KeptFrom["keeper"];
	readonly keptLayer: string;
	readonly keptFile: string;
};

/** Who keeps the thing whose row has `columns` from where; `null`: nobody. */
export function keptOf({ keptBy, keptLayer, keptFile }: KeptColumns): KeptFrom | null {
	// Written only from a `KeptClaim` (`keptColumns`), whose layer its schema checked.
	return keptBy === NOT_KEPT ? null : { keeper: keptBy, layer: keptLayer as ConfigLayer, file: keptFile };
}

/** `kept` as a thing row's columns (`null`: nobody keeps it). */
export function keptColumns(kept: KeptFrom | null): KeptColumns {
	return kept === null
		? { keptBy: NOT_KEPT, keptLayer: "", keptFile: "" }
		: { keptBy: kept.keeper, keptLayer: kept.layer, keptFile: kept.file };
}

/** The message of a kept thing's refusal of a removal or a move, by the layer its entry is in. */
const KEPT_STAYS = {
	admin: "keptStaysAdmin",
	organization: "keptStaysOrganization",
	pi: "keptStaysPi",
} as const satisfies Readonly<Record<ConfigLayer, string>>;

/** The refusal of a removal or a move of a kept thing (target §8, "Kept things"): edit the file instead. */
export function keptStays(thing: ThingId, kept: KeptFrom): Error {
	return invalid("args", `things: ${thing} is kept from the ${kept.layer} layer's ${kept.file}: edit the file`, {
		message: messages.message(KEPT_STAYS[kept.layer], kept.file),
	});
}

/** The refusal of a keeper's write decided from a state of its file that is no longer the current one. */
export function staleConfig(file: string): Error {
	return invalid("args", `things: ${file} changed since this was decided`, {
		message: messages.message("staleConfig"),
	});
}

/** Whether `error` is a keeper's write refused for a stale state of its file (`staleConfig`). */
export function isStaleConfig(error: unknown): boolean {
	return isChordError(error, "invalid") && messageKey(error.details) === STALE_CONFIG;
}

/** `staleConfig`'s message key. */
const STALE_CONFIG = messages.message("staleConfig").key;

/** The message key of a refusal's details (`invalid`'s), if it has one. */
function messageKey(details: unknown): unknown {
	// The things layer's own refusals carry their message as their details (`invalid`'s third argument).
	return (details as { readonly message?: { readonly key?: unknown } } | undefined)?.message?.key;
}

/** The refusal of a kept make whose id is a live thing its keeper doesn't keep from its file in Pi. */
export function keptOtherwise(thing: ThingId): Error {
	return invalid("args", `things: ${thing} is no thing this keeper keeps from this file`, {
		message: messages.message("keptOtherwise"),
	});
}

/** The refusal of a keeper's removal of a thing it no longer keeps from its file. */
export function keptChanged(thing: ThingId): Error {
	return invalid("args", `things: ${thing} is no longer kept by this keeper from this file`, {
		message: messages.message("keptChanged"),
	});
}
