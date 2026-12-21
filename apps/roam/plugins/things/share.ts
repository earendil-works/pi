// Share's writes and words, shared by its rows (`share-rows.tsx`) and its party sheets.

import type { Context, Party, RoleValue, Rung, ShareRow, ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { useMessageText } from "@earendil-works/pi-roam/v1/web";
import type { PluginRoles, ShareTicks } from "./share-ticks.ts";

/** A party sheet's role choice: a rung, a plugin role toggled, Use inherited, or Remove from here. */
export type RoleChoice =
	| { readonly kind: "rung"; readonly role: Rung }
	| { readonly kind: "extra"; readonly role: string }
	| { readonly kind: "inherit" }
	| { readonly kind: "remove" };

/**
 * A row's role, part by part: its rung (`rung`, worded), then the plugin roles its row adds, by their labels (the
 * page's `roleList` joins them in the reader's language).
 */
export function roleParts(
	row: Pick<ShareRow, "extras">,
	roles: readonly RoleValue[],
	rung: string,
	text: ReturnType<typeof useMessageText>,
): readonly string[] {
	const extras = row.extras.map((name) => {
		const role = roles.find((each) => each.name === name);
		return role === undefined ? name : text(role.label);
	});
	return [rung, ...extras];
}

/**
 * Writes a role choice for `row` (on `thing` when given): a rung or a plugin role set here, the row unset, or None. Each
 * changes only what it names, applied on the row as stored (a rung keeps the plugin roles, a plugin role the rung and
 * the others): two choices sent at once, here or elsewhere, both hold. A plugin role is turned on or off as the sheet
 * shows it (`row.extras`).
 */
export function write(
	share: Pick<ShareTicks, "setRole" | "setRoleExtra" | "unsetRole">,
	row: ShareRow,
	choice: RoleChoice,
	thing: ThingId | undefined,
	ctx: Context,
): Promise<unknown> {
	const on = thing === undefined ? {} : { thing };
	switch (choice.kind) {
		case "rung":
			return share.setRole({ party: row.party, role: choice.role, ...on }, ctx);
		case "extra":
			return share.setRoleExtra(
				{ party: row.party, extra: choice.role, on: !row.extras.includes(choice.role), ...on },
				ctx,
			);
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
