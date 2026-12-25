// The agents' `move` and `preview-move` tools (target §6, "What the agent can reach"; §8, "Moving a workspace"): move a
// workspace with everything in it, or a thing living at a place, to another place, as a person does with the Move
// dialog; and read first what a workspace's move would take. Each acts as the agents: a workspace through its parent's
// `Workspace` (`moveWorkspace`, `parentWithMove`), a thing through the destination's (`moveThing`, from where
// `ThingPlace` says it lives), so their role decides (Move where it is and in `to`, and Share on what moves: Admin of
// it, as the commit checks again). Unlike removing and archiving, a move may take a place above the agents' session
// they are Admin of: the subtree keeps its ids, its transcripts and the role rows written in it, so their work goes
// on, and what they lose from above is what the report says. A workspace's report is `MovePreview`'s, read under the move's own check (refused as the move would
// be), before the move and in the agents' words (`MoveTaken`). The kinds' move options (`moveOption`, the page's) are
// not run: a moved session keeps its location and model. Each name is read before the write, for its card.

import {
	agentKind,
	agentTool,
	arr,
	bool,
	type Ctx,
	described,
	forbidden,
	int,
	invalid,
	lit,
	MovePreview,
	type MoveReport,
	obj,
	opt,
	Party,
	type PiRoamPrincipal,
	Rung,
	type Static,
	str,
	ThingId,
	ThingPlace,
	Workspace,
	WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import { noPlace } from "./agent-make.ts";
import { notLivingAt, unlessNotGiven } from "./get-thing.ts";
import { answered, defineTool } from "./harness-part.ts";
import { MOVE_TOOL, type MovedDetails } from "./move-card.ts";
import { located, moveAt, type ParentMove, parentWithMove, reachesKind } from "./parent-move.ts";
import { ROLE_FIX } from "./role-fix.ts";

/** Where `workspace` and `to` come from, as the descriptions say it. */
const PLACE_FROM = `a row's \`workspace\` of ${agentTool(Workspace.name, "workspaces")}`;

/** The `preview-move` tool's installed name (`pi__things__workspace__preview_move`). */
const PREVIEW_TOOL = agentTool(Workspace.name, "preview-move");

/** The tool that changes a session's location and model, as the descriptions name it (the sessions plugin's). */
const SESSION_CONFIGURE = "pi__sessions__session__configure";

/** What a workspace's move takes from it, as the agents read it (`MoveReport` without the share rows' fields). */
const MoveTaken = obj({
	things: described(
		arr(
			obj({
				thing: described(ThingId, "The thing's id."),
				kind: described(str(), "Its kind, as code-mode names write it."),
				name: described(str(), "Its name."),
			}),
		),
		"Things that come down to the workspace from its place now and would no longer (its agents lose them), not " +
			"living in it: what lives in it moves with it.",
	),
	unseenThings: described(int(), "How many more such things, which you aren't let in on (not named)."),
	parties: described(
		arr(
			obj({
				party: described(Party, "Who: a person, a group or a session's agents."),
				name: described(str(), "Their name."),
				role: described(Rung, "Their role at the workspace now."),
			}),
		),
		"Who has the workspace now only through its place above and would lose it.",
	),
	unseenParties: described(int(), "How many more would lose it, whom you don't see (not named)."),
	choices: described(
		arr(
			obj({
				thing: described(ThingId, "The lost thing they name."),
				what: described(
					str(),
					"What kind of choice, as `<plugin>:<key>`: the plugin keeping it and its message's key, which names it " +
						"(a session's location on a lost machine, a model of a lost login).",
				),
				count: described(int(), "How many such choices."),
			}),
		),
		"Stored choices in the workspace naming a lost thing: they stay as they are and read as unavailable until " +
			"someone picks again.",
	),
	archivedLeftOut: described(bool(), "Whether archived places inside were left out of `choices`."),
	groupUses: described(
		obj({ roles: int(), invites: int() }),
		"Roles and invites inside naming a group of a place it leaves: the move removes them (`move`: how many it removed).",
	),
});

/** What a workspace's move takes (see `MoveTaken`). */
type MoveTaken = Static<typeof MoveTaken>;

/** `move`'s answer: for a workspace, what it took. */
const Moved = obj({
	moved: lit(true),
	report: opt(
		described(
			MoveTaken,
			"Moving a workspace: what the move took, read right before it. Tell the person what was lost.",
		),
	),
});

/** `move`'s answer (see `Moved`). */
type Moved = Static<typeof Moved>;

/** `move`: moves a workspace or a thing to another place (see the file's head). */
export function moveTool() {
	return defineTool({
		name: MOVE_TOOL,
		description:
			"Moves a workspace with everything in it (`workspace` alone: " +
			PLACE_FROM +
			") or a thing living at a place (`thing`: a row with " +
			`\`from: "here"\` of ${agentTool(Workspace.name, "things")}; \`workspace\` is where it lives, found when left ` +
			`out) into the place \`to\` (${PLACE_FROM}). Your role decides: Move where it is now (a workspace: in ` +
			"its parent) and in `to`, and Admin of what moves: a move changes " +
			"who gets it, as sharing does. A moved workspace keeps its ids, transcripts and what lives in it; what came down " +
			"to it from its old place (things, people's access) stops and the new place's starts. A moved session keeps " +
			"its location and model, which may then be unavailable (`choices`): changing them is the person's, or yours " +
			`for any session you may configure (${SESSION_CONFIGURE} with \`session\`). Before moving a workspace, call ` +
			`${PREVIEW_TOOL}: when its report ` +
			"takes anything, tell the person what and ask first. Answers `{ moved: true }`, for a workspace with " +
			"`report` (what the move took: tell the person).",
		parameters: obj({ to: WorkspaceId, workspace: opt(WorkspaceId), thing: opt(ThingId) }),
		structuredOutputSchema: Moved,
		execute: async ({ to, workspace, thing }, api, context) => {
			const { details, answer } = await chord(async (ctx) => {
				if (thing !== undefined) return moveThing(thing, workspace, to, ctx);
				if (workspace !== undefined) return moveWorkspace(workspace, to, ctx);
				throw noTarget();
			}, context);
			await api.details(details, context);
			return { ...answered(answer), details };
		},
	});
}

/** `preview-move`: what moving a workspace would take, read as the move would be checked (see the file's head). */
export function previewMoveTool() {
	return defineTool({
		name: PREVIEW_TOOL,
		description:
			`Reads what moving \`workspace\` (${PLACE_FROM}) into \`to\` (${PLACE_FROM}) would take from it, moving ` +
			`nothing; refused as ${MOVE_TOOL} would be. Answers the report: when it names or counts anything, tell ` +
			"the person what would be lost and ask before moving.",
		parameters: obj({ workspace: WorkspaceId, to: WorkspaceId }),
		structuredOutputSchema: MoveTaken,
		replay: "safe",
		execute: async ({ workspace, to }, _api, context) =>
			answered(await chord(async (ctx) => (await checked(workspace, to, ctx)).report, context)),
	});
}

/** A workspace's move as the agents may make it: its parent with Move, its name, and what it would take. */
type Checked = ParentMove & { readonly report: MoveTaken };

/**
 * Moving `workspace` into `to` as the agents, checked: present there, Move in its parent and in `to`, Share in it, and
 * what it would take (`MovePreview`, which refuses the rest as the move would: a leaf, itself or below it).
 */
async function checked(workspace: WorkspaceId, to: WorkspaceId, ctx: Ctx<PiRoamPrincipal>): Promise<Checked> {
	const parent = await parentWithMove(workspace, "move", ctx);
	await destination(to, workspace, ctx);
	// Present there (`parentWithMove`), so held; Share is the move's own check, said in the agents' words.
	const own = await unlessNotGiven(ctx.get(Workspace, { workspace }));
	if (own === undefined || withTicks(own, "share") === undefined) throw notAdmin(workspace);
	const preview = await ctx.get(MovePreview, { parent: parent.parent, workspace, to });
	// Let go before the move: held across it, the preview reads the whole report again on the move's own change.
	try {
		return { ...parent, report: taken(preview.report.value) };
	} finally {
		preview.release();
	}
}

/** Moves `workspace` into `to` through its parent, as the agents; its name and what the move took. */
async function moveWorkspace(workspace: WorkspaceId, to: WorkspaceId, ctx: Ctx<PiRoamPrincipal>) {
	const { move, name, report } = await checked(workspace, to, ctx);
	const groupUses = await move.moveWorkspace({ workspace, to }, ctx);
	const details: MovedDetails = { name, moved: "workspace" };
	// The commit's count of group uses removed, over the report's (read before it).
	const answer: Moved = { moved: true, report: { ...report, groupUses } };
	return { details, answer };
}

/**
 * Moves `thing` from where it lives (`at`, checked; found when left out) into `to` through `to`'s `Workspace`, as the
 * agents; its name.
 */
async function moveThing(thing: ThingId, at: WorkspaceId | undefined, to: WorkspaceId, ctx: Ctx<PiRoamPrincipal>) {
	const place = await unlessNotGiven(ctx.get(ThingPlace, { thing }));
	if (place === undefined || (at !== undefined && place.workspace.value !== at)) throw notLivingAt(thing, at);
	const from = place.workspace.value;
	// Its row where it lives, for its name; a move or removal between the two reads finds none there.
	const answer = await located(from, thing, ctx);
	if (answer?.kind !== "ready" || answer.placement !== "here") throw notLivingAt(thing, at);
	await moveAt(from, thing, "move", ctx);
	const into = await destination(to, thing, ctx);
	// Share on it where it lives, as its row there says: the move's own check, said in the agents' words.
	if (!answer.row.shares) throw notAdmin(thing);
	await reachesKind(to, answer.row, "move", ctx);
	await into.moveThing({ thing, from }, ctx);
	const details: MovedDetails = { name: answer.row.name, moved: "thing" };
	const moved: Moved = { moved: true };
	return { details, answer: moved };
}

/** `to`'s `Workspace` with Move, as the agents, to move `target` there; else the refusal. */
async function destination(to: WorkspaceId, target: string, ctx: Ctx<PiRoamPrincipal>) {
	const place = await unlessNotGiven(ctx.get(Workspace, { workspace: to }));
	// Present there (`makes` is a present holder's), else no place for them, whether it exists or not.
	if (place?.makes === undefined) throw noPlace(to);
	const move = withTicks(place, "move");
	if (move === undefined) {
		throw forbidden(`you may not move ${target} into ${to}: your role there gives no Move (${ROLE_FIX})`);
	}
	return move;
}

/** The refusal of a move of `target` the agents aren't Admin of: a move changes who gets it, so needs Share on it. */
function notAdmin(target: string): Error {
	return forbidden(
		`you may not move ${target}: you aren't its Admin, and a move changes who gets it, as sharing does (${ROLE_FIX})`,
	);
}

/** `report` in the agents' words (see `MoveTaken`). */
function taken(report: MoveReport): MoveTaken {
	return {
		things: report.things.map(({ thing, kind, name }) => ({ thing, kind: agentKind(kind), name })),
		unseenThings: report.unseenThings,
		parties: report.parties.map(({ party, name, role }) => ({ party, name, role })),
		unseenParties: report.unseenParties,
		choices: report.choices.map(({ thing, what, count }) => ({
			thing,
			what: `${what.namespace}:${what.key}`,
			count,
		})),
		archivedLeftOut: report.archivedLeftOut,
		groupUses: report.groupUses,
	};
}

/** The refusal of a call naming neither `workspace` nor `thing`. */
function noTarget(): Error {
	return invalid(
		"args",
		"give `to` and `workspace` (a place to move) or `thing` (a thing to move, `workspace` where it lives)",
	);
}
