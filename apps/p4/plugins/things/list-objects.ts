// The things layer's computed lists on the server (target §14): each list object of `lists.ts` per screen, admitted
// for a caller present in its workspace, its rows a Chord list (`self.list`) over the ordered member of a source object
// per list, workspace, caller and filter (shared by every screen with equal params), which follows the World through
// the handle the store contributes (`AccessHandles`, as `Gives` does): the World computes the rows and tells their
// splices in the commit that changed them (`world-rows.ts`, `list-rows.ts`).

import {
	type Admission,
	type AdmitSelf,
	allow,
	type FacetHost,
	type FollowAttachment,
	type JsonValue,
	LinkableList,
	local,
	ManagedRowOrder,
	ManagedThingsList,
	type OrderedRows,
	oneOf,
	type P4Principal,
	PartyRowOrder,
	PeopleList,
	type Self,
	str,
	ThingRowOrder,
	ThingsList,
	until,
	type Watchable,
} from "@earendil-works/p4/v1";
import { callerKey } from "@earendil-works/p4/v1/server";
import { DENIED } from "./admission.ts";
import { askerOfKey } from "./callers.ts";
import { AccessHandles, Gives } from "./contract.server.ts";
import { wordsOf } from "./fold.ts";
import type { ListSource } from "./list-rows.ts";

/** How many rows a list's first page and each `more` take (target §14: a page of 50). */
const PAGE = 50;

/** Where things come from, as a list's param says it (`""`: both). */
const From = oneOf("", "here", "above");

/**
 * The things a caller sees in a workspace (`ThingsList`) or may link there (`LinkableList`), one source per caller and
 * filter: `query` the linkable list's folded words joined by one space (`""`: none).
 */
const ThingRows = local("things.thing-rows", {
	version: 1,
	params: { list: oneOf("things", "linkable"), workspace: str(), caller: str(), of: str(), from: From, query: str() },
	members: { rows: ThingRowOrder },
});

/** The management listing of a workspace for one caller and filter (`ManagedThingsList`). */
const ManagedRows = local("things.managed-rows", {
	version: 1,
	params: { workspace: str(), caller: str(), of: str(), from: From },
	members: { rows: ManagedRowOrder },
});

/** The parties present in a workspace as one caller sees them (`PeopleList`). */
const PartyRows = local("things.party-rows", {
	version: 1,
	params: { workspace: str(), caller: str() },
	members: { rows: PartyRowOrder },
});

/** Serves the computed lists' sources and list objects on `host`. */
export function serveLists(host: FacetHost<P4Principal>): void {
	host.serve(ThingRows, ({ list, workspace, caller, of, from, query }, self) => ({
		rows: rowsOf(
			self,
			(asker) =>
				list === "things"
					? { list, workspace, asker, of, from }
					: { list, workspace, asker, of, words: query === "" ? [] : query.split(" ") },
			caller,
		),
	}));
	host.serve(ManagedRows, ({ workspace, caller, of, from }, self) => ({
		rows: rowsOf(self, (asker) => ({ list: "managed", workspace, asker, of, from }), caller),
	}));
	host.serve(PartyRows, ({ workspace, caller }, self) => ({
		rows: rowsOf(self, (asker) => ({ list: "people", workspace, asker }), caller),
	}));
	host.serve(
		ThingsList,
		({ workspace, of, from }, principal, _admitted, self) => {
			const source = self.get(ThingRows, {
				list: "things",
				workspace,
				caller: callerKey(principal),
				of,
				from,
				query: "",
			});
			const list = self.list("rows", source.rows, { first: PAGE });
			return { list: list.value, more: (ctx) => list.more(ctx) };
		},
		{ admit: admitPresent },
	);
	host.serve(
		LinkableList,
		({ workspace, of, query }, principal, _admitted, self) => {
			// The query folded into words here (server code), so every way of typing the same words shares one source.
			const words = wordsOf(query).join(" ");
			const caller = callerKey(principal);
			const source = self.get(ThingRows, { list: "linkable", workspace, caller, of, from: "", query: words });
			const list = self.list("rows", source.rows, { first: PAGE });
			return { list: list.value, more: (ctx) => list.more(ctx) };
		},
		{ admit: admitPresent },
	);
	host.serve(
		ManagedThingsList,
		({ workspace, of, from }, principal, _admitted, self) => {
			const source = self.get(ManagedRows, { workspace, caller: callerKey(principal), of, from });
			const list = self.list("rows", source.rows, { first: PAGE });
			return { list: list.value, more: (ctx) => list.more(ctx) };
		},
		{ admit: admitPresent },
	);
	host.serve(
		PeopleList,
		({ workspace }, principal, _admitted, self) => {
			const source = self.get(PartyRows, { workspace, caller: callerKey(principal) });
			const list = self.list("rows", source.rows, { first: PAGE });
			return { list: list.value, more: (ctx) => list.more(ctx) };
		},
		{ admit: admitPresent },
	);
}

/**
 * A source's rows: the World's computed list `sourceOf` names for the caller with key `caller`, followed through the
 * store's handle; a store that ended (its next attempt's handle not yet there) is waited for, never attached to.
 */
function rowsOf<T extends JsonValue>(
	self: Self,
	sourceOf: (asker: ReturnType<typeof askerOfKey>) => ListSource,
	caller: string,
): OrderedRows<T> {
	const handles = self.registry(AccessHandles);
	// A store object that ended (it failed) ends this source's attachment: the next store's handle attaches again.
	self.retryOn(handles);
	const source = sourceOf(askerOfKey(caller));
	return self.ordered<T>(async (observer, ctx) => {
		for (;;) {
			const handle = await until(handles, (found) => found?.open === true, ctx);
			const attached = await handle!.rows(source, observer, ctx);
			if (attached !== undefined) return attached as FollowAttachment<T[]>;
		}
	});
}

/** A list object's admission: the caller present in its workspace (their answer on its own thing, through `Gives`). */
function admitPresent(
	{ workspace }: { readonly workspace: string },
	principal: P4Principal,
	self: AdmitSelf,
): Watchable<Admission<Present>> {
	const gives = self.get(Gives, { workspace, caller: callerKey(principal) }).answers;
	return self.derive([gives], ([answers]) => (answers[workspace] === undefined ? DENIED : PRESENT));
}

/** What a present caller is admitted with: nothing (a list has no ticks). */
type Present = Record<string, never>;

/** A present caller's admission: one value, so an unchanged one re-admits nobody. */
const PRESENT: Admission<Present> = allow({});
