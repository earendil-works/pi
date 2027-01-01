// Which files of a machine a caller reaches from a place (`PlaceRules`): all of them with Use; with Read only the place's
// folders and its uploads folder, every path checked after following its links. Other plugins ask the running plugin for
// it, so a change here reaches plugins built long ago.

import {
	type Context,
	type Ctx,
	forbidden,
	invalid,
	pathBelow,
	type Reference,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import {
	MachineConnections,
	type MachineHost,
	MachineRules,
	reachMachine,
} from "@earendil-works/pi-roam/v1/server/environments";
import { uploadsFolderOn } from "./attachments.ts";
import { type PlaceAt, PlaceFoldersOf, type PlaceReach, type PlaceRules } from "./contract.server.ts";
import { messages } from "./messages.ts";
import { must, nearestEntry } from "./places.ts";

/** The functions `PlaceRules` hands out. */
export const PLACE_RULES: PlaceRules = {
	reach,
	realPath: async ({ path, ...at }, ctx) => {
		const { workspace, machine } = at;
		const reached = await reach(at, ctx);
		if (reached.kind === "none") throw forbidden(reached.denial.text, { message: reached.denial.message });
		const keep = await ctx.registry(MachineConnections);
		const host = await reachMachine(await ctx.get(Things, {}), keep.value, workspace, machine, ctx);
		if (host === undefined)
			throw invalid("args", `files: machine ${machine} can't be reached`, {
				message: messages.message("unreachable"),
			});
		return reachablePath(host, reached, workspace, path, ctx);
	},
	inside: ({ folders, path }) => inFolders(folders, path),
	outside: outsideFolders,
};

/** What a caller who sees the machine reaches of its files. */
export type Reaching = Exclude<PlaceReach, { readonly kind: "none" }>;

/** See `PlaceRules.reach`. */
async function reach({ workspace, machine, caller }: PlaceAt, ctx: Ctx): Promise<PlaceReach> {
	const decision = await (await ctx.registry(MachineRules)).value.decide({ workspace, machine, caller }, ctx);
	if (decision.kind !== "read") return decision;
	const place = await ctx.get(PlaceFoldersOf, { workspace, machine });
	try {
		return { kind: "read", folders: await foldersNow(place, ctx) };
	} finally {
		place.release();
	}
}

/**
 * `place`'s folders now: the member's current value, read while followed; none while it has failed (Read reaches less,
 * never more).
 */
export async function foldersNow(
	place: Reference<typeof PlaceFoldersOf>,
	context: Context,
): Promise<readonly string[]> {
	const watch = await place.folders.watch(context);
	try {
		// The member itself, not the watch's value: a watch keeps its last value across a failure.
		return place.folders.value;
	} catch {
		return NONE;
	} finally {
		await watch.stop();
	}
}

/** No folders: one value. */
const NONE: readonly string[] = [];

/**
 * Full path `path` on `at` as `reach` at `workspace` lets its caller name it, links resolved (`canonicalPath`):
 * anywhere for Use; for Read only in one of its folders or the place's uploads folder, else refused with Files'
 * `outsideFolders`. A path that names nothing is the machine's not-found only when the nearest entry on its way that
 * exists is inside and no link (`fileInfo` reads an entry without following it); a link that leads nowhere, or out, is
 * refused the same as one leading to a file outside, so a refusal never tells what exists outside.
 */
export async function reachablePath(
	at: MachineHost,
	reach: Reaching,
	workspace: WorkspaceId,
	path: string,
	context: Context,
): Promise<string> {
	const real = await at.env.canonicalPath(path, context);
	if (reach.kind === "use") return must(real);
	const folders = [...reach.folders, await uploadsFolderOn(at, workspace, context)];
	if (real.ok) {
		if (!inFolders(folders, real.value)) throw outsideFolders(path);
		return real.value;
	}
	if (await missingInside(at, folders, path, context)) must(real);
	throw outsideFolders(path);
}

/**
 * Whether `path`, which doesn't resolve, is missing inside `folders`: the nearest entry on its way that exists
 * (`nearestEntry`) is no link, and resolves inside them. A dangling link, or a way that leads out, is not.
 */
async function missingInside(
	at: MachineHost,
	folders: readonly string[],
	path: string,
	context: Context,
): Promise<boolean> {
	const nearest = await nearestEntry(at, path, context);
	if (nearest.kind === "failed" || nearest.link) return false;
	const real = await at.env.canonicalPath(nearest.path, context);
	return real.ok && inFolders(folders, real.value);
}

/** Whether full path `path` is one of `folders` or below one. */
export function inFolders(folders: readonly string[], path: string): boolean {
	return folders.some((folder) => pathBelow(folder, path) !== undefined);
}

/** The refusal of a path outside the place's folders, for a caller with Read alone. */
export function outsideFolders(path: string) {
	return forbidden(`files: ${path} is outside this place's folders`, { message: messages.message("outsideFolders") });
}
