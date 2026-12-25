// The MCP files kind's tools for a session's agents (target §6): make one at a place, read its switches (`config`), change some (`configure`).
// Changing them is the agents' only at Admin (the kind's rule: it changes what programs start where they work). One
// place holds one (`override`): a make there is Override here, starting from the one in effect, the switches given
// replacing its. `configure` changes only the switches it is given, in the store's commit, and answers nothing (the kind's
// `set` answers no committed state, and a value pieced together in the tool could show switches that never were). Signing in to a file's server by
// URL stays people's (its Settings). Nothing is held for these tools: each opens its thing for its call.

import { agentTool, bool, obj, opt, Workspace, WorkspaceId, withTicks } from "@earendil-works/pi-roam/v1";
import { MANAGE, type ManageOff } from "@earendil-works/pi-roam/v1/harness";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	getThingWith,
	inEffectAt,
	type KindToolsDeclaration,
	MAKER_NOTE,
	makeAsAgents,
	managedTools,
	type SessionObjects,
	WORKSPACE_FROM,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { McpFilesId, McpFilesKind, McpFilesSwitches, SomeFilesSwitches } from "./files-kind.ts";

/** Where an MCP files thing's id comes from, as the tools' descriptions say it. */
const FILES_FROM = `\`files\` from ${agentTool(Workspace.name, "things")} or a make's answer`;

/** What the switches mean, as the tools' descriptions say it. */
const SWITCHES_NOTE =
	"Switches: `machineFile` (the machine's own ~/.config/pi/mcp.json), `projectFile` (the working folder's " +
	".pi/mcp.json: its programs start as soon as a session works there).";

/** What `manage` means, as the tools' descriptions say it. */
const MANAGE_NOTE = "`manage`: whether agents in its place can change it.";

/** The MCP files kind's tools for the agents, as `thingTools` takes them. */
export const FILES_TOOLS: KindToolsDeclaration = {
	description: "mcp.json: whether the servers of the machine's and the project's mcp.json files run at and below.",
	tools: ({ here }) => managedTools(here, McpFilesKind, [make(here), config(), configure()]),
};

/** `make`: an MCP files thing at a place, from the one in effect there. */
function make(here: SessionObjects["here"]) {
	return defineTool({
		name: "make",
		description:
			`Makes mcp.json switches in your session, or in a place (${WORKSPACE_FROM}; needs Admin there; one place ` +
			"holds one: if one lives there, configure its switches instead), starting from those in effect there; `switches` " +
			`given replace those. ${SWITCHES_NOTE} ${MANAGE_NOTE} Answers \`{ files }\`. ${MAKER_NOTE}`,
		parameters: obj({ workspace: opt(WorkspaceId), switches: opt(SomeFilesSwitches), manage: opt(bool()) }),
		structuredOutputSchema: obj({ files: McpFilesId }),
		execute: async ({ workspace, switches, manage }, _api, context) =>
			answered({
				files: await chord(async (ctx) => {
					const read = withTicks(await inEffectAt(here, workspace, McpFilesKind, ctx), "read");
					// None in effect: the switches left out start as the kind's input says (`FIRST_SWITCHES`).
					const from =
						read === undefined
							? {}
							: { machineFile: read.machineFile.value, projectFile: read.projectFile.value };
					const manages = manage ?? read?.disabled.value.includes(MANAGE) !== true;
					const disabled: ManageOff = manages ? [] : [MANAGE];
					const input = { ...from, ...switches, disabled };
					return makeAsAgents(here, workspace, McpFilesKind, { name: "mcp.json", input }, ctx);
				}, context),
			}),
	});
}

/** `config`: an MCP files thing's switches. */
function config() {
	return defineTool({
		name: "config",
		description: `Reads the mcp.json switches (${FILES_FROM}). ${SWITCHES_NOTE} ${MANAGE_NOTE}`,
		parameters: obj({ files: McpFilesId }),
		structuredOutputSchema: obj({ switches: McpFilesSwitches, manage: bool() }),
		replay: "safe",
		execute: async ({ files }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const read = await getThingWith(McpFilesKind, files, "read", ctx);
					const switches = { machineFile: read.machineFile.value, projectFile: read.projectFile.value };
					return { switches, manage: !read.disabled.value.includes(MANAGE) };
				}, context),
			),
	});
}

/** `configure`: some of an MCP files thing's switches. */
function configure() {
	return defineTool({
		name: "configure",
		description:
			`Sets the mcp.json switches given in \`switches\` on ones you may edit (${FILES_FROM}; Admin), in the store's ` +
			`commit, and \`manage\` when given; the others stay as they are. ${SWITCHES_NOTE} ${MANAGE_NOTE} Answers \`{}\`: \`config\` ` +
			"gives them all.",
		parameters: obj({ files: McpFilesId, switches: opt(SomeFilesSwitches), manage: opt(bool()) }),
		structuredOutputSchema: obj({}),
		execute: async ({ files, switches, manage }, _api, context) => {
			await chord(async (ctx) => {
				const edit = await getThingWith(McpFilesKind, files, "edit", ctx);
				if (switches !== undefined) await edit.set(switches, ctx);
				if (manage !== undefined) await edit.switchTool({ tool: MANAGE, on: manage }, ctx);
			}, context);
			return answered({});
		},
	});
}
