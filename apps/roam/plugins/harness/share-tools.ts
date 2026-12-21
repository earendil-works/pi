// The agents' Share tools (target §6, §11): who has a role at a place or on a thing there (`roles`), whom they may give
// one (`candidates`), giving and taking roles (`set_role`, `set_role_extra`, `unset_role`) and Private (`set_private`,
// with `preview_private` first). Each acts as the agents through the place's `Workspace` (the session when no
// `workspace` is given), as Share on the page does: the roles list for anyone present there, everything else with
// Share (Admin) there, checked again in each write's commit. A write changes only what it names (`Workspace.setRole`
// the rung, `setRoleExtra` one plugin role), so calls of one script at once, or a person's meanwhile, all hold. A row
// for another session's agents outside their session makes that session Private in the same commit. Lists are read
// once in the call's scope; the agents picker a page at a time.

import {
	AgentsPicker,
	agentTool,
	arr,
	bool,
	type Ctx,
	described,
	int,
	Locate,
	matchesWords,
	NO_THING,
	NO_WORKSPACE,
	NOT_ASKED,
	nul,
	obj,
	opt,
	Party,
	PickerList,
	type PiRoamPrincipal,
	PrivatePreview,
	pluginRolesOf,
	QUERY_MAX,
	type Reference,
	Role,
	type RoleValue,
	Rung,
	ShareList,
	type ShareRow,
	type Static,
	str,
	ThingId,
	ThingKindsView,
	union,
	until,
	uuidv7,
	Workspace,
	WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import { noPlace } from "./agent-make.ts";
import { unlessNotGiven } from "./get-thing.ts";
import { answered, defineTool } from "./harness-part.ts";
import { pageOf, readOnce, valueOnce } from "./list-reads.ts";
import { PlaceArg, placeWith, presentPlace } from "./place-with.ts";
import {
	PREVIEW_PRIVATE_TOOL,
	SET_PRIVATE_TOOL,
	SET_ROLE_EXTRA_TOOL,
	SET_ROLE_TOOL,
	UNSET_ROLE_TOOL,
} from "./share-cards.ts";

/** The thing a Share tool acts on instead of the place. */
const ThingArg = opt(
	described(
		ThingId,
		`A thing living at or coming down to the place (a \`${agentTool(Workspace.name, "things")}\` row's \`thing\`): ` +
			"its own roles instead of the place's.",
	),
);

/** Who a role is for, as the tools take and answer it. */
const PartyField = described(
	Party,
	'Who: a person (`{ kind: "person", person }`), a group (`{ kind: "group", group }`) or a session\'s agents ' +
		`(\`{ kind: "agent", session }\`), as a \`${agentTool(Workspace.name, "candidates")}\` or ` +
		`\`${agentTool(Workspace.name, "roles")}\` row gives it.`,
);

/** A change's answer: nothing more. */
const DONE = {};

/** A party with a role, as `roles` answers it. */
const RoleRow = obj({
	party: PartyField,
	name: described(str(), "Their name; empty for a session's agents you may not name."),
	role: described(Rung, "Their role there now, wherever it comes from."),
	extras: described(arr(str()), "The plugin roles they have there besides their role."),
	from: described(
		union([WorkspaceId, nul()]),
		"Where the row that decides their role is set: `null` on what you asked about (the place, or the thing), else " +
			"the place it is set at.",
	),
	here: described(bool(), "Whether they have a row of their own here: what `unset_role` removes."),
	owner: described(bool(), "An owner of this Pi: Admin everywhere, which no tool changes."),
});

/** The plugin roles offered at a place or on a thing there, by name, for each audience. */
const Offered = obj({ people: arr(str()), agents: arr(str()) });

/** What `roles` answers. */
const Roles = obj({
	rows: arr(RoleRow),
	offered: opt(
		described(
			Offered,
			"Where you may give roles (Share at the place; on a thing, Admin on it too): the plugin roles " +
				"`set_role_extra` may give there, for people and groups, and for sessions' agents.",
		),
	),
});

/** The plugin roles offered at a place or on a thing there, by name, for each audience (see `Roles`). */
type Offered = Static<typeof Offered>;

/** A party one may give a role, as `candidates` answers it. */
const Candidate = obj({
	party: PartyField,
	name: described(str(), "Their name; empty for a session's agents you may not name."),
	members: opt(described(int(), "A group's member count, where you may see its members.")),
	place: opt(described(str(), "A session's agents: the name of the place the session is in.")),
});

/** What `candidates` answers. */
const Candidates = obj({
	rows: arr(Candidate),
	next: opt(described(int(), "Where the next page of sessions' agents starts: pass it as `after`.")),
});

/** How many sessions' agents a `candidates` page holds. */
const AGENTS_PAGE = 50;

/** The Share tools of `pi__things__workspace` for session `session`'s agents. */
export function shareTools(session: WorkspaceId) {
	return [
		rolesTool(session),
		candidatesTool(session),
		setRoleTool(session),
		setRoleExtraTool(session),
		unsetRoleTool(session),
		setPrivateTool(session),
		previewPrivateTool(session),
	];
}

/** `roles`: who has a role at a place or on a thing there, as Share shows it. */
function rolesTool(session: WorkspaceId) {
	return defineTool({
		name: agentTool(Workspace.name, "roles"),
		description:
			"Who has a role at a place, or on a thing there, as Share shows it: each party with its role, plugin roles, " +
			"where the deciding row is set and whether it has a row here; with Share there, also the plugin roles you " +
			"may give. Answers `{ rows, offered? }`.",
		parameters: obj({ workspace: PlaceArg, thing: ThingArg }),
		structuredOutputSchema: Roles,
		replay: "safe",
		execute: async ({ workspace, thing }, _api, context) =>
			answered(await chord(async (ctx) => rolesAt(workspace ?? session, thing, ctx), context)),
	});
}

/** The parties with a role at `at`, or on `thing` there, and the plugin roles offered there where the agents may give them. */
async function rolesAt(
	at: WorkspaceId,
	thing: ThingId | undefined,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Static<typeof Roles>> {
	const place = await presentPlace(at, ctx);
	const list = await unlessNotGiven(ctx.get(ShareList, { workspace: at, thing: thing ?? NO_THING }));
	if (list === undefined) throw noPlace(at);
	const rows = (await readOnce(list.list, ctx)).map(roleRow);
	const offered = await offeredAt(place, at, thing, ctx);
	return offered === undefined ? { rows } : { rows, offered };
}

/**
 * The plugin roles `setRoleExtra` takes at `at` where the agents have Share there (`Workspace.roles`), or on `thing`
 * there where Admin on it is theirs too (its row's `shares`): its kind's (`pluginRolesOf` over its `KindView`), as a
 * thing's Share offers them; else none.
 */
async function offeredAt(
	place: Reference<typeof Workspace>,
	at: WorkspaceId,
	thing: ThingId | undefined,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Offered | undefined> {
	const share = withTicks(place, "share");
	if (share === undefined) return undefined;
	if (thing === undefined) return namesOf(await valueOnce(share.roles, ctx));
	const located = (await unlessNotGiven(ctx.get(Locate, { ...NOT_ASKED, workspace: at, thing })))?.located.value;
	// A thing living or coming down there (a hidden one isn't shared there), with Admin on it as seen from there.
	if (located?.kind !== "ready" || (located.placement !== "here" && located.placement !== "above")) return undefined;
	if (!located.row.shares) return undefined;
	const view = (await ctx.get(ThingKindsView, {})).kinds.value[located.row.kind];
	if (view === undefined) return { people: [], agents: [] };
	return namesOf({
		people: pluginRolesOf(view.ticks, view.roles, "people"),
		agents: pluginRolesOf(view.ticks, view.roles, "agents"),
	});
}

/** Plugin roles as `roles` answers them: by name. */
function namesOf(roles: { readonly people: readonly RoleValue[]; readonly agents: readonly RoleValue[] }): Offered {
	return { people: roles.people.map(({ name }) => name), agents: roles.agents.map(({ name }) => name) };
}

/** A share row as `roles` answers it. */
function roleRow(row: ShareRow): Static<typeof RoleRow> {
	return {
		party: row.party,
		name: row.name,
		role: row.role,
		extras: row.extras,
		from: row.from,
		here: row.rowHere,
		owner: row.owner,
	};
}

/** `candidates`: the persons, groups and sessions' agents the agents may give a role at a place. */
function candidatesTool(session: WorkspaceId) {
	return defineTool({
		name: agentTool(Workspace.name, "candidates"),
		description:
			"Whom you may give a role at a place (needs Share there): persons and groups whose names match `query` " +
			`(every word; all when left out), then sessions' agents a page of ${AGENTS_PAGE} at a time (pass \`next\` as ` +
			"`after` for more of them). Answers `{ rows, next? }`; a row's `party` is what `set_role` takes.",
		parameters: obj({
			workspace: PlaceArg,
			query: opt(described(str({ max: QUERY_MAX }), "Words of the name to find.")),
			after: opt(
				described(int({ min: 0 }), "A page's `next`: sessions' agents from there on, no persons or groups."),
			),
		}),
		structuredOutputSchema: Candidates,
		replay: "safe",
		execute: async ({ workspace, query = "", after }, _api, context) =>
			answered(await chord(async (ctx) => candidatesAt(workspace ?? session, query, after, ctx), context)),
	});
}

/** The candidates at `at` matching `query`: persons and groups (on the first page) and a page of sessions' agents. */
async function candidatesAt(
	at: WorkspaceId,
	query: string,
	after: number | undefined,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Static<typeof Candidates>> {
	await placeWith(at, "share", "give roles", ctx);
	const people: Static<typeof Candidate>[] = [];
	if (after === undefined) {
		const picker = await ctx.get(PickerList, { workspace: at, purpose: "people" });
		for (const row of await readOnce(picker.list, ctx)) {
			if (query !== "" && !matchesWords(row.name, query)) continue;
			people.push({
				party: row.party,
				name: row.name,
				...(row.members === undefined ? {} : { members: row.members }),
			});
		}
	}
	// A screen of its own: the picker's window is one per screen, and this call's is the call's alone.
	const agents = await ctx.get(AgentsPicker, { workspace: at, screen: uuidv7(), parent: NO_WORKSPACE });
	const search = async () => {
		if (query === "") return;
		const shown = agents.list.value;
		await agents.search({ query }, ctx);
		await until(agents.list, (now) => now !== shown, ctx);
	};
	const page = await pageOf(agents, after ?? 0, AGENTS_PAGE, ctx, search);
	const rows = [
		...people,
		...page.rows.map((row) => ({
			party: row.party,
			name: row.name,
			...(row.place === undefined ? {} : { place: row.place.name }),
		})),
	];
	return page.next === undefined ? { rows } : { rows, next: page.next };
}

/** `set_role`: a party's role at a place or on a thing there, its plugin roles kept. */
function setRoleTool(session: WorkspaceId) {
	return defineTool({
		name: SET_ROLE_TOOL,
		description:
			"Gives a party a role at a place, or on a thing there (needs Share there): only the role changes, the plugin " +
			"roles its row there holds stay; `none` takes it out of here and below, its plugin roles with it (an Admin role " +
			"from above still passes: `roles` says what it has then). A role for another session's agents outside their " +
			"session makes that session Private. Answers `{}`.",
		parameters: obj({
			party: PartyField,
			role: described(Role, "The role: `viewer`, `participant`, `editor`, `admin`, or `none`."),
			workspace: PlaceArg,
			thing: ThingArg,
		}),
		structuredOutputSchema: obj({}),
		execute: async ({ party, role, workspace, thing }, _api, context) => {
			await chord(async (ctx) => {
				const share = await placeWith(workspace ?? session, "share", "give roles", ctx);
				await share.setRole({ party, role, ...(thing === undefined ? {} : { thing }) }, ctx);
			}, context);
			return answered(DONE);
		},
	});
}

/** `set_role_extra`: one plugin role on or off for a party with a role at a place or on a thing there. */
function setRoleExtraTool(session: WorkspaceId) {
	return defineTool({
		name: SET_ROLE_EXTRA_TOOL,
		description:
			"Turns one plugin role on or off for a party with a role at a place, or on a thing there (needs Share there), " +
			"keeping its role and its other plugin roles; a party whose role comes from above gets a row of its own here. " +
			"Answers `{}`.",
		parameters: obj({
			party: PartyField,
			extra: described(
				str({ max: 200 }),
				`The plugin role: one of \`${agentTool(Workspace.name, "roles")}\`' \`offered\`, or one the row has.`,
			),
			on: described(bool(), "`true` gives it, `false` takes it off."),
			workspace: PlaceArg,
			thing: ThingArg,
		}),
		structuredOutputSchema: obj({}),
		execute: async ({ party, extra, on, workspace, thing }, _api, context) => {
			await chord(async (ctx) => {
				const share = await placeWith(workspace ?? session, "share", "give roles", ctx);
				await share.setRoleExtra({ party, extra, on, ...(thing === undefined ? {} : { thing }) }, ctx);
			}, context);
			return answered(DONE);
		},
	});
}

/** `unset_role`: a party's own row at a place or on a thing there removed, its role from above applying again. */
function unsetRoleTool(session: WorkspaceId) {
	return defineTool({
		name: UNSET_ROLE_TOOL,
		description:
			"Removes a party's own row at a place, or on a thing there (needs Share there): the role it has from above, if " +
			"any, applies again (Share's Use inherited). Answers `{}`.",
		parameters: obj({ party: PartyField, workspace: PlaceArg, thing: ThingArg }),
		structuredOutputSchema: obj({}),
		execute: async ({ party, workspace, thing }, _api, context) => {
			await chord(async (ctx) => {
				const share = await placeWith(workspace ?? session, "share", "change roles", ctx);
				await share.unsetRole({ party, ...(thing === undefined ? {} : { thing }) }, ctx);
			}, context);
			return answered(DONE);
		},
	});
}

/** `set_private`: whether roles from above stop at a place. */
function setPrivateTool(session: WorkspaceId) {
	return defineTool({
		name: SET_PRIVATE_TOOL,
		description:
			"Makes a place Private (`private: true`: roles from above stop there, an Admin's excepted) or opens it again " +
			`(needs Share there). Before making one Private, call ${PREVIEW_PRIVATE_TOOL}, tell the person who would ` +
			"lose it and ask first. A session whose agents have a role outside it stays Private. Answers `{}`.",
		parameters: obj({ private: described(bool(), "`true`: Private; `false`: open."), workspace: PlaceArg }),
		structuredOutputSchema: obj({}),
		execute: async ({ private: closed, workspace }, _api, context) => {
			await chord(async (ctx) => {
				const share = await placeWith(workspace ?? session, "share", "change Private", ctx);
				await share.setPrivate({ private: closed }, ctx);
			}, context);
			return answered(DONE);
		},
	});
}

/** `preview_private`: who would lose their role at a place made Private. */
function previewPrivateTool(session: WorkspaceId) {
	return defineTool({
		name: PREVIEW_PRIVATE_TOOL,
		description:
			"Who would lose their role at a place made Private (needs Share there), changing nothing: each party with the " +
			"role it has there now. Answers `{ rows }`.",
		parameters: obj({ workspace: PlaceArg }),
		structuredOutputSchema: obj({
			rows: arr(
				obj({
					party: PartyField,
					name: described(str(), "Their name; empty for a session's agents you may not name."),
					role: described(Rung, "Their role there now."),
				}),
			),
		}),
		replay: "safe",
		execute: async ({ workspace }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const at = workspace ?? session;
					await placeWith(at, "share", "change Private", ctx);
					const preview = await ctx.get(PrivatePreview, { workspace: at });
					const leaving = await readOnce(preview.leaving, ctx);
					return { rows: leaving.map(({ party, name, role }) => ({ party, name, role })) };
				}, context),
			),
	});
}
