// Share's writes and words, shared by its rows (`share-rows.tsx`) and its party sheets.

import type { Context, Party, RoleValue, Rung, ShareRow, ThingId, WorkspaceId } from "@earendil-works/p4/v1";
import type { useMessageText } from "@earendil-works/p4/v1/web";
import type { PluginRoles, ShareTicks } from "./share-ticks.ts";

/** A party sheet's role choice: a rung, a plugin role toggled, Use inherited, or Remove from here. */
export type RoleChoice =
	| { readonly kind: "rung"; readonly role: Rung }
	| { readonly kind: "extra"; readonly role: string }
	| { readonly kind: "inherit" }
	| { readonly kind: "remove" };

/** A row's role in words: its rung (`rung`, worded), then the plugin roles its row adds, by their labels. */
export function roleText(
	row: Pick<ShareRow, "extras">,
	roles: readonly RoleValue[],
	rung: string,
	text: ReturnType<typeof useMessageText>,
): string {
	const extras = row.extras.map((name) => {
		const role = roles.find((each) => each.name === name);
		return role === undefined ? name : text(role.label);
	});
	return [rung, ...extras].join(", ");
}

/**
 * Writes a role choice for `row` (on `thing` when given): a rung or a plugin role set here, the row unset, or None. A
 * rung keeps the plugin roles a row here may hold (`keptExtras`); a plugin role toggled is added or taken off as the
 * sheet shows it (`row.extras`), beside those kept.
 */
export function write(
	share: Pick<ShareTicks, "setRole" | "unsetRole">,
	row: ShareRow,
	choice: RoleChoice,
	offered: readonly RoleValue[],
	thing: ThingId | undefined,
	ctx: Context,
): Promise<unknown> {
	const on = thing === undefined ? {} : { thing };
	switch (choice.kind) {
		case "rung":
			return share.setRole({ party: row.party, role: choice.role, extras: keptExtras(row, offered), ...on }, ctx);
		case "extra": {
			const extras = keptExtras(row, offered).filter((each) => each !== choice.role);
			if (!row.extras.includes(choice.role)) extras.push(choice.role);
			return share.setRole({ party: row.party, role: row.role, extras, ...on }, ctx);
		}
		case "inherit":
			return share.unsetRole({ party: row.party, ...on }, ctx);
		case "remove":
			return share.setRole({ party: row.party, role: "none", ...on }, ctx);
	}
}

/**
 * The plugin roles a row of `row`'s party's own on its target is written with when its rung changes (Share's role
 * pick, Add people, a group's Used in): every one its own row there holds (`extrasHere`, which `setRole` keeps though
 * no kind there offers it any more), then those it has from elsewhere (`extras`, what Share shows) that the target
 * offers to its audience (`offered`), each once (a row an earlier store kept may name one twice, which `setRole`
 * refuses); never one set elsewhere that the target doesn't offer.
 */
export function keptExtras(row: Pick<ShareRow, "extras" | "extrasHere">, offered: readonly RoleValue[]): string[] {
	const kept = new Set(row.extrasHere);
	const names = new Set(offered.map((role) => role.name));
	for (const name of row.extras) if (names.has(name)) kept.add(name);
	return [...kept];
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
