// The `Group` object (target §10): what a person (or a setup agent) holds of a group, one per group and caller,
// admitted by `GroupAccess` (the World's group view): `change` grants the tick `change` (`addMember`, `removeMember`,
// `renameGroup`), `see` its info and members only, `none` denies with `notGiven`; everyone while the group's row exists
// (a gone group's row denies before anything reads it). Its info is the group's row read live, starting from the row
// the first admission read and keeping the last row it read until the removal's denial lands (a rename changes no one's
// admission, and no holder is ever shown info no row had); its members are read live from the things store, whole; each
// change is checked again at the write's turn: the manager check (a manager who lost it since is refused), and for an
// added member the picker. `GroupAccess` follows the index through the handle the store contributes, as `Gives` does.

import {
	type Admission,
	type AdmitSelf,
	allow,
	deny,
	type FacetHost,
	type GroupId,
	type P4Principal,
	type Static,
	type TickName,
	type Watchable,
} from "@earendil-works/p4/v1";
import { callerKey } from "@earendil-works/p4/v1/server";
import type { GroupAccess as Access } from "./access-rules.ts";
import { callerOfKey, callerOfPrincipal, sourceOfPrincipal } from "./callers.ts";
import { AccessHandles, attachToWorld, GroupAccess, type GroupRow, ThingsStore } from "./contract.server.ts";
import { Group, type GroupInfo } from "./group.ts";
import { messages } from "./messages.ts";

/**
 * What a holder of `Group` is admitted with: the tick granted (`change`, or none) and the group's info as its first
 * admission read it.
 */
type GroupAdmitted = { readonly granted: TickName<typeof Group>[]; readonly info: Static<typeof GroupInfo> };

/** The denial of a caller the group is nothing to. */
const DENIED: Admission<never> = deny("things: this group is not present for you", messages.message("notGiven"));

/** Serves `Group` and `GroupAccess` on `host`. */
export function serveGroup(host: FacetHost<P4Principal>): void {
	host.serve(
		Group,
		({ group }, principal, admitted, self) => {
			const store = self.get(ThingsStore, {});
			const by = sourceOfPrincipal(principal);
			const caller = callerOfPrincipal(principal);
			const found = self.liveQuery(store.groups.one, { group }, { first: 1 });
			// The last row read: a removal empties the query before its denial lands, and the info keeps the row it
			// had (the same object: no frame) rather than one no row had.
			let last = admitted.info;
			return {
				info: self.derive([found], ([{ rows }]) => {
					const row = rows[0];
					if (row !== undefined) last = infoOf(group, row);
					return last;
				}),
				// A `listOf` member read whole: read only while the caller watches it. The rows as the query maps them:
				// an unchanged member keeps its object, so a change costs what changed.
				members: self.list("members", [[store.groupMembersNamed.ofGroup, { group }]]).value,
				addMember: async ({ person }, ctx) => {
					await store.addToGroup({ group, person, source: by, caller }, ctx);
					return null;
				},
				removeMember: ({ person }, ctx) => store.removeMember({ group, person, caller }, ctx),
				renameGroup: ({ name }, ctx) => store.renameGroup({ group, name, caller }, ctx),
			};
		},
		{ admit: admitGroup },
	);
	host.serve(GroupAccess, ({ group, callerKey: caller }, self) => {
		const handles = self.registry(AccessHandles);
		// A store object that ended ends this one's watchers: the next store's handle attaches again.
		self.retryOn(handles);
		return {
			access: self.follow<Access>((observer, ctx) =>
				attachToWorld(handles, (handle) => handle.group(group, callerOfKey(caller), observer, ctx), ctx),
			) as Watchable<Access>,
		};
	});
}

/**
 * The group's admission, while its row exists (a gone group is nothing, to the server too): as the caller's
 * `GroupAccess` says, live (`AccessRules.groupAccess`, the server's `change` included), with the info of the row its
 * first allow read. Its two decisions are made at that allow and kept: a rename answers an equal decision, so nothing
 * is admitted again (the object's info follows the row itself).
 */
function admitGroup(
	{ group }: { readonly group: GroupId },
	principal: P4Principal,
	self: AdmitSelf,
): Watchable<Admission<GroupAdmitted>> {
	const row = self.liveQuery(self.get(ThingsStore, {}).groups.one, { group }, { first: 1 });
	const access = self.get(GroupAccess, { group, callerKey: callerKey(principal) }).access;
	let decisions: { readonly change: Admission<GroupAdmitted>; readonly see: Admission<GroupAdmitted> } | undefined;
	return self.derive([row, access], ([{ rows }, now]) => {
		const found = rows[0];
		if (found === undefined || now === "none") return DENIED;
		decisions ??= decisionsOf(infoOf(group, found));
		return decisions[now];
	});
}

/** The two decisions of a group that exists, with its info `info`: its manager's, with `change`, and a reader's. */
function decisionsOf(info: Static<typeof GroupInfo>) {
	return { change: allow({ granted: ["change"], info }), see: allow({ granted: [], info }) } as const;
}

/** Group `group`'s info from its row `row`: the fields the info shows. */
function infoOf(group: GroupId, row: Static<typeof GroupRow>): Static<typeof GroupInfo> {
	return { group, name: row.name, managedBy: row.managedBy };
}
