// The sessions plugin's tools for a session's agents (target §6, §9, §20). Session defaults (`p4__sessions__defaults`)
// are an acting override kind: `make` makes an Override here at a place (Admin there for agents), starting from the
// defaults in effect there with the given fields replacing them; `read` and `edit` act on one by id, opened for the
// call (`getThingWith`), Edit an agent's only at Admin; `edit` changes only the fields given, in the store's commit
// (`setFields`), so a script's edits at once all hold. Sessions (`p4__sessions__session`): `make` makes a session in a
// workspace where the agents may make one; the new session's own agents wait for a person's message (Send is a
// people's tick). Nothing is held for either. The session's agent thing (`p4__sessions__agent`): `move` moves the
// calling conversation (target §9, "A move applies from the next run"): the main agent moves the session (its default
// for new top-level conversations and the main conversation, as a person's pick in the header does), a subagent only
// itself; through the agent thing's `moveLocation` with its Configure and the server's checks; it applies from the
// conversation's next run (the harness pins a run's location at its start).

import {
	agentTool,
	bool,
	conversationKey,
	type FacetSelf,
	forbidden,
	invalid,
	type Location,
	MAIN_CONVERSATION,
	type MachineId,
	Machines,
	obj,
	opt,
	SessionId,
	sessionOf,
	str,
	Workspace,
	WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import {
	answered,
	chord,
	defineTool,
	getThingWith,
	inEffectAt,
	MAKER_NOTE,
	makeAsAgents,
	makeWorkspaceAsAgents,
	type SessionObjects,
	thingTools,
	WORKSPACE_FROM,
	workspaceTools,
} from "@earendil-works/p4/v1/worker";
import {
	AgentKind,
	DefaultsFields,
	FIRST_DEFAULTS,
	LocationOrNull,
	ModelChoiceOrNull,
	SessionDefaults,
	SessionDefaultsId,
	SessionDefaultsKind,
	SessionWorkspace,
} from "./contract.ts";

/** Where a Defaults' id comes from, as the tools' descriptions say it. */
const DEFAULTS_FROM = `\`defaults\` from ${agentTool(Workspace.name, "things")} or a make's answer`;

/** Gives the session's agents the sessions plugin's tools (`self`: the plugin's worker facet's). */
export function sessionTools(self: FacetSelf): void {
	thingTools(self, SessionDefaultsKind, {
		description: "Session defaults: what a new session made at or below their place starts with.",
		tools: ({ here }) => [makeDefaults(here), readDefaults(), editDefaults()],
	});
	workspaceTools(self, SessionWorkspace, {
		description: "Sessions: places with an agent of their own; make one in a workspace.",
		tools: ({ here }) => [makeSession(here)],
	});
	thingTools(self, AgentKind, {
		description: "Your session's agents: where you work.",
		tools: (objects) => [moveSelf(objects)],
	});
}

/** `make`: an Override here of the session defaults at a place, from the ones in effect there. */
function makeDefaults(here: SessionObjects["here"]) {
	return defineTool({
		name: "make",
		description:
			`Makes session defaults in your session, or in a place (${WORKSPACE_FROM}; one place holds one: if one ` +
			"lives there, edit it), starting from those in effect there; the fields you give replace theirs. Answers " +
			`\`{ defaults }\`. ${MAKER_NOTE}`,
		parameters: obj({ workspace: opt(WorkspaceId), name: opt(str({ min: 1, max: 200 })), ...DefaultsFields }),
		structuredOutputSchema: obj({ defaults: SessionDefaultsId }),
		execute: async ({ workspace, name = "Session defaults", ...given }, _api, context) => {
			const defaults = await chord(async (ctx) => {
				const nearest = await inEffectAt(here, workspace, SessionDefaultsKind, ctx);
				const from = withTicks(nearest, "read")?.defaults.value ?? FIRST_DEFAULTS;
				return makeAsAgents(
					here,
					workspace,
					SessionDefaultsKind,
					{ name, input: { defaults: { ...from, ...given } } },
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
		description: `Reads session defaults' values (${DEFAULTS_FROM}).`,
		parameters: obj({ defaults: SessionDefaultsId }),
		structuredOutputSchema: SessionDefaults,
		replay: "safe",
		execute: async ({ defaults }, _api, context) =>
			answered(
				await chord(
					async (ctx) => (await getThingWith(SessionDefaultsKind, defaults, "read", ctx)).defaults.value,
					context,
				),
			),
	});
}

/** `edit`: session defaults' values changed, those left out kept: in the store's commit, so edits at once both hold. */
function editDefaults() {
	return defineTool({
		name: "edit",
		description:
			`Changes session defaults you may edit (${DEFAULTS_FROM}): the fields you give replace theirs, the others ` +
			"stay. Answers the values as set.",
		parameters: obj({ defaults: SessionDefaultsId, ...DefaultsFields }),
		structuredOutputSchema: SessionDefaults,
		execute: async ({ defaults, ...given }, _api, context) =>
			answered(
				await chord(
					async (ctx) => (await getThingWith(SessionDefaultsKind, defaults, "edit", ctx)).setFields(given, ctx),
					context,
				),
			),
	});
}

/** `make`: a session in a workspace where the agents may make one. */
function makeSession(here: SessionObjects["here"]) {
	return defineTool({
		name: "make",
		description:
			`Makes a session in a workspace (${WORKSPACE_FROM}): a place with an agent of its own. \`shared: false\` ` +
			"makes it Private (only people given a role in it, and Admins from above, see it); left out, `shared`, " +
			"`model` and `location` follow the nearest session defaults. Its own agents wait for a person's message. " +
			`Answers \`{ session }\`. ${MAKER_NOTE}`,
		parameters: obj({
			workspace: WorkspaceId,
			name: str({ min: 1, max: 200 }),
			model: opt(ModelChoiceOrNull),
			location: opt(LocationOrNull),
			shared: opt(bool()),
		}),
		structuredOutputSchema: obj({ session: SessionId }),
		execute: async ({ workspace, name, ...input }, _api, context) => {
			const made = await chord(
				(ctx) => makeWorkspaceAsAgents(here, workspace, SessionWorkspace, { name, input }, ctx),
				context,
			);
			return answered({ session: sessionOf(made) });
		},
	});
}

/** `move`: the calling conversation moved to another folder, from its next run (see the file's head). */
function moveSelf({ here, agent }: SessionObjects) {
	return defineTool({
		name: "move",
		description:
			"Moves you to another folder, or to another machine, from your next run (after this answer): this run's " +
			"tool calls stay where " +
			"they are. The main agent moves the session (new conversations start there; subagents following it move at " +
			"their next run); a subagent moves only itself. `folder`: a full path. `machine`: a machine's id, or a name " +
			"exactly one machine here has; left out, the one you work on. Needs Work on the machine. Answers where you " +
			"will work, and `note`: from when.",
		parameters: obj({
			folder: str({ min: 1, max: 4096, pattern: "^/" }),
			machine: opt(str({ min: 1, max: 200 })),
		}),
		structuredOutputSchema: obj({ machine: str(), folder: str(), note: str() }),
		execute: async ({ folder, machine }, api, context) => {
			const conversation = conversationKey(api.conversationId);
			const moved = await chord(async (ctx) => {
				const configured = withTicks(agent, "configure");
				if (configured === undefined)
					throw forbidden("p4__sessions__agent__move: you may not move this conversation");
				const listed = await configured.settings.watch(ctx);
				// A's own choices are sent only while followed: one look, then let go.
				const own = (key: string) => listed.value.rows.find((row) => row.conversation === key)?.location;
				const now = own(conversation) ?? own(MAIN_CONVERSATION) ?? configured.location.value;
				await listed.stop();
				const found = await machineOf(here.info.value.workspace, machine, now, ctx);
				const location: Location = { machine: found.machine, folder: folder as Location["folder"] };
				// The main agent moves the session: its default too, as a person's pick does.
				if (conversation === MAIN_CONVERSATION) await configured.moveLocation({ location }, ctx);
				await configured.moveLocation({ conversation, location }, ctx);
				return { machine: found.machine as string, folder, name: found.name };
			}, context);
			// A script gets the structured output, the model a direct call's text: both say when it applies.
			const note = `You'll work in ${moved.folder} on ${moved.name} from your next run (after this answer).`;
			return {
				output: [{ type: "text" as const, text: note }],
				structuredOutput: { machine: moved.machine, folder: moved.folder, note },
			};
		},
	});
}

/**
 * The machine `given` names in `workspace` (its id, or a name exactly one machine there has; none: the one `now` is
 * on), with its name; refused (`invalid`) when it names none or several, or none is given and the conversation works
 * nowhere.
 */
async function machineOf(
	workspace: WorkspaceId,
	given: string | undefined,
	now: Location | null | undefined,
	ctx: Parameters<Parameters<typeof chord>[0]>[0],
): Promise<{ readonly machine: MachineId; readonly name: string }> {
	const rows = (await ctx.get(Machines, { workspace })).machines.value;
	const wanted = given ?? now?.machine;
	if (wanted === undefined)
		throw invalid("args", "p4__sessions__agent__move: you work nowhere now: give `machine` (an id or a name)");
	const byId = rows.find((row) => row.machine === wanted);
	if (byId !== undefined) return { machine: byId.machine, name: byId.name };
	const named = rows.filter((row) => row.name === wanted);
	if (named.length === 1) return { machine: named[0]!.machine, name: named[0]!.name };
	throw invalid(
		"args",
		named.length === 0
			? `p4__sessions__agent__move: no machine here is named or has the id "${wanted}"`
			: `p4__sessions__agent__move: ${named.length} machines here are named "${wanted}": give its id`,
	);
}
