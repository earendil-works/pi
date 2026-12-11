// The `Group` object (target §10): what a person (or a setup agent) holds of a group, one per group and caller,
// admitted by `GroupAccess` (the World's group view): `change` grants the tick `change` (`addMember`, `removeMember`,
// `renameGroup`), `see` its info and members only, `none` denies with `notGiven`; everyone while the
// group's row exists (a gone group's row denies before anything reads it). Its info is the group's row read live (a
// rename changes no one's admission); its members are read live from the things store, whole; an added member is
// checked against the picker at the write's turn, a rename against the manager check.
// `GroupAccess` follows the index through the handle the store contributes, as `Gives` does.

import {
	type Admission,
	type AdmitSelf,
	allow,
	deny,
	type FacetHost,
	type GroupId,
	type ManagedBy,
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

/** What a holder of `Group` is admitted with: the tick granted (`change`, or none). */
type GroupAdmitted = { readonly granted: TickName<typeof Group>[] };

/** The two admissions of a group that exists: its manager's, with `change`, and a reader's. */
const CHANGE: Admission<GroupAdmitted> = allow({ granted: ["change"] });
const SEE: Admission<GroupAdmitted> = allow({ granted: [] });

/** The denial of a caller the group is nothing to. */
const DENIED: Admission<never> = deny("things: this group is not present for you", messages.message("notGiven"));

/** Serves `Group` and `GroupAccess` on `host`. */
export function serveGroup(host: FacetHost<P4Principal>): void {
	host.serve(
		Group,
		({ group }, principal, _admitted, self) => {
			const store = self.get(ThingsStore, {});
			const by = sourceOfPrincipal(principal);
			const caller = callerOfPrincipal(principal);
			const found = self.liveQuery(store.groups.one, { group }, { first: 1 });
			return {
				// The admission denies once the row is gone, so a row is there while this object is.
				info: self.derive([found], ([{ rows }]) => infoOf(group, rows[0])),
				// A `listOf` member read whole: read only while the caller watches it. The rows as the query maps them:
				// an unchanged member keeps its object, so a change costs what changed.
				members: self.list("members", [[store.groupMembersNamed.ofGroup, { group }]]).value,
				addMember: async ({ person }, ctx) => {
					await store.addToGroup({ group, person, source: by, caller }, ctx);
					return null;
				},
				removeMember: ({ person }, ctx) => store.removeMember({ group, person }, ctx),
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
 * `GroupAccess` says, live (`AccessRules.groupAccess`, the server's `change` included). A rename answers an equal
 * decision: nothing is admitted again.
 */
function admitGroup(
	{ group }: { readonly group: GroupId },
	principal: P4Principal,
	self: AdmitSelf,
): Watchable<Admission<GroupAdmitted>> {
	const row = self.liveQuery(self.get(ThingsStore, {}).groups.one, { group }, { first: 1 });
	const access = self.get(GroupAccess, { group, callerKey: callerKey(principal) }).access;
	return self.derive([row, access], ([{ rows }, now]) => {
		if (rows[0] === undefined || now === "none") return DENIED;
		return now === "change" ? CHANGE : SEE;
	});
}

/**
 * Group `group`'s info from its row `row`, the fields the info shows. No row only in the moment before its removal's
 * denial lands: an empty name, the owners' as manager.
 */
function infoOf(group: GroupId, row: Static<typeof GroupRow> | undefined): Static<typeof GroupInfo> {
	return { group, name: row?.name ?? "", managedBy: row?.managedBy ?? PEOPLE };
}

const PEOPLE: ManagedBy = { kind: "people" };
