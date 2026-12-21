// The agents' group tools (target §6, §10): the groups one may give a role at a place (`groups`), a group with its
// members (`group`), making, renaming and deleting a group (`make_group`, `rename_group`, `remove_group`) and its
// members (`add_member`, `remove_member`). A group is managed where it was made: Share (Admin) at its managing place
// changes it, as on its page; making and deleting go through a place's `Workspace` (Share there), the rest through the
// `Group` as the agents, its manager check asked again at each write's turn. The agents see the groups they manage
// alone (a group's members show to its managers and to persons present where it has a role); any other group is one
// refusal, existing or not.

import {
	agentTool,
	arr,
	bool,
	type Ctx,
	described,
	forbidden,
	Group,
	GroupId,
	int,
	ManagedBy,
	thingsMessages as messages,
	NAME_MAX,
	obj,
	oneOf,
	opt,
	PersonId,
	PickerList,
	type PiRoamPrincipal,
	str,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import { unlessNotGiven } from "./get-thing.ts";
import {
	ADD_MEMBER_TOOL,
	MAKE_GROUP_TOOL,
	REMOVE_GROUP_TOOL,
	REMOVE_MEMBER_TOOL,
	RENAME_GROUP_TOOL,
} from "./group-cards.ts";
import { answered, defineTool } from "./harness-part.ts";
import { readOnce } from "./list-reads.ts";
import { PlaceArg, placeWith } from "./place-with.ts";
import { ROLE_FIX } from "./role-fix.ts";

/** A group's id, as the tools take it. */
const GroupArg = described(
	GroupId,
	`The group: a \`${agentTool(Workspace.name, "groups")}\` row's \`group\`, a \`${agentTool(Workspace.name, "make-group")}\` ` +
		`answer's, or a \`${agentTool(Workspace.name, "candidates")}\` row's party's \`group\`.`,
);

/** A person's id, as the member tools take it. */
const PersonArg = described(
	PersonId,
	`The person: a \`${agentTool(Workspace.name, "candidates")}\` row's party's \`person\`, or a ` +
		`\`${agentTool(Workspace.name, "group")}\` member's.`,
);

/** A group's name: 1 to `NAME_MAX` characters. */
const GroupName = described(str({ min: 1, max: NAME_MAX }), "The group's name.");

/** A change's answer: nothing more. */
const DONE = {};

/** The group tools of `pi__things__workspace` for session `session`'s agents. */
export function groupTools(session: WorkspaceId) {
	return [
		groupsTool(session),
		groupTool(),
		makeGroupTool(session),
		renameGroupTool(),
		removeGroupTool(),
		addMemberTool(),
		removeMemberTool(),
	];
}

/** `groups`: the groups one may give a role at a place. */
function groupsTool(session: WorkspaceId) {
	return defineTool({
		name: agentTool(Workspace.name, "groups"),
		description:
			"The groups you may give a role at a place (needs Share there): those with a role there and those it " +
			'manages; with `for: "invites"`, the groups an invite link from there may join instead (`invite`\'s ' +
			"`group`). Answers `{ rows }`.",
		parameters: obj({
			workspace: PlaceArg,
			for: opt(
				described(
					oneOf("roles", "invites"),
					"`roles` (when left out): whom to give a role; `invites`: what an invite link may join.",
				),
			),
		}),
		structuredOutputSchema: obj({
			rows: arr(
				obj({
					group: described(GroupId, "The group's id."),
					name: described(str(), "Its name."),
					members: opt(described(int(), "How many members it has, where you may see them.")),
				}),
			),
		}),
		replay: "safe",
		execute: async ({ workspace, for: use = "roles" }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const at = workspace ?? session;
					await placeWith(at, "share", use === "roles" ? "give roles" : "make invite links", ctx);
					// The pickers' own: Share's for a role, the invite sheet's for a link's group.
					const purpose = use === "roles" ? "people" : "inviteGroup";
					const picker = await ctx.get(PickerList, { workspace: at, purpose });
					const rows = [];
					for (const { party, name, members } of await readOnce(picker.list, ctx)) {
						if (party.kind !== "group") continue;
						rows.push({ group: party.group, name, ...(members === undefined ? {} : { members }) });
					}
					return { rows };
				}, context),
			),
	});
}

/** `group`: a group with who manages it and its members. */
function groupTool() {
	return defineTool({
		name: agentTool(Workspace.name, "group"),
		description:
			"A group as you may see it: its name, who manages it and its members (each with whether `remove_member` takes " +
			"them out). Answers `{ group, name, managedBy, members }`.",
		parameters: obj({ group: GroupArg }),
		structuredOutputSchema: obj({
			group: described(GroupId, "The group's id."),
			name: described(str(), "Its name."),
			managedBy: described(
				ManagedBy,
				"Who changes it: a place (`workspace`: Share there), Pi's owners (`people`), or a provider or plugin " +
					"syncing it (no tool changes those).",
			),
			members: arr(
				obj({
					person: described(PersonId, "The member."),
					name: described(str(), "Their name."),
					removable: described(bool(), "Whether `remove_member` takes them out (a synced membership stays)."),
				}),
			),
		}),
		replay: "safe",
		execute: async ({ group }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const held = await groupSeen(group, ctx);
					const info = held.info.value;
					const members = (await readOnce(held.members, ctx)).map(({ person, name, removable }) => ({
						person,
						name,
						removable,
					}));
					return { group: info.group, name: info.name, managedBy: info.managedBy, members };
				}, context),
			),
	});
}

