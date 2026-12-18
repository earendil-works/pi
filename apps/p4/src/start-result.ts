// Why a server's start failed (target §28, "The start result"): what `pi-roam start`, `pi-roam status` and the Mac app
// show. A supervised server sends its failure to its supervisor over IPC before it exits; the supervisor keeps it in
// the Pi's state folder (`start.json`, version 1) before it releases its socket, and removes it once a start listens,
// so the command reads it after the supervisor gave up. Value-free: a problem names a file, a place in it and a reason.

import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { type EpochMs, epochNow } from "./api/v1/shared/ids.ts";
import { writePrivate } from "./files.ts";

/** Why a server's start failed, value-free. */
export type StartFailure = {
	/** Whose check refused. */
	readonly code: "config" | "policy" | "sources" | "plugins" | "port" | "other";
	/** `path`: the file (its path as found); `at`: a pointer into it, cut back by the file's display; `text`: value-free. */
	readonly problems: readonly StartProblem[];
};

/** One problem of a failed start. */
export type StartProblem = { readonly path?: string; readonly at?: string; readonly text: string };

/** A failed start as the supervisor keeps it: when, and why. */
export type KeptFailure = { readonly at: EpochMs; readonly failure: StartFailure };

/** The file in a Pi's state folder that keeps its last failed start. */
export const START_FILE = "start.json";

/** The lines a terminal shows for `failure`: one per problem, its file and place first. */
export function startFailureLines(failure: StartFailure): string[] {
	return failure.problems.map(({ path, at, text }) => {
		const where = [path, at].filter((part) => part !== undefined).join(" ");
		return where === "" ? text : `${where}: ${text}`;
	});
}

/** Keeps `failure` as the last failed start of the Pi with the state folder `stateDir`. */
export async function keepStartFailure(stateDir: string, failure: StartFailure): Promise<void> {
	await writePrivate(join(stateDir, START_FILE), JSON.stringify({ v: 1, at: epochNow(), failure }, null, "\t"));
}

/** Forgets the last failed start (a start listened). */
export async function forgetStartFailure(stateDir: string): Promise<void> {
	await rm(join(stateDir, START_FILE), { force: true });
}

/** The last failed start the supervisor kept in `stateDir`; `undefined` when none (or a file of another version). */
export async function lastStartFailure(stateDir: string): Promise<KeptFailure | undefined> {
	const text = await readFile(join(stateDir, START_FILE), "utf8").catch((error: NodeJS.ErrnoException) => {
		if (error.code === "ENOENT") return undefined;
		throw error;
	});
	if (text === undefined) return undefined;
	// A trust boundary: a file in the state folder (the supervisor writes it; its owner may edit it). Anything that
	// isn't version 1's shape is no kept failure, never an error of the command reading it.
	const kept = parsed(text);
	if (typeof kept !== "object" || kept === null) return undefined;
	const { v, at, failure } = kept as { readonly v?: unknown; readonly at?: unknown; readonly failure?: unknown };
	if (v !== 1 || typeof at !== "number" || !Number.isFinite(new Date(at).getTime())) return undefined;
	const shaped = asStartFailure(failure);
	return shaped === undefined ? undefined : { at: at as EpochMs, failure: shaped };
}

/** `text` parsed as JSON; `undefined` when it isn't. */
function parsed(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch {
		return undefined;
	}
}

const CODES: ReadonlySet<string> = new Set(["config", "policy", "sources", "plugins", "port", "other"]);

/** `value` as a start failure when it has the shape; `undefined` otherwise (a trust boundary: IPC and files). */
export function asStartFailure(value: unknown): StartFailure | undefined {
	if (typeof value !== "object" || value === null) return undefined;
	const { code, problems } = value as { readonly code?: unknown; readonly problems?: unknown };
	if (typeof code !== "string" || !CODES.has(code) || !Array.isArray(problems)) return undefined;
	const shaped = problems.every((problem: unknown) => {
		if (typeof problem !== "object" || problem === null) return false;
		const { path, at, text } = problem as { readonly path?: unknown; readonly at?: unknown; readonly text?: unknown };
		const optional = (part: unknown) => part === undefined || typeof part === "string";
		return typeof text === "string" && optional(path) && optional(at);
	});
	return shaped ? (value as StartFailure) : undefined;
}
