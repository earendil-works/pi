// Where a path is on a machine, as Files acts on it: the machine reached anew for each use (`reached`: a host is valid
// only until the keeper drops its connection, so none is kept), the path full, resolved through links, never at or
// below a folder the machine hides (Pi's own data folder) in any of its spellings. A path is checked when it is placed;
// what reads it right after opens it without following its last component (`noFollow`). A change of an earlier
// component between the check and the read is a known residual race: whoever can change the machine's files meanwhile
// has a shell on it already.

import { type Context, invalid, type MachineId, type Reference, type WorkspaceId } from "@earendil-works/p4/v1";
import {
	type FileError,
	type MachineHost,
	type MachineKeep,
	type Result,
	reachMachine,
	type Things,
} from "@earendil-works/p4/v1/server";
import { messages } from "./messages.ts";

/**
 * Machine `machine`'s host as the server reaches it in `workspace` now (through the keeper, `keep`); refused when it
 * isn't there or can't be reached. The caller's right to it is the admission's, decided before.
 */
export async function reached(
	things: Reference<typeof Things>,
	keep: MachineKeep,
	workspace: WorkspaceId,
	machine: MachineId,
	context: Context,
): Promise<MachineHost> {
	let at: MachineHost | undefined;
	try {
		at = await reachMachine(things, keep, workspace, machine, context);
	} catch (error) {
		context.abortSignal?.throwIfAborted();
		throw unreachable(machine, error);
	}
	if (at === undefined) throw unreachable(machine, undefined);
	return at;
}

/** Where full path `path` is on `at`, resolved through links; refused when hidden. */
export async function placed(at: MachineHost, path: string, context: Context): Promise<string> {
	const real = must(await at.env.canonicalPath(path, context));
	if (hiddenIn(at, real)) throw hidden(real);
	return real;
}

/**
 * Where a new entry `name` goes in folder `folder` on `at`: the folder placed as `placed` places it, the entry's full
 * path in it (refused when hidden: a name of a hidden folder itself).
 */
export async function placedIn(
	at: MachineHost,
	folder: string,
	name: string,
	context: Context,
): Promise<{ readonly folder: string; readonly path: string }> {
	const real = await placed(at, folder, context);
	const path = joined(real, name);
	if (hiddenIn(at, path)) throw hidden(path);
	return { folder: real, path };
}

/**
 * Whether `path` (resolved) is at or below one of `at`'s hidden folders, in any spelling a resolved path takes: a
 * resolved path keeps macOS's Data-volume spelling of a firmlinked folder, so both sides are compared without it.
 */
export function hiddenIn(at: MachineHost, path: string): boolean {
	const asked = oneSpelling(path);
	return at.hidden.some((hidden) => {
		const folder = oneSpelling(hidden);
		return asked === folder || asked.startsWith(`${folder}/`);
	});
}

/** Whether one of `at`'s hidden folders lies at or below folder `folder` (resolved): a walk of it must prune that one. */
export function holdsHidden(at: MachineHost, folder: string): boolean {
	return at.hidden.some((hidden) => hiddenIn({ ...at, hidden: [folder] }, hidden));
}

/** macOS's Data volume: a firmlinked folder (`/Users`, `/private`) is also below it (`/System/Volumes/Data/Users`). */
const DATA_VOLUME = "/System/Volumes/Data";

/**
 * `path` without macOS's Data-volume prefix. On any machine: elsewhere a folder of that name is only compared as if it
 * were its firmlinked twin, which hides more, never less.
 */
function oneSpelling(path: string): string {
	return path.startsWith(`${DATA_VOLUME}/`) ? path.slice(DATA_VOLUME.length) : path;
}

/** `name` in `folder`. */
export function joined(folder: string, name: string): string {
	return folder === "/" ? `/${name}` : `${folder}/${name}`;
}

/** `result`'s value, or its failure as the caller reads it. */
export function must<T>(result: Result<T, FileError>): T {
	if (result.ok) return result.value;
	throw refusalOf(result.error);
}

/** The refusal of a machine that can't be reached (`error`: why its connect failed). */
function unreachable(machine: MachineId, error: unknown) {
	const why = error instanceof Error ? `: ${error.message}` : "";
	return invalid("args", `files: machine ${machine} can't be reached${why}`, {
		message: messages.message("unreachable"),
	});
}

/** The refusal of a hidden path. */
function hidden(path: string) {
	return invalid("args", `files: ${path} is hidden`, { message: messages.message("hidden") });
}

/** A machine's file failure as the caller reads it. */
function refusalOf(error: FileError) {
	return invalid("args", `files: ${error.message}`, { message: messageOf(error) });
}

/** The message of a machine's file failure: the common ones in words, the rest in the machine's. */
function messageOf(error: FileError) {
	switch (error.code) {
		case "not_found":
			return messages.message("notFound");
		case "not_directory":
			return messages.message("notFolder");
		case "is_directory":
			return messages.message("notFile");
		default:
			return messages.message("failed", error.message);
	}
}