/** `make_group`: a group a place manages. */
function makeGroupTool(session: WorkspaceId) {
	return defineTool({
		name: MAKE_GROUP_TOOL,
		description:
			"Makes a group a place manages (needs Share there), with no members and no role: give it one with `set_role`, " +
			"add members with `add_member`, or invite into it with `invite`'s `group`. Answers `{ group }`.",
		parameters: obj({ name: GroupName, workspace: PlaceArg }),
		structuredOutputSchema: obj({ group: described(GroupId, "The new group's id.") }),
		execute: async ({ name, workspace }, _api, context) =>
			answered({
				group: await chord(
					async (ctx) =>
						(await placeWith(workspace ?? session, "share", "make groups", ctx)).makeGroup({ name }, ctx),
					context,
				),
			}),
	});
}

/** `rename_group`: a group renamed by its manager. */
function renameGroupTool() {
	return defineTool({
		name: RENAME_GROUP_TOOL,
		description: "Renames a group you manage (Share at its managing place). Answers `{}`.",
		parameters: obj({ group: GroupArg, name: GroupName }),
		structuredOutputSchema: obj({}),
		execute: async ({ group, name }, _api, context) => {
			await chord(async (ctx) => (await groupChanged(group, ctx)).renameGroup({ name }, ctx), context);
			return answered(DONE);
		},
	});
}

/** `remove_group`: a group deleted by its manager, through its managing place. */
function removeGroupTool() {
	return defineTool({
		name: REMOVE_GROUP_TOOL,
		description:
			"Deletes a group you manage (Share at its managing place), for good: its roles, memberships and the invite " +
			"links joining it go; its members stay. Tell the person what it takes (`group` lists its members) and ask first. " +
			"Answers `{}`.",
		parameters: obj({ group: GroupArg }),
		structuredOutputSchema: obj({}),
		execute: async ({ group }, _api, context) => {
			await chord(async (ctx) => {
				const managedBy = (await groupSeen(group, ctx)).info.value.managedBy;
				// The agents see the groups they manage alone: a place's, its Share theirs.
				if (managedBy.kind !== "workspace") throw notManaged(group);
				await (await placeWith(managedBy.workspace, "share", "delete groups", ctx)).removeGroup({ group }, ctx);
			}, context);
			return answered(DONE);
		},
	});
}

/** `add_member`: a person put into a group by its manager. */
function addMemberTool() {
	return defineTool({
		name: ADD_MEMBER_TOOL,
		description:
			"Puts a person into a group you manage (Share at its managing place); they get what the group has. Answers `{}`.",
		parameters: obj({ group: GroupArg, person: PersonArg }),
		structuredOutputSchema: obj({}),
		execute: async ({ group, person }, _api, context) => {
			await chord(async (ctx) => (await groupChanged(group, ctx)).addMember({ person }, ctx), context);
			return answered(DONE);
		},
	});
}

/** `remove_member`: a person taken out of a group by its manager. */
function removeMemberTool() {
	return defineTool({
		name: REMOVE_MEMBER_TOOL,
		description:
			"Takes a person out of a group you manage (Share at its managing place); a membership a provider syncs stays. " +
			"Answers `{}`.",
		parameters: obj({ group: GroupArg, person: PersonArg }),
		structuredOutputSchema: obj({}),
		execute: async ({ group, person }, _api, context) => {
			await chord(async (ctx) => (await groupChanged(group, ctx)).removeMember({ person }, ctx), context);
			return answered(DONE);
		},
	});
}

/** Group `group` as the agents see it, for this call; else the one refusal of a group they can't see. */
async function groupSeen(group: GroupId, ctx: Ctx<PiRoamPrincipal>) {
	const held = await unlessNotGiven(ctx.get(Group, { group }));
	if (held === undefined) {
		throw forbidden(
			`${group} is no group you can see (you see the groups you manage: Share at their place; \`groups\` lists ` +
				"those you may give a role at a place)",
			{ message: messages.message("notReachable") },
		);
	}
	return held;
}

/** Group `group` with its change tick, as the agents; else the refusal naming who changes it. */
async function groupChanged(group: GroupId, ctx: Ctx<PiRoamPrincipal>) {
	const change = withTicks(await groupSeen(group, ctx), "change");
	if (change === undefined) throw notManaged(group);
	return change;
}

/** The refusal of changing `group`, which the agents may see but don't manage. */
function notManaged(group: GroupId): Error {
	return forbidden(`you may not change ${group}: only its manager may (Share at its managing place; ${ROLE_FIX})`);
}
