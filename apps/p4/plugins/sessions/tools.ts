// The sessions plugin's tools for a session's agents (target §6, §9, §20). Session defaults (`pi__sessions__defaults`)
// are an acting override kind: `make` makes an Override here at a place (Admin there for agents), never in a session
// (they shape only sessions made below their place: `appliesOnlyBelow`), starting from the defaults in effect there
// with the given fields replacing them; `read` and `edit` act on one by id, opened for the call (`getThingWith`), Edit
// an agent's only at Admin; `edit` changes only the fields given, in the store's commit (`setFields`), so a script's
// edits at once all hold. Nothing is held for them. The session kind's own tools (`pi__sessions__session`: make, read,
// edit; where the agents work is `edit`'s `location`) are `session-tools.ts`'s.

import {
	agentTool,
	contribute,
	type FacetHost,
	obj,
	opt,
	type P4Principal,
	str,
	Workspace,
	WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import { chord } from "@earendil-works/p4/v1/worker";
import {
	answered,
	defineTool,
	getThingWith,
	inEffectAt,
	MAKER_NOTE,
	makeAsAgents,
	type SessionObjects,
	SessionSettings,
	thingTools,
	WORKSPACE_FROM,
	workspaceTools,
} from "@earendil-works/p4/v1/worker/harness";
import {
	DefaultsFields,
	FIRST_DEFAULTS,
	SessionDefaults,
	SessionDefaultsId,
	SessionDefaultsKind,
	SessionWorkspace,
} from "./contract.ts";
import { sessionsPlugin } from "./plugin.ts";
import { sessionToolsOf } from "./session-tools.ts";

/** Where a Defaults' id comes from, as the tools' descriptions say it. */
const DEFAULTS_FROM = `\`defaults\` from ${agentTool(Workspace.name, "things")} or a make's answer`;

/**
 * Gives the session's agents the sessions plugin's tools, from an object of their own on `host` (the session's tools
 * read the worker's settings: a registry is read from an object).
 */
export function sessionTools(host: FacetHost<P4Principal>): void {
	contribute(host, sessionsPlugin.id("tools"), (self) => {
		thingTools(self, SessionDefaultsKind, {
			description: "Session defaults: what a new session made at or below their place starts with.",
			tools: ({ here }) => [makeDefaults(here), readDefaults(), editDefaults()],
		});
		workspaceTools(self, SessionWorkspace, sessionToolsOf(self.registry(SessionSettings)));
	});
}

/**
 * `make`: an Override here of the session defaults at a place, from the ones in effect there. `workspace` is required:
 * other make tools default to the session, where none is made (nothing is made below a session).
 */
function makeDefaults(here: SessionObjects["here"]) {
	return defineTool({
		name: "make",
		description:
			`Makes session defaults in a place (${WORKSPACE_FROM}): they shape the sessions made below it, so never in a ` +
			"session; one place holds one: if one lives there, edit it. Starts from those in effect there; the fields " +
			`you give replace theirs. Answers \`{ defaults }\`. ${MAKER_NOTE}`,
		parameters: obj({ workspace: WorkspaceId, name: opt(str({ min: 1, max: 200 })), ...DefaultsFields }),
		structuredOutputSchema: obj({ defaults: SessionDefaultsId }),
		execute: async ({ workspace, name = "Defaults", location, ...given }, _api, context) => {
			const defaults = await chord(async (ctx) => {
				const nearest = await inEffectAt(here, workspace, SessionDefaultsKind, ctx);
				const from = withTicks(nearest, "read")?.defaults.value ?? FIRST_DEFAULTS;
				const made = await makeAsAgents(
					here,
					workspace,
					SessionDefaultsKind,
					{ name, input: { defaults: { ...from, ...given } } },
					ctx,
				);
				// A make's defaults come placed: a location the agents typed is set after, where the server places it.
				if (location !== undefined)
					await (await getThingWith(SessionDefaultsKind, made, "edit", ctx)).setFields({ location }, ctx);
				return made;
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
