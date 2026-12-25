// The sessions plugin's tools for a session's agents (target §6, §9, §20): session defaults', and those over sessions
// (`session-tools.ts`), given through the session tools thing in effect. Session defaults are never made in a session: they shape only sessions made below their
// place. Agents make one only with Admin there, and edit an agent's only at Admin. A location is placed first, so the
// make is one write and nothing is made when it can't be placed. `configure` changes only the fields given, in the store's
// commit, so a script's edits at once all hold. Nothing is held for them. Beside them, the extension that archives the
// session once a run its agents marked answered (`archive-own.ts`).

import {
	agentTool,
	type Context,
	contribute,
	type FacetHost,
	invalid,
	obj,
	opt,
	type PiRoamPrincipal,
	str,
	Workspace,
	WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { Location, LocationInput } from "@earendil-works/pi-roam/v1/harness";
import { chord, placedFolder, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	getThingWith,
	HarnessPlugins,
	inEffectAt,
	MAKER_NOTE,
	makeAsAgents,
	type OpenHarness,
	SessionHarness,
	type SessionObjects,
	SessionSettings,
	switchedTools,
	switchesTools,
	thingTools,
	WORKSPACE_FROM,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { archiveOwnExtension } from "./archive-own.ts";
import {
	DefaultsFields,
	FIRST_DEFAULTS,
	SESSION_SWITCHES,
	SessionDefaults,
	SessionDefaultsId,
	SessionDefaultsKind,
	SessionToolsKind,
} from "./contract.ts";
import { withPlacedChoice } from "./placed-fields.ts";
import { sessionsPlugin } from "./plugin.ts";
import { SESSIONS, sessionToolsOf } from "./session-tools.ts";

/** What a defaults' `location` holds, as the tools' descriptions say it. */
const LOCATION_NOTE =
	'`location` is where new sessions work: `{ kind: "folder", location: { machine, folder } }`, or ' +
	'`{ kind: "scratch", machine }` (a new empty folder made for each session on that machine); `null` is a scratch ' +
	"folder on This device.";

/** Where a Defaults' id comes from, as the tools' descriptions say it. */
const DEFAULTS_FROM = `\`defaults\` from ${agentTool(Workspace.name, "things")} or a make's answer`;

/**
 * Gives the session's agents the sessions plugin's tools, from an object of their own on `host` (the session's tools
 * read the worker's settings: a registry is read from an object), and the extension archiving their own session.
 */
export function sessionTools(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, sessionsPlugin.id("tools"), (self) => {
		const harness = self.registry(SessionHarness);
		thingTools(self, SessionDefaultsKind, {
			description: "Session defaults: what a new session made at or below their place starts with.",
			tools: ({ here }) => [makeDefaults(here, harness), readDefaults(), editDefaults()],
		});
		switchedTools(self, SessionToolsKind, sessionToolsOf(self.registry(SessionSettings)), SESSIONS);
		switchesTools(self, SessionToolsKind, {
			namespace: SESSIONS,
			makes: "a session",
			names: SESSION_SWITCHES,
			seed: "Session tools",
		});
		// Always there, not the set's: a run marked before the tools went still archives, and stored work goes on.
		self.contribute(HarnessPlugins, [archiveOwnExtension(self.registry(WorkerRuntime).value.session)]);
	});
}

/**
 * `make`: an Override here of the session defaults at a place, from the ones in effect there. `workspace` is required:
 * other make tools default to the session, where none is made (nothing is made below a session). A location given is
 * placed first by `harness`'s environment on its machine, so the make is one write and a refused one makes nothing.
 */
function makeDefaults(here: SessionObjects["here"], harness: { readonly value: OpenHarness | undefined }) {
	return defineTool({
		name: "make",
		description:
			`Makes session defaults in a place (${WORKSPACE_FROM}): they shape the sessions made below it, so never in a ` +
			"session; one place holds one: if one lives there, configure it. Starts from those in effect there; the fields " +
			`you give replace theirs. ${LOCATION_NOTE} Answers \`{ defaults }\`. ${MAKER_NOTE}`,
		parameters: obj({ workspace: WorkspaceId, name: opt(str({ min: 1, max: 200 })), ...DefaultsFields }),
		structuredOutputSchema: obj({ defaults: SessionDefaultsId }),
		execute: async ({ workspace, name = "Defaults", ...given }, _api, context) => {
			const placed = await withPlacedChoice(given, (location) => placedByAgents(harness.value, location, context));
			const defaults = await chord(async (ctx) => {
				const nearest = await inEffectAt(here, workspace, SessionDefaultsKind, ctx);
				const from = withTicks(nearest, "read")?.defaults.value ?? FIRST_DEFAULTS;
				return makeAsAgents(
					here,
					workspace,
					SessionDefaultsKind,
					{ name, input: { defaults: { ...from, ...placed } } },
					ctx,
				);
			}, context);
			return answered({ defaults });
		},
	});
}

/**
 * `location` placed by the environment the agents get on its machine (`OpenHarness.env`: a machine they hold with
 * Work, as the server's machine rule asks of them); refused, saying why, where they get none or the machine can't
 * place the folder.
 */
async function placedByAgents(
	harness: OpenHarness | undefined,
	location: LocationInput,
	context: Context,
): Promise<Location> {
	const env = await harness?.env(location, context);
	if (env === undefined)
		throw invalid("args", `sessions: your session's agents can't work on machine ${location.machine} now`);
	const folder = await placedFolder(env, location.folder, context);
	if (!folder.ok) throw invalid("args", `sessions: ${location.folder} can't be placed: ${folder.error.message}`);
	return { machine: location.machine, folder: folder.value };
}

/** `config`: session defaults' values. */
function readDefaults() {
	return defineTool({
		name: "config",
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

/** `configure`: session defaults' values changed, those left out kept: in the store's commit, so edits at once both hold. */
function editDefaults() {
	return defineTool({
		name: "configure",
		description:
			`Changes session defaults you may edit (${DEFAULTS_FROM}): the fields you give replace theirs, the others ` +
			`stay. ${LOCATION_NOTE} Answers the values as set.`,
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
