// The things plugin's server contract (`@earendil-works/p4/v1/server/things`): sources of extra party picker rows.

import type { Context, TableItem } from "@earendil-works/p4/v1";
import { thingsPlugin } from "./plugin.ts";

/** A picker row offered by a plugin, not a Pi person or group. */
export type PartyPickerCandidate = {
	/** Opaque selection key, unique within this contribution's listing; not a Pi ID or a grant of access. */
	readonly key: string;
	readonly label: string;
	/** Optional display text, such as an email address. */
	readonly detail?: string;
};

/** One plugin's on-demand listings for the owner's picker. The method determines the candidate's kind. */
export type PartyPickerSource = {
	/** All currently offered people. */
	people(context: Context): Promise<readonly PartyPickerCandidate[]>;
	/** All currently offered groups. Omitted if the contribution does not offer groups. */
	groups?(context: Context): Promise<readonly PartyPickerCandidate[]>;
};

/**
 * All available contributions in plugin order, or an empty list. Each item retains its contributing plugin and, for
 * an object contribution, its type. A plugin may contribute a watchable and withdraw its own value with `undefined`.
 * Listing methods honor the caller's context and reject on failure, rather than returning an empty list. The registry
 * keeps sources separate; it does not fetch rows or replace `PickerList`.
 */
export const PartyPickerSources = thingsPlugin.registry<
	PartyPickerSource | undefined,
	readonly TableItem<PartyPickerSource>[]
>("party-picker-sources", { version: 1 });
