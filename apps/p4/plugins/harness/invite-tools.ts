// The agents' invite tools (target §6, §10): an invite link to a place or to a thing there (`invite`), what a newcomer
// to a session would reach besides it (`preview_invite`), a place's open links (`invites`), one link's address again
// (`invite_link`) and its end (`revoke_invite`). Each acts as the agents through the place's `Workspace` (the session
// when no `workspace` is given) with Share (Admin) there, as Share's invite sheet does, checked again in each write's
// commit. A link's address is the Pi's public one; without a public address it is a path on this machine (`local`).

import {
	agentTool,
	arr,
	bool,
	type Ctx,
	described,
	EpochMs,
	forbidden,
	GroupId,
	InviteAgents,
	InviteExpires,
	type InviteId,
	InviteLink,
	InviteLinks,
	InviteUses,
	int,
	isChordError,
	lit,
	type MessageData,
	NAME_MAX,
	nul,
	obj,
	opt,
	type P4Principal,
	PersonId,
	Rung,
	type Static,
	str,
	ThingId,
	union,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { MachineV1 } from "@earendil-works/p4/v1/environments";
import { chord } from "@earendil-works/p4/v1/worker";
import { unlessNotGiven } from "./get-thing.ts";
import { answered, defineTool } from "./harness-part.ts";
import { INVITE_TOOL, PREVIEW_INVITE_TOOL, REVOKE_INVITE_TOOL } from "./invite-cards.ts";
import { readOnce } from "./list-reads.ts";
import { PlaceArg, placeWith } from "./place-with.ts";

/** An open link's id, as the tools take it. */
const InviteArg = described(
	str<InviteId>(),
	`The link's id: an \`${INVITE_TOOL}\` answer's \`invite\` or an \`${agentTool(Workspace.name, "invites")}\` row's.`,
);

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
				described(InviteExpires, "How long it stays valid, in ms: a minute to 90 days; 7 days when left out."),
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
					`A group whoever opens it joins too: a \`${agentTool(Workspace.name, "groups")}\` row's \`group\` with ` +
						'`for: "invites"`.',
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

/** What `invite_link` answers. */
const LinkAnswer = obj({
	url: described(union([str(), nul()]), "The link, or `null`."),
	local: Local,
	withheld: opt(
		described(
			lit(true),
			"Its address isn't yours to hand out (it joins a group you don't manage): you may still revoke it.",
		),
	),
	people: arr(
		obj({
			person: described(PersonId, "Someone the link brought: it gave them a role or a membership, or made them."),
			name: described(str(), "Their name."),
			goes: described(
				bool(),
				"Whether `revoke_invite` with `removePeople` removes them from this Pi: the link made them and nothing " +
					"else keeps them.",
			),
		}),
	),
});

/** `invite_link`: an open link's address again. */
function inviteLinkTool(session: WorkspaceId) {
	return defineTool({
		name: agentTool(Workspace.name, "invite-link"),
		description:
			"An open invite link made at a place (needs Share there): its address again, and the people it brought, each " +
			"with whether revoking it with `removePeople` removes them from this Pi. Answers `{ url, local?, people }`; " +
			"`url` is `null` for a link gone, used up or expired, or made before links were kept to show again.",
		parameters: obj({ invite: InviteArg, workspace: PlaceArg }),
		structuredOutputSchema: LinkAnswer,
		replay: "safe",
		execute: async ({ invite, workspace }, _api, context) =>
			answered(
				await chord(async (ctx): Promise<Static<typeof LinkAnswer>> => {
					const at = workspace ?? session;
					const share = await placeWith(at, "share", "see invite links", ctx);
					// Its people apart from its address, as the page reads them: an address a caller may not hand out (a
					// group it doesn't manage) leaves who the link brought for its revoke to show.
					const people = await peopleOf(at, invite, ctx);
					const link = await withheld(share.inviteLink({ invite }, ctx));
					if (link === WITHHELD) return { url: null, withheld: true as const, people };
					return link === null ? { url: null, people } : { url: link.url, ...localOf(link.url), people };
				}, context),
			),
	});
}

/** `revoke_invite`: an open link ended at once. */
function revokeInviteTool(session: WorkspaceId) {
	return defineTool({
		name: REVOKE_INVITE_TOOL,
		description:
			"Ends an open invite link made at a place at once (needs Share there). With `removePeople`, also takes back " +
			"the roles and memberships it gave, and removes from this Pi the people it made whom nothing else keeps (" +
			`\`${agentTool(Workspace.name, "invite-link")}\`'s \`people\` with \`goes\`): tell the person who and ask first; ` +
			"only for a link `invites` lists (one no longer open is revoked without its people, or by a person). Answers `{}`.",
		parameters: obj({
			invite: InviteArg,
			removePeople: described(
				bool(),
				"Whether to take back what the link gave: roles, memberships, and the people it made whom nothing else keeps.",
			),
			workspace: PlaceArg,
		}),
		structuredOutputSchema: obj({}),
		execute: async ({ invite, removePeople, workspace }, _api, context) => {
			await chord(async (ctx) => {
				const at = workspace ?? session;
				const share = await placeWith(at, "share", "revoke invite links", ctx);
				// Its people only where `invite_link` showed them: an open link, listed (one expired, used up, its
				// newcomer mid-sign-in or its thing gone has no preview of whom it would remove).
				if (removePeople && !(await openAt(at, invite, ctx))) throw notOpen(invite, at);
				await share.revokeInvite({ invite, removePeople }, ctx);
			}, context);
			return answered(DONE);
		},
	});
}

/** A refused address read (`Workspace.inviteLink`): the caller could not make that link now, so may not hand it out. */
const WITHHELD = Symbol("withheld");

/**
 * What `read` answers, or `WITHHELD` where the link's check refuses it (`forbidden`, or the group's manager check:
 * `groupNotManaged`); every other failure thrown.
 */
async function withheld<T>(read: Promise<T>): Promise<T | typeof WITHHELD> {
	try {
		return await read;
	} catch (error) {
		if (!isChordError(error)) throw error;
		// A refusal's details carry the message the person sees (the things layer's refusals).
		const key = (error.details as { readonly message?: MessageData } | undefined)?.message?.key;
		if (error.code === "forbidden" || key === "groupNotManaged") return WITHHELD;
		throw error;
	}
}

/** The people open link `invite` of `at` brought, each with whether a revoke with its people removes them. */
async function peopleOf(at: WorkspaceId, invite: InviteId, ctx: Ctx<P4Principal>) {
	// A link no longer open has no people (its object admits no one).
	const brought = await unlessNotGiven(ctx.get(InviteLink, { workspace: at, invite }));
	const rows = brought === undefined ? [] : await readOnce(brought.people, ctx);
	return rows.map(({ person, name, goes }) => ({ person, name, goes }));
}

/** Whether `invite` is among `at`'s open links now (`InviteLinks`): one whose people `invite_link` shows. */
async function openAt(at: WorkspaceId, invite: InviteId, ctx: Ctx<P4Principal>): Promise<boolean> {
	const links = await ctx.get(InviteLinks, { workspace: at });
	return (await readOnce(links.list, ctx)).some((row) => row.invite === invite);
}

/** The refusal of a revoke with its people of a link that is no open link at `at`. */
function notOpen(invite: InviteId, at: WorkspaceId): Error {
	return forbidden(
		`${invite} is no open invite link at ${at}: revoke it without removePeople, or ask a person to (its people ` +
			"can't be shown first)",
	);
}
