// The `Group` object (target §10): what a person (or a setup agent) holds of a group, one per group and caller, admitted
// by `GroupAccess` (the access index's group view): `change` grants the tick `change` (`addMember`,
// `removeMember`), `see` its info and members only, `none` denies with `notGiven`. Its info is what the admission read
// (a group's name and manager never change, and a gone group's row denies before anything reads it); its members are
// read live from the things store; an added member is checked against the picker in the write's operation (R18).
// `GroupAccess` follows the index through the handle the store contributes, as `Gives` does.

import {
	type Admission,
	type AdmitSelf,
	allow,
	constant,
	deny,
	type FacetHost,
	type P4Principal,
	type Static,
	type TickName,
	until,
	type Watchable,
} from "@earendil-works/p4/v1";
import { callerKey } from "@earendil-works/p4/v1/server";
import type { GroupAccess as Access } from "./access.ts";
import { callerOfKey, callerOfPrincipal, sourceOfPrincipal } from "./callers.ts";
import { AccessHandles, GroupAccess, ThingsStore } from "./contract.server.ts";
import { Group, type GroupInfo } from "./group.ts";
import { messages } from "./messages.ts";

/** How many members one page of `members` holds. */
const PAGE = 100;

/** What a holder of `Group` is admitted with: the tick granted (`change`, or none) and the group's info. */
type GroupAdmitted = { readonly granted: TickName<typeof Group>[]; readonly info: Static<typeof GroupInfo> };

/** The decisions of one group's row: `change` grants both calls, `see` the info and members only. */
type Decisions = { readonly change: Admission<GroupAdmitted>; readonly see: Admission<GroupAdmitted> };

/** The denial of a caller the group is nothing to. */
const DENIED: Admission<never> = deny("things: this group is not present for you", messages.message("notGiven"));

/** Serves `Group` and `GroupAccess` on `host`. */
export function serveGroup(host: FacetHost<P4Principal>): void {
	host.serve(
		Group,
		({ group }, principal, { info }, self) => {
			const store = self.get(ThingsStore, {});
			const by = sourceOfPrincipal(principal);
			const caller = callerOfPrincipal(principal);
			// A `listOf` member: read only while the caller watches it.
			const members = self.list("members", [[store.groupMembersNamed.ofGroup, { group }]], { first: PAGE });
			return {
				info: constant(info),
				members: self.derive([members.value], ([{ rows, moreAfter }]) => ({
					rows: rows.map(({ person, name, source }) => ({ person, name, source })),
					moreAfter,
				})),
				more: (ctx) => members.more(ctx),
				addMember: async ({ person }, ctx) => {
					await store.addToGroup({ group, person, source: by, caller }, ctx);
					return null;
				},
				removeMember: ({ person }, ctx) => store.removeMember({ group, person }, ctx),
			};
		},
		{ admit: admitGroup() },
	);
	host.serve(GroupAccess, ({ group, caller }, self) => {
		const handles = self.registry(AccessHandles);
		// A store object that ended ends this one's watchers: the next store's handle attaches again.
		self.retryOn(handles);
		return {
			access: self.follow<Access>(async (observer, ctx) => {
				for (;;) {
					const handle = await until(handles, (found) => found?.open === true, ctx);
					const attached = await handle!.group(group, callerOfKey(caller), observer, ctx);
					if (attached !== undefined) return attached;
				}
			}) as Watchable<Access>,
		};
	});
}

/**
 * The group's admission, while its row exists (a gone group is nothing, to the server too), with the info that row
 * holds: the server changes members; anyone else as their `GroupAccess` says, live. A row's decisions are made once
 * and kept while the row object lives, so a re-derive over unchanged sources hands Chord the same decision.
 */
function admitGroup() {
	const decided = new WeakMap<object, Decisions>();
	// The row is the store's (`outside` too): the info takes the fields it shows.
	const decisionsOf = (row: GroupAdmitted["info"]): Decisions => {
		let decisions = decided.get(row);
		if (decisions === undefined) {
			const info = { group: row.group, name: row.name, managedBy: row.managedBy };
			decisions = { change: allow({ granted: ["change"], info }), see: allow({ granted: [], info }) };
			decided.set(row, decisions);
		}
		return decisions;
	};
	return (
		{ group }: { readonly group: string },
		principal: P4Principal,
		self: AdmitSelf,
	): Watchable<Admission<GroupAdmitted>> => {
		const row = self.liveQuery(self.get(ThingsStore, {}).groups.one, { group }, { first: 1 });
		if (principal.kind === "server") {
			return self.derive([row], ([{ rows }]) => (rows[0] === undefined ? DENIED : decisionsOf(rows[0]).change));
		}
		const access = self.get(GroupAccess, { group, caller: callerKey(principal) }).access;
		return self.derive([row, access], ([{ rows }, now]) => {
			const found = rows[0];
			if (found === undefined || now === "none") return DENIED;
			return now === "change" ? decisionsOf(found).change : decisionsOf(found).see;
		});
	};
}
