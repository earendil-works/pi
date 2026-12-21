// What a source's registry or remote says, read only (target §21, "Plugin sources"): `npm view` of a package within a
// want (every matching version with its Pi Roam peer range), and `git ls-remote` of exact full ref names (only the
// lines whose ref is one asked: its patterns match tails). One reader for the staging's resolution and the update
// checks.

import type { Context } from "@earendil-works/chord/context";
import { CommandFailed, METADATA_MS, runCommand } from "./commands.ts";
import type { NpmWant } from "./source.ts";
import { type NpmOffers, npmOffers, npmViewWant } from "./versions.ts";

/** The most bytes `npm view` or `git ls-remote` may answer: every matching version with its peers, or a remote's refs. */
const ANSWER_MAX = 16 * 1024 * 1024;

/**
 * What `npm view <name>@<want>` offers (run as `npm`: `[node, npm-cli.js]`, in `cwd`): each version with its declared
 * peers, checked at the boundary. Throws `CommandFailed` when npm fails or answers no JSON.
 */
export async function npmView(
	npm: readonly string[],
	name: string,
	want: NpmWant,
	cwd: string,
	context: Context,
): Promise<NpmOffers> {
	const [command = "npm", ...prefix] = npm;
	const asked = `${name}@${npmViewWant(want)}`;
	const args = [...prefix, "view", "--json", "--", asked, "name", "version", "peerDependencies"];
	const printed = await runCommand(command, args, `npm view ${asked}`, bounds(cwd), context);
	let output: unknown;
	try {
		output = printed.trim() === "" ? [] : JSON.parse(printed);
	} catch {
		throw new CommandFailed(`npm view ${asked} answered no JSON`, printed.slice(-1024));
	}
	return npmOffers(output, name);
}

/**
 * The commits `url` has at the full ref names `names` (`HEAD`, `refs/heads/<x>`, `refs/tags/<x>` and their peeled
 * `^{}`), by name; a name the remote doesn't have is missing. Throws `CommandFailed` when git fails.
 */
export async function lsRemote(
	url: string,
	names: readonly string[],
	cwd: string,
	context: Context,
): Promise<ReadonlyMap<string, string>> {
	const printed = await runCommand(
		"git",
		["ls-remote", "--", url, ...names],
		`git ls-remote ${url}`,
		bounds(cwd),
		context,
	);
	const refs = new Map<string, string>();
	for (const line of printed.split("\n")) {
		const [commit, name] = line.split("\t");
		if (commit !== undefined && name !== undefined && names.includes(name)) refs.set(name, commit.trim());
	}
	return refs;
}

/** A metadata call's bounds in `cwd`. */
function bounds(cwd: string) {
	return { cwd, timeoutMs: METADATA_MS, maxBytes: ANSWER_MAX };
}
