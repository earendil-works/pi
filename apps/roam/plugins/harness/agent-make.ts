// Making as a session's agents (target §6, §8): the one path every agent make tool takes.
// A make goes through the `Workspace` of the place it goes, checked at the commit as the caller.
// Refusals say only what the caller can see: a place they have no role in is one text whatever the cause; a refused
// kind is told from the kind's own data (`ThingKindsView`), never from anyone's rows. Agents get no role of their own
// on what they make, which every make tool's description says (`MAKER_NOTE`). An Override here make starts from what
// is in effect where it is made, reading the place's things list once.

import {
	type AnyKind,
	agentKind,
	agentTool,
	type Ctx,
	forbidden,
	type IdOf,
	type InputOf,
	idOf,
	isChordError,
	type KindName,
	type MakeFields,
	type MessageData,
	mayMake,
	thingsMessages as messages,
	type PiRoamPrincipal,
	type Reference,
	ThingKindsView,
	ThingsList,
	Workspace,
	type WorkspaceId,
	type WorkspaceKind,
	type WorkspaceKindView,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { unlessNotGiven } from "./get-thing.ts";
import { ROLE_FIX } from "./role-fix.ts";

/** The sentence every make tool's description ends with: agents get no maker's row (target §11). */
export const MAKER_NOTE =
	"You get no role of your own on what you make: your role at its place decides what you may do with it.";

/** Where a tool's `workspace` comes from, as its description says it. */
export const WORKSPACE_FROM = `\`workspace\` from ${agentTool(Workspace.name, "workspaces")}`;

/** Makes a thing of `Kind` in the session (`workspace` left out) or in `workspace`, as the session's agents. */
export async function makeAsAgents<K extends AnyKind>(
	here: Reference<typeof Workspace>,
	workspace: WorkspaceId | undefined,
	Kind: K,
	{ name, input }: MakeFields<NoInfer<InputOf<K>>>,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<IdOf<K>> {
	const place = await placeOf(here, workspace, ctx);
	await offered(place, Kind, ctx);
	// Offered something, a present holder has Make (`makeThing`, `makeWorkspace`).
	const { thing } = await translated(place.makeThing!({ kind: Kind.name, name, input }, ctx), place, Kind, ctx);
	// The commit made a thing of `Kind`: its id is one of `Kind`'s.
	return idOf(Kind, { thing, kind: Kind.name }) as IdOf<K>;
}

/** Makes a workspace of `Kind` right below `workspace` (a session holds none), as the session's agents. */
export async function makeWorkspaceAsAgents<K extends WorkspaceKind>(
	here: Reference<typeof Workspace>,
	workspace: WorkspaceId,
	Kind: K,
	{ name, input }: MakeFields<NoInfer<InputOf<K>>>,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<WorkspaceId> {
	const place = await placeOf(here, workspace, ctx);
	await offered(place, Kind, ctx);
	// Offered something, a present holder has Make.
	const made = await translated(place.makeWorkspace!({ kind: Kind.name, name, input }, ctx), place, Kind, ctx);
	return made.workspace;
}

/**
 * The thing of `Kind` in effect at `workspace` (the session when left out), opened there for this call scope: the last
 * row of its things list not hidden there; `undefined` when none is (a quiet place, or none above). The place is
 * checked first as a make's (`placeOf`), so an absent, unseen and inert place give a make's refusal before anything
 * is read.
 */
export async function inEffectAt<K extends AnyKind>(
	here: Reference<typeof Workspace>,
	workspace: WorkspaceId | undefined,
	Kind: K,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Reference<K["contract"]> | undefined> {
	const place = await placeOf(here, workspace, ctx);
	const at = place.info.value.workspace;
	const things = await unlessNotGiven(ctx.get(ThingsList, { workspace: at, kind: Kind.name, from: "" }));
	if (things === undefined) throw noPlace(at);
	// The list is sent only while followed: one look, then let go.
	const listed = await things.list.watch(ctx);
	const nearest = listed.value.rows.findLast((row) => !row.hidden);
	await listed.stop();
	if (nearest === undefined) return undefined;
	// Opened at the place itself (never through the session): what applies there is the agents' to read there. A
	// kind's contract is `K["contract"]`: TypeScript doesn't resolve the reference of a generic one.
	return (await ctx.get(Kind.contract, { workspace: at, thing: nearest.thing })) as Reference<K["contract"]>;
}

/**
 * The `Workspace` a make at `workspace` goes through, present: the session's own (`here`) when it is the session or
 * left out, else held as the agents for this call scope; refused alike when it doesn't exist, the agents have no
 * presence there, or they are inert there (no `makes`).
 */
async function placeOf(
	here: Reference<typeof Workspace>,
	workspace: WorkspaceId | undefined,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Reference<typeof Workspace>> {
	if (workspace === undefined || workspace === here.info.value.workspace) return here;
	const held = await unlessNotGiven(ctx.get(Workspace, { workspace }));
	if (held?.makes === undefined) throw noPlace(workspace);
	return held;
}

/** Refuses a make of `Kind` that `place`'s `makes` doesn't offer the agents, with the kind's own rule. */
async function offered(
	place: Reference<typeof Workspace>,
	Kind: { readonly name: KindName },
	ctx: Ctx<PiRoamPrincipal>,
) {
	// `placeOf` answers a present holder only: it has `makes`.
	if (!mayMake(place.makes!.value, Kind)) throw await mayNotMake(place, Kind, ctx);
}

/**
 * `made`'s answer; the commit's make refusal told with the kind's own rule, a Private make without Admin as such, every
 * other failure as it came.
 */
async function translated<T>(
	made: Promise<T>,
	place: Reference<typeof Workspace>,
	Kind: { readonly name: KindName },
	ctx: Ctx<PiRoamPrincipal>,
): Promise<T> {
	try {
		return await made;
	} catch (error) {
		const key = refusalKey(error);
		if (key === "makePrivateNeedsAdmin")
			throw forbidden(
				`you may not make ${agentKind(Kind.name)} in ${place.info.value.workspace}: making it Private needs Admin ` +
					`there (agents; ${ROLE_FIX})`,
				{ message: messages.message(key) },
			);
		if (key !== undefined && MAKE_REFUSALS.has(key)) throw await mayNotMake(place, Kind, ctx);
		throw error;
	}
}

/** The make refusals of the things layer (`make.ts`' `mayNotMake`): who may make the kind decides them. */
const MAKE_REFUSALS: ReadonlySet<string> = new Set([
	"mayNotMake",
	"makePeopleOnly",
	"makeAgentsNoUse",
	"oneHere",
	"leafHoldsNoWorkspaces",
	"appliesOnlyBelow",
	"needsViewer",
	"needsParticipant",
	"needsEditor",
	"needsAdmin",
	"policyInvalid",
	"policyNoMake",
	"policyNotListed",
	"policyLocked",
]);

/** The key of `error`'s message when it is a refusal of the things layer (`forbidden`); else `undefined`. */
function refusalKey(error: unknown): string | undefined {
	if (!isChordError(error) || error.code !== "forbidden") return undefined;
	// A refusal's details carry the message the person sees.
	const message = (error.details as { readonly message?: MessageData } | undefined)?.message;
	return message?.namespace === messages.namespace ? message.key : undefined;
}

/**
 * The refusal of a make of `Kind` in `place`, told from the kinds' own data (`ThingKindsView`, held by the session's
 * worker already): a workspace, or a thing that only shapes workspaces made below (`appliesOnlyBelow`), in a place that
 * holds none (a session, or a place whose kind no plugin registers now: it may have been a leaf, as the server's rule
 * says), only its plugin makes it, people only, or the rung agents need; for an `override` kind (one per place), that
 * one there is to be changed instead (with the kind's own tools). Never the caller's role or anyone's rows.
 */
async function mayNotMake(
	place: Reference<typeof Workspace>,
	Kind: { readonly name: KindName },
	ctx: Ctx<PiRoamPrincipal>,
) {
	const kinds = await ctx.get(ThingKindsView, {});
	// Device policy decides before anyone's role does: its refusal, by its layer, ends the question.
	const policy = kinds.policies.value[Kind.name];
	if (policy !== undefined)
		return forbidden(
			`you may not make ${agentKind(Kind.name)}: ${POLICY_WHY[policy.key]} (${LAYER_NAMES[policy.by]})`,
			{
				message: messages.message(policy.key, policy.by),
			},
		);
	const kind = kinds.kinds.value[Kind.name];
	const workspaceKind = kinds.workspaceKinds.value[Kind.name];
	const make = kind?.make ?? workspaceKind?.make ?? null;
	const { workspace, kind: placeKind } = place.info.value;
	// A workspace, and a thing that only shapes workspaces made below, go only where workspaces are held.
	const none =
		workspaceKind !== undefined || kind?.appliesOnlyBelow === true
			? holdsNone(workspace, placeKind, kinds.workspaceKinds.value[placeKind])
			: undefined;
	// Agents that are Admin there already (one of an override kind lives there) gain nothing by an elevation.
	const fix = withTicks(place, "share") === undefined ? `; ${ROLE_FIX}` : "";
	const why =
		none !== undefined
			? workspaceKind === undefined
				? `${none}: it shapes only workspaces made below its place`
				: none
			: make === null
				? "only its plugin makes it"
				: make.for === "people"
					? "people only: ask a person"
					: `making it needs ${RUNG_NAMES[make.atLeast.agents]} there (agents${fix})`;
	const one =
		none === undefined && kind?.override === true
			? `; if one lives there already, change that one (find it with ${agentTool(Workspace.name, "things")}; ` +
				`api("${agentKind(Kind.name)}") lists its tools)`
			: "";
	return forbidden(`you may not make ${agentKind(Kind.name)} in ${workspace}: ${why}${one}`, {
		message: messages.message("mayNotMake"),
	});
}

/**
 * Why place `workspace` of kind `placeKind` holds no workspaces (`holding`: its kind as registered now): a leaf, or a
 * kind no plugin registers now (it may have been a leaf: the server's rule); `undefined` while it holds them.
 */
function holdsNone(
	workspace: WorkspaceId,
	placeKind: KindName,
	holding: Pick<WorkspaceKindView, "leaf"> | undefined,
): string | undefined {
	if (holding === undefined)
		return `${workspace}'s kind ${agentKind(placeKind)} is not installed: it holds no workspaces`;
	return holding.leaf ? `${workspace} is a ${kindWord(placeKind)}, which holds no workspaces` : undefined;
}

/** A workspace kind as the agents' texts name it: its name's last part. */
export function kindWord(kind: KindName): string {
	return kind.slice(kind.lastIndexOf(".") + 1);
}

/** Why device policy refuses a make, as the agents read it. */
const POLICY_WHY = {
	policyInvalid: "the policy blocks this kind whole (its restriction can't be applied as written)",
	policyNoMake: "the policy doesn't allow making it",
	policyNotListed: "the policy only allows what its files list (they make those themselves)",
	policyLocked: "the policy sets it: change it in the policy, not here",
} as const;

/** A config layer as the agents' refusals name it. */
const LAYER_NAMES = { admin: "device policy", organization: "the organization's policy", pi: "pi.json" } as const;

/** A rung as a refusal names it. */
export const RUNG_NAMES = { viewer: "Viewer", participant: "Participant", editor: "Editor", admin: "Admin" } as const;

/**
 * The refusal of a place the agents have no role in: one text whether it exists, is unseen, or they are inert there.
 */
export function noPlace(workspace: WorkspaceId): Error {
	return forbidden(
		`${workspace} is no place you have a role in (${agentTool(Workspace.name, "workspaces")} lists them; ` +
			`${agentTool(Workspace.name, "ask-elevation")} asks for Admin for your session or a place above it)`,
		{ message: messages.message("notReachable") },
	);
}
