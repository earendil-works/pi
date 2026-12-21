// Where a path is on a machine, as Files acts on it: the machine reached anew for each use, the path full and resolved.
// No host is kept: one is valid only until the keeper drops its connection. The person's Use on the machine is the only
// rule: any path its connection reaches is Files' to use (Pi's own data folder too).
//
// A path is resolved when placed and read right after without following its last component (`noFollow`), so it reads
// what was resolved, not what a link names meanwhile. A change of an earlier component between the two is a known
// residual race: whoever can change the machine's files has a shell on it already.

import {
	appendedPath,
	type Context,
	type FolderPath,
	invalid,
	isChordError,
	lastName,
	type MessageData,
	parentPath,
	type Reference,
	resolvedPath,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { type FileError, placedFolder, type Result, type Things } from "@earendil-works/pi-roam/v1/server";
import { type MachineHost, type MachineKeep, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import type { ReadFailure } from "./contract.ts";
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

/**
 * Folder `path` on `at` as the machine spells it (`placedFolder`: resolved through links, the on-disk spelling): what
 * an answer names as a folder (`home`, `complete`'s), so the page's chips and keys hold the machine's spelling.
 */
export async function placedFolderOn(at: MachineHost, path: string, context: Context): Promise<FolderPath> {
	return must(await placedFolder(at.env, path, context));
}

/** Where full path `path` is on `at`, resolved through links. */
export async function realPathOn(at: MachineHost, path: string, context: Context): Promise<string> {
	return must(await at.env.canonicalPath(path, context));
}

/** The entry nearest a full path that is there, as `nearestEntry` finds it, or the failure that stopped its walk. */
export type NearestEntry =
	| {
			readonly kind: "found";
			readonly path: string;
			readonly link: boolean;
			readonly missing: string[];
	  }
	| { readonly kind: "failed"; readonly error: FileError };

/**
 * The entry on `at` nearest full path `path` (resolved: `..` taken away) that is there: `path` itself, else a folder
 * above it, read without following it (`fileInfo`: whether it is a link), with the names below it on the way to `path`
 * that aren't, in order (none: `path` is there). Only the machine's not-found lets the walk go up, never past a root:
 * any other failure is no proof of absence (`failed`).
 */
export async function nearestEntry(at: MachineHost, path: string, context: Context): Promise<NearestEntry> {
	const missing: string[] = [];
	for (let step = resolvedPath(path, "") ?? path; ; ) {
		const entry = await at.env.fileInfo(step, context);
		if (entry.ok)
			return { kind: "found", path: step, link: entry.value.kind === "symlink", missing: missing.reverse() };
		const above = parentPath(step);
		if (entry.error.code !== "not_found" || above === undefined || above === step)
			return { kind: "failed", error: entry.error };
		missing.push(lastName(step));
		step = above;
	}
}

/**
 * Where a new entry `name` goes in folder `folder` on `at`: the folder's realpath (`realPathOn`), the entry's full
 * path in it.
 */
export async function placedIn(
	at: MachineHost,
	folder: string,
	name: string,
	context: Context,
): Promise<{ readonly folder: string; readonly path: string }> {
	const real = await realPathOn(at, folder, context);
	return { folder: real, path: joined(real, name) };
}

/**
 * Relative `relative` (a name, or names split by `/`) below placed folder `folder`, by the rules of its machine's
 * system only (`appendedPath`: a name never reads as a full path).
 */
export function joined(folder: string, relative: string): string {
	// A placed folder is a full path in its machine's spelling, so it has rules to join by.
	return appendedPath(folder, relative)!;
}

/** `result`'s value, or its failure as the caller reads it. */
export function must<T>(result: Result<T, FileError>): T {
	if (result.ok) return result.value;
	throw refusalOf(result.error);
}

/** `error`, a followed read's failure, as its value: its message where Files' refusals carry one, and its text. */
export function failureOf(error: unknown): ReadFailure {
	// Files' refusals (here and the machine rule's) carry `{ message }` as their details.
	const message = isChordError(error)
		? (error.details as { readonly message?: MessageData } | undefined)?.message
		: undefined;
	const details = error instanceof Error ? error.message : String(error);
	return message === undefined ? { kind: "failed", details } : { kind: "failed", message, details };
}

/** The refusal of a machine that can't be reached (`error`: why its connect failed). */
function unreachable(machine: MachineId, error: unknown) {
	const why = error instanceof Error ? `: ${error.message}` : "";
	return invalid("args", `files: machine ${machine} can't be reached${why}`, {
		message: messages.message("unreachable"),
	});
}

/** A machine's file failure as the caller reads it. */
export function refusalOf(error: FileError) {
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
