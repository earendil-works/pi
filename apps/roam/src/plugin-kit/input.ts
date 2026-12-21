// The one check of what `pi-roam plugin new` and the agents' `pi__control__plugins__new` ask for, beyond the schema
// (`NewPluginArgs`, checked first by each caller at its trust boundary): the name, the title, the description and the
// typed folder (writing-plugins.md, step 1). The command and the server run the same rules.

import { isFullPath, lastSeparator, MANIFEST_BOUNDS, type NewPluginArgs } from "@earendil-works/pi-roam/v1";
import { pluginNameProblem } from "../api/v1/shared/plugin.ts";
import { reservedName } from "../plugin-manifest.ts";
import { derivedTitle } from "./templates.ts";

/**
 * Why `request` can't be scaffolded, each with its fix; none: it can. The typed folder is judged as typed, before any
 * `~` is expanded or the path resolved (which would drop a trailing `/.` or `/..`).
 */
export function newPluginProblems(request: NewPluginArgs): readonly string[] {
	const problems: string[] = [];
	const nameProblem = pluginNameProblem(request.name);
	if (nameProblem !== undefined) problems.push(`name ${JSON.stringify(request.name)}: ${nameProblem}`);
	else if (reservedName(request.name))
		problems.push(
			`name ${request.name}: pi and earendil names are reserved for Pi Roam's shipped plugins: pick a name of your own (acme.polls)`,
		);
	const title = request.title ?? (nameProblem === undefined ? derivedTitle(request.name) : undefined);
	if (title !== undefined) problems.push(...lineProblems("title", title, MANIFEST_BOUNDS.title));
	problems.push(...lineProblems("description", request.description, MANIFEST_BOUNDS.description));
	if (HEADING.test(request.description))
		problems.push("description: a paragraph, not a Markdown heading (it is the README's summary below the title)");
	problems.push(...folderProblems(request.folder));
	return problems;
}

/** A Markdown ATX heading line: up to three spaces, one to six `#`, then a space or the line's end. */
export const HEADING = /^ {0,3}#{1,6}(?:\s|$)/;

/**
 * Why `text`, the manifest's `field`, can't be: empty, space at its start or end, more than one line, or past `max`
 * characters, counted as the schema and the manifest's reader count them (code points).
 */
function lineProblems(field: string, text: string, max: number): string[] {
	if (text.trim() === "") return [`${field}: empty`];
	if (text.trim() !== text) return [`${field}: no space at its start or end`];
	if (/[\r\n]/.test(text)) return [`${field}: one line, no line breaks`];
	if ([...text].length > max) return [`${field}: longer than ${max} characters`];
	return [];
}

/** Why typed folder `folder` names no new folder: neither full nor `~/…`, or its last name empty, `.` or `..`. */
function folderProblems(folder: string): string[] {
	if (!isFullPath(folder) && !folder.startsWith("~/"))
		return [`folder ${folder}: a full path (/home/ann/code/polls) or one in your home (~/code/polls)`];
	const leaf = leafProblem(folder);
	return leaf === undefined ? [] : [leaf];
}

/**
 * Why `folder`, as typed (relative too: the command's), names no new folder last: its last name empty, `.`, `..`, or
 * with space at its start or end (a plugin source's text is read trimmed: it would name another folder). Judged before
 * any resolve, which would drop a trailing `/.` or `/..`.
 */
export function leafProblem(folder: string): string | undefined {
	const leaf = folder.slice(lastSeparator(folder, folder) + 1);
	if (leaf === "" || leaf === "." || leaf === "..")
		return `folder ${folder}: name the new folder last (~/code/polls), not a root, . or ..`;
	if (leaf.trim() !== leaf) return `folder ${JSON.stringify(folder)}: no space at the start or end of its last name`;
	return undefined;
}
