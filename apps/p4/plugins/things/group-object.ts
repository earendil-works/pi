// The `Group` object (target §10): what a person (or a setup agent) holds of a group, one per group and caller, admitted
// by `GroupAccess` (the access index's group view): `change` grants the tick `change` (`addMember`,
// `removeMember`), `see` its info and members only, `none` denies with `notGiven`. Its info and members are read live
// from the things store; an added member is checked against the picker in the write's operation (R18). `GroupAccess`
// follows the index through the handle the store contributes, as `Gives` does.

import {
	type Admission,
	type AdmitSelf,
	allow,
	deny,
	type FacetHost,
	type P4Principal,
	type TickName,
	until,
	type Watchable,
} from "@earendil-works/p4/v1";
import { callerKey } from "@earendil-works/p4/v1/server";
import type { GroupAccess as Access } from "./access.ts";
import { callerOfKey, callerOfPrincipal, sourceOfPrincipal } from "./callers.ts";
import { AccessHandles, GroupAccess, ThingsStore } from "./contract.server.ts";
import { Group } from "./group.ts";
import { messages } from "./messages.ts";

/** How many members one page of `members` holds. */
const PAGE = 100;

/** A decision granting `change`, which gives both calls; one value, so an unchanged decision is the same. */
const CHANGES: Admission<{ readonly granted: TickName<typeof Group>[] }> = allow({ granted: ["change"] });

/** A decision granting the group's info and members only. */
const SEES: Admission<{ readonly granted: TickName<typeof Group>[] }> = allow({ granted: [] });

/** The denial of a caller the group is nothing to. */
const DENIED: Admission<never> = deny("things: this group is not present for you", messages.message("notGiven"));

/** Serves `Group` and `GroupAccess` on `host`. */
export function serveGroup(host: FacetHost<P4Principal>): void {
	host.serve(
		Group,
		({ group }, principal, _admitted, self) => {
			const store = self.get(ThingsStore, {});
			const row = self.liveQuery(store.groups.one, { group }, { first: 1 });
			const by = sourceOfPrincipal(principal);
			const caller = callerOfPrincipal(principal);
			// A `listOf` member: read only while the caller watches it.
			const members = self.list("members", [[store.groupMembersNamed.ofGroup, { group }]], { first: PAGE });
			return {
				// Admitted while the group exists (for everyone, the server too): its row is there.
				info: self.derive([row], ([{ rows }]) => ({ group, name: rows[0]!.name, managedBy: rows[0]!.managedBy })),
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
		{ admit: admitGroup },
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
 * The group's admission: the server changes members while the group exists; anyone else as their `GroupAccess` says
 * (a gone group: `none`), live.
 */
function admitGroup(
	{ group }: { readonly group: string },
	principal: P4Principal,
	self: AdmitSelf,
): Watchable<Admission<{ readonly granted: TickName<typeof Group>[] }>> {
	if (principal.kind === "server") {
		// The server changes the members of a group that exists; a gone group is nothing, to the server too.
		const row = self.liveQuery(self.get(ThingsStore, {}).groups.one, { group }, { first: 1 });
		return self.derive([row], ([{ rows }]) => (rows.length > 0 ? CHANGES : DENIED));
	}
	const access = self.get(GroupAccess, { group, caller: callerKey(principal) }).access;
	return self.derive([access], ([now]) => (now === "change" ? CHANGES : now === "see" ? SEES : DENIED));
}
