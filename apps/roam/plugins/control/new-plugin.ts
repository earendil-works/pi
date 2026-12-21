// A new plugin on the server (writing-plugins.md, step 1): the base's scaffold writes the repository
// (`ServerRuntime.newPlugin`: the name and the plugin roots checked there), then the sources' one add path installs it
// as a folder source. One path for the agents' `new` and for `pi-roam plugin new` through the control plugin's
// `plugin-new` command, the owner's alone over the data directory's socket. The made folder is in every answer, also
// when the install's answer was lost; the make is never tried again.

import {
	type Context,
	checkValue,
	contribute,
	dashedNameWarning,
	type FacetHost,
	invalid,
	type JsonValue,
	NewPluginArgs,
	type PiRoamPrincipal,
	type Reference,
} from "@earendil-works/pi-roam/v1";
import { ServerCommands, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import type { NewPluginAnswer } from "./agent-contract.ts";
import { sourceAnswer } from "./answer.ts";
import { controlPlugin } from "./plugin.ts";
import { SourcesObject } from "./sources-object.ts";

/**
 * Makes the plugin repository `args` asks for and installs it as a folder source of this Pi, answering the made folder
 * and the install, with the lines saying what happened (`restartBy`: what applies a restart the install needs).
 * Refused (the scaffold's `invalid`) before anything is made; once made, nothing throws.
 */
export async function makeAndInstall(
	args: NewPluginArgs,
	runtime: ServerRuntime,
	sources: Reference<typeof SourcesObject>,
	restartBy: string,
	context: Context,
): Promise<NewPluginAnswer> {
	const made = await runtime.newPlugin(args, context);
	const install: NewPluginAnswer["install"] = await sources
		// `dir:` and the made folder's real path, which the scaffold checked a source's text names exactly.
		.add({ source: `dir:${made.folder}`, turnOn: [] }, context)
		.catch((error: unknown) => ({
			kind: "not_known" as const,
			why: error instanceof Error ? error.message : String(error),
		}));
	const said =
		install.kind === "not_known"
			? {
					lines: [
						`the folder was made: ${made.folder}; whether it was installed is not known (${install.why}): ` +
							"the plugin sources say",
					],
					failed: true,
				}
			: sourceAnswer(install, restartBy);
	const dashed = dashedNameWarning(args.name);
	return {
		kind: "made",
		folder: made.folder,
		files: made.files,
		install,
		lines: [...(dashed === undefined ? [] : [`warning: ${dashed}`]), ...said.lines],
		failed: said.failed,
	};
}

/** What `pi-roam plugin new` names as what applies a restart. */
const RESTART_BY = "pi-roam restart";

/**
 * Serves the command `plugin-new` (`pi-roam plugin new` with a Pi running): its arguments checked, the answer whole.
 */
export function serveNewPluginCommand(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, controlPlugin.id("plugin-new"), (self) => {
		const runtime = self.registry(ServerRuntime);
		const sources = self.get(SourcesObject, {});
		self.contribute(ServerCommands, {
			name: "plugin-new",
			run: async (ctx, args) => {
				// A trust boundary: the command line's words, over the socket.
				const wrong = checkValue(NewPluginArgs, args);
				if (wrong !== undefined) throw invalid("args", `control: ${wrong}`);
				// Checked against `NewPluginArgs` just now.
				const answer = await makeAndInstall(args as NewPluginArgs, runtime.value, sources, RESTART_BY, ctx);
				// An answer is JSON by its schema; its optional fields' `undefined` is TypeScript's alone.
				return answer as unknown as JsonValue;
			},
		});
	});
}
