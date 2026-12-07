// The sessions plugin's tools for a session's agents (target §6, §9, §20). Session defaults (`p4__sessions__defaults`)
// are an acting override kind: `make` makes an Override here at a place (Admin there for agents), starting from the
// defaults in effect there with the given fields replacing them; `read` and `edit` act on one by id, opened for the
// call (`getThing`), Edit an agent's only at Admin. Sessions (`p4__sessions__session`): `make` makes a session in a
// workspace where the agents may make one; the new session's own agents wait for a person's message (Send is a
// people's tick). Nothing is held for either.

import {
	agentTool,
	bool,
	type Ctx,
	obj,
	opt,
	type P4Principal,
	SessionId,
	str,
	Workspace,
	WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import {
	answered,
	chord,
	defineTool,
	getThing,
	inEffectAt,
	MAKER_NOTE,
	makeAsAgents,
	makeWorkspaceAsAgents,
	mayNot,
	type SessionObjects,
	thingTools,
	workspaceTools,
} from "@earendil-works/p4/v1/worker";
import { sessionOf } from "../things/contract.ts";
import {
	LocationOrNull,
	ModelChoiceOrNull,
	SessionDefaults,
	SessionDefaultsId,
	SessionDefaultsKind,
	SessionWorkspace,
	ViewOrNull,
} from "./contract.ts";

/** What a Defaults' fields may be given as: each one left out keeps the value it starts from. */
const Fields = {
	model: opt(ModelChoiceOrNull),
	location: opt(LocationOrNull),
	shared: opt(bool()),
	opensWith: opt(ViewOrNull),
};

/** A new Defaults' values where none is in effect: what a Pi's own starts with. */
const FIRST: SessionDefaults = { model: null, location: null, shared: true, opensWith: null };

/** Gives the session's agents the sessions plugin's tools (`facet`: the plugin's worker facet's `self`). */
export function sessionTools(self: Parameters<typeof thingTools>[0]): void {
	thingTools(self, SessionDefaultsKind, {
		description: "Session defaults: what a new session made at or below their place starts with.",
		tools: ({ here }) => [makeDefaults(here), readDefaults(), editDefaults()],
	});
	workspaceTools(self, SessionWorkspace, {
		description: "Sessions: places with an agent of their own; make one in a workspace.",
		tools: ({ here }) => [makeSession(here)],
	});
}

/** `values` with each field of `given` that is set replacing its own. */
function merged(values: SessionDefaults, given: Partial<SessionDefaults>): SessionDefaults {
	const out = { ...values };
	for (const [field, value] of Object.entries(given)) if (value !== undefined) Object.assign(out, { [field]: value });
	return out;
}

/** `make`: an Override here of the session defaults at a place, from the ones in effect there. */
function makeDefaults(here: SessionObjects["here"]) {
	return defineTool({
		name: "make",
		description:
			"Makes session defaults in your session, or in `workspace` (one place holds one: if one lives there, edit it), " +
			"starting from those in effect there; the fields you give replace theirs. Answers `{ defaults }`. " +
			MAKER_NOTE,
		parameters: obj({ workspace: opt(WorkspaceId), name: opt(str({ min: 1, max: 200 })), ...Fields }),
		structuredOutputSchema: obj({ defaults: SessionDefaultsId }),
		execute: async ({ workspace, name, ...given }, _api, context) => {
			const defaults = await chord(async (ctx) => {
				const nearest = await inEffectAt(here, workspace, SessionDefaultsKind, ctx);
				const from = withTicks(nearest, "read")?.defaults.value ?? FIRST;
				return makeAsAgents(
					here,
					workspace,
					SessionDefaultsKind,
					{ name: name ?? "Defaults", input: { defaults: merged(from, given) } },
					ctx,
				);
			}, context);
			return answered({ defaults });
		},
	});
}

/** `read`: session defaults' values. */
function readDefaults() {
	return defineTool({
		name: "read",
		description: `Reads session defaults' values (\`defaults\` from ${agentTool(Workspace.name, "things")}).`,
		parameters: obj({ defaults: SessionDefaultsId }),
		structuredOutputSchema: SessionDefaults,
		replay: "safe",
		execute: async ({ defaults }, _api, context) =>
			answered(await chord(async (ctx) => (await opened(defaults, "read", ctx)).defaults.value, context)),
	});
}

/** `edit`: session defaults' values changed, those left out kept. */
function editDefaults() {
	return defineTool({
		name: "edit",
		description:
			"Changes session defaults you may edit: the fields you give replace theirs. Answers the values as set.",
		parameters: obj({ defaults: SessionDefaultsId, ...Fields }),
		structuredOutputSchema: SessionDefaults,
		execute: async ({ defaults, ...given }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const ref = await getThing(SessionDefaultsKind, defaults, ctx);
					const editing = withTicks(ref, "edit");
					if (editing === undefined) throw mayNot(defaults, "edit", ref.granted);
					const values = merged(editing.defaults.value, given);
					await editing.set({ defaults: values }, ctx);
					return values;
				}, context),
			),
	});
}

/** Session defaults `defaults` opened for this call with Read; else refused with what the agents may do. */
async function opened(defaults: SessionDefaultsId, tick: "read", ctx: Ctx<P4Principal>) {
	const ref = await getThing(SessionDefaultsKind, defaults, ctx);
	const reading = withTicks(ref, tick);
	if (reading === undefined) throw mayNot(defaults, tick, ref.granted);
	return reading;
}

/** `make`: a session in a workspace where the agents may make one. */
function makeSession(here: SessionObjects["here"]) {
	return defineTool({
		name: "make",
		description:
			`Makes a session in \`workspace\` (from ${agentTool(Workspace.name, "workspaces")}): a place with an agent of ` +
			"its own. `shared: false` makes it Private (only people given a role in it, and Admins from above, see it); " +
			"left out, `shared`, `model` and `location` follow the nearest session defaults. Its own agents wait for a " +
			`person's message. Answers \`{ session }\`. ${MAKER_NOTE}`,
		parameters: obj({
			workspace: WorkspaceId,
			name: str({ min: 1, max: 200 }),
			model: opt(ModelChoiceOrNull),
			location: opt(LocationOrNull),
			shared: opt(bool()),
		}),
		structuredOutputSchema: obj({ session: SessionId }),
		execute: async ({ workspace, name, ...given }, _api, context) => {
			const input = Object.fromEntries(Object.entries(given).filter(([, value]) => value !== undefined));
			const made = await chord(
				(ctx) => makeWorkspaceAsAgents(here, workspace, SessionWorkspace, { name, input }, ctx),
				context,
			);
			return answered({ session: sessionOf(made) });
		},
	});
}
