// The things layer's computed lists on the server (target §14): each list object of `lists.ts` per screen, admitted
// for a caller present in its workspace (the picker: holding Manage people or Manage ticks there), its rows a Chord
// list (`self.list`) over the ordered member of a source object per list, workspace, caller and filter (shared by
// every screen with equal params), which follows the World through the handle the store contributes (`AccessHandles`,
// as `Gives` does): the World computes the rows and tells their splices in the commit that changed them
// (`world-rows.ts`, `list-rows.ts`; the people picker's over its caller's offer, `picker-offers.ts`). And `Locate`, a
// keyed answer followed the same way (one source object per target and caller), whose admission is its answer: denied
// wherever no list would show the target.

import {
	type Admission,
	type AdmitSelf,
	allow,
	type FacetHost,
	type FollowAttachment,
	type JsonValue,
	LinkableList,
	Locate,
	LocateAnswer,
	local,
	ManagedRowOrder,
	ManagedThingsList,
	type OrderedRows,
	oneOf,
	type P4Principal,
	PartyRowOrder,
	PeopleList,
	PickerList,
	PickerRowOrder,
	type Self,
	str,
	ThingRowOrder,
	ThingsList,
	until,
	type Watchable,
} from "@earendil-works/p4/v1";
import { callerKey } from "@earendil-works/p4/v1/server";
import { DENIED } from "./admission.ts";
import { askerOfKey, callerOfKey } from "./callers.ts";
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

/**
 * The picker in a workspace for one caller and search (`PickerList`): `query` its folded words joined by one space
 * (`""`: none).
 */
const PickerRows = local("things.picker-rows", {
	version: 1,
	params: { workspace: str(), caller: str(), purpose: oneOf("party", "inviteGroup"), query: str() },
	members: { rows: PickerRowOrder },
});

/** Serves the computed lists' sources and list objects, and `Locate`, on `host`. */
export function serveLists(host: FacetHost<P4Principal>): void {
	serveLocate(host);
	host.serve(ThingRows, ({ list, workspace, caller, of, from, query }, self) => {
		const asker = askerOfKey(caller);
		return {
			rows: rowsOf(
				self,
				list === "things"
					? { list, workspace, asker, of, from }
					: { list, workspace, asker, of, words: wordsOfQuery(query) },
			),
		};
	});
	host.serve(ManagedRows, ({ workspace, caller, of, from }, self) => ({
		rows: rowsOf(self, { list: "managed", workspace, asker: askerOfKey(caller), of, from }),
	}));
	host.serve(PartyRows, ({ workspace, caller }, self) => ({
		rows: rowsOf(self, { list: "people", workspace, asker: askerOfKey(caller) }),
	}));
	host.serve(PickerRows, ({ workspace, caller, purpose, query }, self) => {
		const words = wordsOfQuery(query);
		return {
			rows: rowsOf(
				self,
				purpose === "party"
					? { list: "picker", workspace, caller: callerOfKey(caller), words }
					: { list: "inviteGroups", workspace, asker: askerOfKey(caller), words },
			),
		};
	});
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
	host.serve(
		PickerList,
		({ workspace, purpose, query }, principal, _admitted, self) => {
			// The query folded into words here (server code), so every way of typing the same words shares one source.
			const words = wordsOf(query).join(" ");
			const source = self.get(PickerRows, { workspace, caller: callerKey(principal), purpose, query: words });
			const list = self.list("rows", source.rows, { first: PAGE });
			return { list: list.value, more: (ctx) => list.more(ctx) };
		},
		{ admit: admitManager },
	);
}

/** Where one target sits for one caller (`Locate`): the World's keyed answer, followed. */
const Located = local("things.located", {
	version: 1,
	params: { workspace: str(), thing: str(), person: str(), group: str(), under: str(), caller: str() },
	members: { located: LocateAnswer },
});

/** Serves `Locate` on `host` over its source object `Located`, admitted by its answer (one `denied` for every case). */
function serveLocate(host: FacetHost<P4Principal>): void {
	host.serve(Located, ({ caller, ...target }, self) => {
		const handles = self.registry(AccessHandles);
		// As a list's source: a store object that ended ends the attachment, the next store's handle attaches again.
		self.retryOn(handles);
		const source = { ...target, asker: askerOfKey(caller) };
		return {
			located: self.follow<LocateAnswer>(async (observer, ctx) => {
				for (;;) {
					const handle = await until(handles, (found) => found?.open === true, ctx);
					const attached = await handle!.locate(source, observer, ctx);
					if (attached !== undefined) return attached;
				}
			}) as Watchable<LocateAnswer>,
		};
	});
	host.serve(
		Locate,
		(params, principal, _admitted, self) => ({
			located: self.get(Located, { ...params, caller: callerKey(principal) }).located,
		}),
		{
			admit: (params, principal, self) =>
				self.derive([self.get(Located, { ...params, caller: callerKey(principal) }).located], ([answer]) =>
					answer.kind === "denied" ? DENIED : PRESENT,
				),
		},
	);
}

/** A source param's words: its folded words joined by one space (`""`: none). */
function wordsOfQuery(query: string): readonly string[] {
	return query === "" ? [] : query.split(" ");
}

/**
 * A source's rows: the World's list `source` names, followed through the store's handle; a store that ended (its next
 * attempt's handle not yet there) is waited for, never attached to.
 */
function rowsOf<T extends JsonValue>(self: Self, source: ListSource): OrderedRows<T> {
	const handles = self.registry(AccessHandles);
	// A store object that ended (it failed) ends this source's attachment: the next store's handle attaches again.
	self.retryOn(handles);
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

/**
 * The picker's admission (target §14): the caller holds Manage people or Manage ticks in its workspace (their answer
 * on its own thing, through `Gives`), live: a caller who loses both is denied.
 */
function admitManager(
	{ workspace }: { readonly workspace: string },
	principal: P4Principal,
	self: AdmitSelf,
): Watchable<Admission<Present>> {
	const gives = self.get(Gives, { workspace, caller: callerKey(principal) }).answers;
	return self.derive([gives], ([answers]) => {
		const ticks = answers[workspace]?.ticks ?? [];
		return ticks.includes("managePeople") || ticks.includes("manageTicks") ? PRESENT : DENIED;
	});
}

/** What a present caller is admitted with: nothing (a list has no ticks). */
type Present = Record<string, never>;

/** A present caller's admission: one value, so an unchanged one re-admits nobody. */
const PRESENT: Admission<Present> = allow({});
