// The one check of what `p4 plugin new` and the agents' `pi__control__plugins__new` ask for, beyond the schema
// (`NewPluginArgs`, checked first by each caller at its trust boundary): the name, the title, the description and the
// typed folder (writing-plugins.md, step 1). The command and the server run the same rules.

import { isFullPath, lastSeparator, MANIFEST_BOUNDS, type NewPluginArgs } from "@earendil-works/p4/v1";
import { pluginNameProblem } from "../api/v1/shared/plugin.ts";
import { reservedName } from "../plugin-manifest.ts";
import { derivedTitle } from "./templates.ts";

/** What `p4 plugin new` and the agents' tool ask for: the `/v1` schema's type, the one definition. */
export type NewPlugin = NewPluginArgs;

/**
 * Why `request` can't be scaffolded, each with its fix; none: it can. The typed folder is judged as typed, before any
 * `~` is expanded or the path resolved (which would drop a trailing `/.` or `/..`).
 */
export function newPluginProblems(request: NewPlugin): readonly string[] {
	const problems: string[] = [];
	const nameProblem = pluginNameProblem(request.name);
	if (nameProblem !== undefined) problems.push(`name ${JSON.stringify(request.name)}: ${nameProblem}`);
	else if (reservedName(request.name))
		problems.push(
			`name ${request.name}: pi and earendil names are Pi's own plugins': pick a name of your own (acme.polls)`,
		);
	const title = request.title ?? (nameProblem === undefined ? derivedTitle(request.name) : undefined);
	if (title !== undefined) problems.push(...lineProblems("title", title, MANIFEST_BOUNDS.title));
	problems.push(...lineProblems("description", request.description, MANIFEST_BOUNDS.description));
	problems.push(...folderProblems(request.folder));
	return problems;
}

/** The warning a valid name gets when a part holds a dash: how a kind's tools read it (`reading-list` as `reading_list`). */
export function dashedNameWarning(name: string): string | undefined {
	const dashed = name.split(".").find((part) => part.includes("-"));
	if (dashed === undefined) return undefined;
	const tool = `${name.replaceAll(".", "__").replaceAll("-", "_")}__counter__increment`;
	return `${dashed} reads ${dashed.replaceAll("-", "_")} in a kind's tool names: ${tool}`;
}

/** Why `text`, the manifest's `field`, can't be: empty, more than one line, or past `max` characters. */
function lineProblems(field: string, text: string, max: number): string[] {
	if (text.trim() === "") return [`${field}: empty`];
	if (/[\r\n]/.test(text)) return [`${field}: one line, no line breaks`];
	if (text.length > max) return [`${field}: longer than ${max} characters`];
	return [];
}

/** Why typed folder `folder` names no new folder: neither full nor `~/…`, or its last name empty, `.` or `..`. */
function folderProblems(folder: string): string[] {
	if (!isFullPath(folder) && !folder.startsWith("~/"))
		return [`folder ${folder}: a full path (/home/ann/code/polls) or one in your home (~/code/polls)`];
	const leaf = folder.slice(lastSeparator(folder, folder) + 1);
	if (leaf === "" || leaf === "." || leaf === "..")
		return [`folder ${folder}: name the new folder last (~/code/polls), not a root, . or ..`];
	return [];
}
