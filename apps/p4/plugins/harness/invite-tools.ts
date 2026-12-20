// The agents' invite tools (target §6, §10): an invite link to a place or to a thing there (`invite`), what a newcomer
// to a session would reach besides it (`preview_invite`), a place's open links (`invites`), one link's address again
// (`invite_link`) and its end (`revoke_invite`). Each acts as the agents through the place's `Workspace` (the session
// when no `workspace` is given) with Share (Admin) there, as Share's invite sheet does, checked again in each write's
// commit. A link's address is the Pi's public one; without a public address it is a path on this machine (`local`).

import {
	agentTool,
	arr,
	bool,
	described,
	EpochMs,
	GroupId,
	InviteAgents,
	type InviteId,
	InviteLinks,
	InviteUses,
	int,
	lit,
	NAME_MAX,
	nul,
	obj,
	opt,
	Rung,
	str,
	ThingId,
	union,
	Workspace,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { MachineV1 } from "@earendil-works/p4/v1/environments";
import { chord } from "@earendil-works/p4/v1/worker";
import { answered, defineTool } from "./harness-part.ts";
import { INVITE_TOOL, PREVIEW_INVITE_TOOL, REVOKE_INVITE_TOOL } from "./invite-cards.ts";
import { readOnce } from "./list-reads.ts";
import { PLACE_FROM, placeWith } from "./place-with.ts";

/** The place an invite tool acts at (`PLACE_FROM`). */
const PlaceArg = opt(described(WorkspaceId, `The place: ${PLACE_FROM}.`));

/** An open link's id, as the tools take it. */
const InviteArg = described(str<InviteId>({ max: 200 }), "The link's id: an `invite` answer's or an `invites` row's.");

/** How long a link stays valid at most and at least, as `Workspace.invite` bounds it. */
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** Whether a link's address is a path on this machine (the Pi has no public address), as answers say it. */
const Local = opt(
	described(
		lit(true),
		"The Pi has no public address: the link is a path, which works only on this machine after the address the " +
			"person opens Pi at (`http://localhost:<port>`). Tell the person.",
	),
);

/** A change's answer: nothing more. */
const DONE = {};

/** The invite tools of `pi__things__workspace` for session `session`'s agents. */
export function inviteTools(session: WorkspaceId) {
	return [
		inviteTool(session),
		previewInviteTool(session),
		invitesTool(session),
		inviteLinkTool(session),
		revokeInviteTool(session),
	];
}

/** `invite`: an invite link giving a role at a place or on a thing there. */
function inviteTool(session: WorkspaceId) {
	return defineTool({
		name: INVITE_TOOL,
		description:
			"Makes an invite link to a place, or to a thing there (needs Share there): whoever opens it gets `role` there " +
			"(and joins `group`), signing in as a new person who names themself, or as themself. Hand it only to whom the " +
			`person named. To a session, call ${PREVIEW_INVITE_TOOL} first. Answers \`{ url, invite, local? }\`.`,
		parameters: obj({
			role: described(Rung, "The role it gives: `viewer`, `participant`, `editor` or `admin`."),
			workspace: PlaceArg,
			thing: opt(
				described(
					ThingId,
					`A thing living at or coming down to the place (a \`${agentTool(Workspace.name, "things")}\` row's ` +
						"`thing`): the link gives a role on it alone.",
				),
			),
			uses: opt(described(InviteUses, "How many people may use it: a number, or `unlimited`; 1 when left out.")),
			expires: opt(
				described(
					int({ min: MINUTE, max: 90 * DAY }),
					"How long it stays valid, in ms: a minute to 90 days; 7 days when left out.",
				),
			),
			note: opt(
				described(
					str({ min: 1, max: NAME_MAX }),
					'The link\'s name ("for Kim"): Share shows it, and a one-use link offers it to the newcomer as their name.',
				),
			),
			group: opt(
				described(
					GroupId,
					`A group whoever opens it joins too: a \`${agentTool(Workspace.name, "groups")}\` row's.`,
				),
			),
		}),
		structuredOutputSchema: obj({
			url: described(str(), "The link: give it to the person to pass on."),
			invite: described(str(), "Its id, for `invite_link` and `revoke_invite`."),
			local: Local,
		}),
		execute: async ({ role, workspace, thing, uses, expires, note, group }, _api, context) => {
			const made = await chord(async (ctx) => {
				const share = await placeWith(workspace ?? session, "share", "invite", ctx);
				return share.invite(
					{
						role,
						...(thing === undefined ? {} : { target: { thing } }),
						...(uses === undefined ? {} : { uses }),
						...(expires === undefined ? {} : { expires }),
						...(note === undefined ? {} : { note }),
						...(group === undefined ? {} : { group }),
					},
					ctx,
				);
			}, context);
			return answered({ url: made.url, invite: made.invite, ...localOf(made.url) });
		},
	});
}

/** `local` for a link's address `url`: a path on this machine (`INVITE_PATH` and its token) when it has no origin. */
function localOf(url: string): { readonly local?: true } {
	return url.startsWith("/") ? { local: true } : {};
}

/** `preview_invite`: what a newcomer to a session would reach besides it. */
function previewInviteTool(session: WorkspaceId) {
	return defineTool({
		name: PREVIEW_INVITE_TOOL,
		description:
			"What a newcomer by an invite link to a session would reach besides it (needs Share there): the machines its " +
			"agents work on now, where they act for whoever may send to them. Tell the person before inviting. Answers " +
			"`{ machines }` (none outside a session).",
		parameters: obj({ workspace: PlaceArg }),
		structuredOutputSchema: obj({
			machines: described(
				arr(ThingId),
				"The machines' ids, as `things` rows of kind `pi__environments__machine` name them.",
			),
		}),
		replay: "safe",
		execute: async ({ workspace }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const at = workspace ?? session;
					await placeWith(at, "share", "invite", ctx);
					const agents = await ctx.get(InviteAgents, { workspace: at, agentsOn: MachineV1.name });
					return { machines: (await readOnce(agents.agents, ctx)).map(({ thing }) => thing) };
				}, context),
			),
	});
}

