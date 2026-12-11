// The things plugin's server contract (`@earendil-works/p4/v1/server/things`): extra rows for the party picker.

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

/** On-demand listings for the owner's Add people and Add member pickers. The method determines the row's kind. */
export type PartyPickerCandidatesValue = {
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
export const PartyPickerCandidates = thingsPlugin.registry<
	PartyPickerCandidatesValue | undefined,
	readonly TableItem<PartyPickerCandidatesValue>[]
>("party-picker-candidates", { version: 1 });
