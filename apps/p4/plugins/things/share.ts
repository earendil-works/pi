// Share's writes and words shared by its rows (`share-rows.tsx`, the one Share) and its role menus: a role menu's
// choice written (`write`), every plugin role's label (`labelsOf`), and what a party's name opens (`targetOf`).

import type { Context, Party, ShareRow, ThingId, WorkspaceId } from "@earendil-works/p4/v1";
import type { RoleChoice } from "./role-menu.tsx";
import type { PluginRoles, ShareTicks } from "./share-ticks.ts";

/** Writes a role menu's choice for `row` (on `thing` when given): a rung or a plugin role set here, the row here unset, or None. */
export function write(
	share: ShareTicks,
	row: ShareRow,
	choice: RoleChoice,
	thing: ThingId | undefined,
	ctx: Context,
): Promise<unknown> {
	const on = thing === undefined ? {} : { thing };
	switch (choice.kind) {
		case "rung":
			return share.setRole({ party: row.party, role: choice.role, extras: [...row.extras], ...on }, ctx);
		case "extra": {
			const extras = row.extras.includes(choice.role)
				? row.extras.filter((each) => each !== choice.role)
				: [...row.extras, choice.role];
			return share.setRole({ party: row.party, role: row.role, extras, ...on }, ctx);
		}
		case "inherit":
			return share.unsetRole({ party: row.party, ...on }, ctx);
		case "remove":
			return share.setRole({ party: row.party, role: "none", ...on }, ctx);
	}
}

/** Every plugin role's label, people's and agents' (a row's role in words names any of them). */
export function labelsOf(roles: PluginRoles) {
	return [...roles.people, ...roles.agents];
}

/** What a party's name opens: a person's or a group's page as seen from `workspace`; an agent's nothing. */
export function targetOf(party: Party, workspace: WorkspaceId) {
	switch (party.kind) {
		case "person":
			return { kind: "person", workspace, person: party.person } as const;
		case "group":
			return { kind: "group", workspace, group: party.group } as const;
		case "agent":
			return undefined;
	}
}