/** An open link as `invites` answers it. */
const LinkRow = obj({
	invite: InviteArg,
	note: described(str(), "Its name; empty for none."),
	role: described(Rung, "The role it gives."),
	thing: opt(described(obj({ thing: ThingId, name: str() }), "The thing it gives a role on alone, if any.")),
	uses: described(InviteUses, "How many people may use it."),
	used: described(int(), "How many have."),
	group: opt(described(obj({ group: GroupId, name: str() }), "The group whoever opens it joins, if any.")),
	expiresAt: described(EpochMs, "When it stops working (epoch ms)."),
});

/** `invites`: a place's open invite links. */
function invitesTool(session: WorkspaceId) {
	return defineTool({
		name: agentTool(Workspace.name, "invites"),
		description:
			"The open invite links made at a place (needs Share there): neither revoked, used up nor expired. Answers " +
			"`{ rows }`.",
		parameters: obj({ workspace: PlaceArg }),
		structuredOutputSchema: obj({ rows: arr(LinkRow) }),
		replay: "safe",
		execute: async ({ workspace }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const at = workspace ?? session;
					await placeWith(at, "share", "see invite links", ctx);
					const links = await ctx.get(InviteLinks, { workspace: at });
					const rows = (await readOnce(links.list, ctx)).map((row) => ({
						invite: row.invite,
						note: row.note,
						role: row.role,
						...(row.target === null ? {} : { thing: row.target }),
						uses: row.uses,
						used: row.used,
						...(row.group === null ? {} : { group: row.group }),
						expiresAt: row.expiresAt,
					}));
					return { rows };
				}, context),
			),
	});
}

/** `invite_link`: an open link's address again. */
function inviteLinkTool(session: WorkspaceId) {
	return defineTool({
		name: agentTool(Workspace.name, "invite-link"),
		description:
			"The address of an open invite link made at a place, again (needs Share there). Answers `{ url, local? }`; " +
			"`url` is `null` for a link gone, used up or expired, or made before links were kept to show again.",
		parameters: obj({ invite: InviteArg, workspace: PlaceArg }),
		structuredOutputSchema: obj({
			url: described(union([str(), nul()]), "The link, or `null`."),
			local: Local,
		}),
		replay: "safe",
		execute: async ({ invite, workspace }, _api, context) => {
			const link = await chord(async (ctx) => {
				const share = await placeWith(workspace ?? session, "share", "see invite links", ctx);
				return share.inviteLink({ invite }, ctx);
			}, context);
			return answered(link === null ? { url: null } : { url: link.url, ...localOf(link.url) });
		},
	});
}

/** `revoke_invite`: an open link ended at once. */
function revokeInviteTool(session: WorkspaceId) {
	return defineTool({
		name: REVOKE_INVITE_TOOL,
		description:
			"Ends an open invite link made at a place at once (needs Share there); with `removePeople`, also the roles it " +
			"gave (the people stay). Answers `{}`.",
		parameters: obj({
			invite: InviteArg,
			removePeople: described(bool(), "Whether to take back the roles and memberships the link gave."),
			workspace: PlaceArg,
		}),
		structuredOutputSchema: obj({}),
		execute: async ({ invite, removePeople, workspace }, _api, context) => {
			await chord(async (ctx) => {
				const share = await placeWith(workspace ?? session, "share", "revoke invite links", ctx);
				await share.revokeInvite({ invite, removePeople }, ctx);
			}, context);
			return answered(DONE);
		},
	});
}
