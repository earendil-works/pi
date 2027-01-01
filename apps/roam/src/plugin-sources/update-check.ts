// A plugin source's update check (target §21, "Plugin sources"; base.md "Plugin sources"): what its registry or remote
// offers beyond its running artifact, judged against this Pi Roam. Reads only: nothing is fetched or installed.

import type { Context } from "@earendil-works/chord/context";
import type { Artifact, UpdateCheck } from "@earendil-works/pi-roam/v1";
import { gitInstalled, noGit } from "./git-tool.ts";
import { lsRemote, npmView } from "./registry.ts";
import type { SourceSpec } from "./source.ts";
import { npmUpdate } from "./versions.ts";

/**
 * What `spec`'s registry or remote offers beyond `running`, judged against this Pi Roam (`pi.version`): npm's newest
 * version within the want whose peer fits, git's commit at the recorded ref. Throws `CommandFailed` when npm or git
 * fails.
 */
export async function sourceUpdate(
	spec: SourceSpec,
	running: Artifact,
	pi: { readonly npm: readonly string[] | undefined; readonly copies: string; readonly version: string },
	context: Context,
): Promise<UpdateCheck> {
	if (spec.kind === "npm" && running.kind === "npm") {
		if (pi.npm === undefined) return { kind: "failed", why: "npm isn't available to this Pi" };
		const offers = await npmView(pi.npm, spec.name, spec.want, pi.copies, context);
		if (offers.kind === "failed") return offers;
		return npmUpdate(offers.offers, running, spec.want, pi.version);
	}
	if (spec.kind === "git" && running.kind === "git") return await gitUpdate(running, pi.copies, context);
	return { kind: "current" };
}

/**
 * A git source's update: the remote's commit at the recorded ref (exact line), other than the running one; its peer is
 * known only once fetched, at Update. A commit pins.
 */
async function gitUpdate(
	running: Extract<Artifact, { kind: "git" }>,
	cwd: string,
	context: Context,
): Promise<UpdateCheck> {
	const ref =
		running.ref.kind === "branch"
			? `refs/heads/${running.ref.name}`
			: running.ref.kind === "head"
				? "HEAD"
				: undefined;
	if (ref === undefined) return { kind: "current" };
	if (!(await gitInstalled(context))) return { kind: "failed", why: noGit(process.platform) };
	const commit = (await lsRemote(running.url, [ref], cwd, context)).get(ref);
	if (commit === undefined) return { kind: "failed", why: `${running.url} has no ${ref}` };
	if (commit === running.commit) return { kind: "current" };
	return { kind: "available", to: { ...running, commit }, blocked: null };
}
