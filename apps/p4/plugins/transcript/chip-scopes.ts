// Where the composer's sources look (target §18, "Scopes"): the composer's own place first (its workspace, working at
// `location` when its host chose one: the start screen's pill), then each place a mention chip adds through its
// type's `scope` (a workspace, a folder), in the draft's order, each once (by workspace and location). The completions
// render each source once per place, so `@webshop` written before an `@` makes webshop's models, files and things show
// too, in a running session as before one exists. Read from the draft at each change, but answered as the same array
// while the places stay the same: typing words renders nothing more.

import { Composer } from "@earendil-works/elanor-react";
import { checkValue, type JsonValue, type TableItem } from "@earendil-works/p4/v1";
import type { Location, LocationInput } from "@earendil-works/p4/v1/harness";
import type { MentionScope, MentionWhere } from "@earendil-works/p4/v1/mentions";
import { useRegistry } from "@earendil-works/p4/v1/web";
import { type MentionTypeEntry, MentionTypes } from "@earendil-works/p4/v1/web/mentions";
import { useCallback, useRef, useSyncExternalStore } from "react";
import type { Message } from "./chips.tsx";
import type { DraftStore } from "./draft.ts";

/** The places the composer's sources look in: the composer's own first, so there is always one. */
export type Scopes = readonly [MentionScope, ...MentionScope[]];

/** The mention types by name, as `MentionTypes` composes them. */
type Types = ReadonlyMap<string, TableItem<MentionTypeEntry>> | undefined;

/** What the last read found: the draft value and what it was read with, and the scopes. */
type Read = {
	readonly value: Message | undefined;
	readonly types: Types;
	readonly where: MentionWhere | undefined;
	readonly location: Location | null | undefined;
	readonly scopes: Scopes;
};

/** The places the composer's sources look in, for `store`'s draft (see the file's head). */
export function useChipScopes(store: DraftStore, where: MentionWhere, location: Location | null | undefined): Scopes {
	const types = useRegistry(MentionTypes);
	const last = useRef<Read | undefined>(undefined);
	const read = useCallback(() => {
		const value = store.read().value;
		const before = last.current;
		if (
			before !== undefined &&
			before.value === value &&
			before.types === types &&
			before.where === where &&
			before.location === location
		)
			return before.scopes;
		const found = chipScopes(value, types, where, location);
		// The same places keep their array: the sources keep their searches.
		const scopes = before !== undefined && sameScopes(before.scopes, found) ? before.scopes : found;
		last.current = { value, types, where, location, scopes };
		return scopes;
	}, [store, types, where, location]);
	return useSyncExternalStore(store.subscribe, read);
}

/** The places for `value`'s mention chips in `where`, the composer's own (at `location`) first (see the file's head). */
export function chipScopes(
	value: Message,
	types: Types,
	where: MentionWhere,
	location: Location | null | undefined,
): Scopes {
	const scopes: [MentionScope, ...MentionScope[]] = [{ workspace: where.workspace, location }];
	for (const segment of value) {
		if (!Composer.isChip(segment) || segment.kind !== "mention") continue;
		const entry = types?.get(segment.type)?.value;
		// A trust boundary: a draft's subject is stored data, from before its type changed or written by hand.
		if (entry?.page.scope === undefined || checkValue(entry.type.subject, segment.subject) !== undefined) continue;
		// Checked against the type's schema just above.
		const scope = entry.page.scope(segment.subject as JsonValue, segment.label, where);
		if (scope === undefined || scopes.some((seen) => sameScope(seen, scope))) continue;
		scopes.push(scope);
	}
	return scopes;
}

/** Whether `a` and `b` name one place: the same workspace and the same location (or both the workspace's own). */
export function sameScope(a: MentionScope, b: MentionScope): boolean {
	return a.workspace === b.workspace && sameLocation(a.location, b.location);
}

/** Whether two places' locations are the same: both left out, both `null`, or one machine and folder. */
function sameLocation(a: LocationInput | null | undefined, b: LocationInput | null | undefined): boolean {
	if (a === undefined || a === null || b === undefined || b === null) return a === b;
	return a.machine === b.machine && a.folder === b.folder;
}

/** Whether `a` and `b` name the same places in the same order. */
function sameScopes(a: readonly MentionScope[], b: readonly MentionScope[]): boolean {
	return a.length === b.length && a.every((scope, at) => sameScope(scope, b[at]!));
}
