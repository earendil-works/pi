// What Files' download and upload routes share at their start: the address checked, `Files` held, what the person
// reaches read from it (`access`: the routes check the path as its members do), the machine reached. A transfer is
// checked against the reach it started with, so any change of it (Use taken back to Read, the place's folders moved)
// ends it as a loss of the hold does.
// The address is checked against its schema: a trust boundary (the URL). The hold is watched so a loss of it aborts the
// transfer; the transfer's context carries that abort into every call on the machine.

import {
	type Context,
	type Ctx,
	checkValue,
	isChordError,
	type Reference,
	segmentsPath,
	WorkspaceId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { abortWhenLost, type HttpResponse, type Things } from "@earendil-works/pi-roam/v1/server";
import type { MachineHost, MachineKeep } from "@earendil-works/pi-roam/v1/server/environments";
import { sameFolders } from "./contract.server.ts";
import { FilePath, Files, type FilesReach } from "./contract.ts";
import { reached } from "./places.ts";

/** A transfer under way: the machine and its context (cut by a loss of the hold), its target, and its end. */
export type Transfer = {
	readonly at: MachineHost;
	/** The workspace the address names. */
	readonly workspace: WorkspaceId;
	/** The machine the address names. */
	readonly machine: MachineId;
	/** What the person reaches on it (`Files.access`): the path is checked against it before it is used. */
	readonly access: FilesReach;
	/** The full path the address names. */
	readonly path: string;
	/** Aborted once the person's hold loses `Files`, what they reach changes, or the transfer is released. */
	readonly lost: AbortSignal;
	/** The request's scope, cut by `lost`: every call on the machine runs in it. */
	readonly working: Context;
	/** Gives the hold back (once; later calls do nothing). */
	release(): void;
};

/** A transfer's start: under way, or the answer refusing it. */
export type Started =
	| { readonly kind: "started"; readonly transfer: Transfer }
	| { readonly kind: "refused"; readonly response: HttpResponse };

/**
 * Starts a transfer for the request whose route matched `params` (`:workspace/:machine/*`), in its scope `ctx`: 400
 * for a malformed address, 403 when the machine rule refuses the person (also while the machine is reached), 404 for a
 * machine that can't be reached.
 */
export async function startTransfer(
	params: Readonly<Record<string, string>>,
	things: Reference<typeof Things>,
	keep: MachineKeep,
	ctx: Ctx,
): Promise<Started> {
	const { workspace: asked, machine: named, "*": names } = params;
	// No path after the machine is its root, as `uploadPath` and `downloadPath` spell it (`pathSegments` of `/`: none).
	const path = segmentsPath(names === undefined || names === "" ? [] : names.split("/"));
	if (path === undefined || !valid(WorkspaceId, asked) || !valid(MachineId, named) || !valid(FilePath, path))
		return refused(400);
	// Each checked against its brand's schema just above.
	const workspace = asked as WorkspaceId;
	const machine = named as MachineId;
	let files: Reference<typeof Files>;
	try {
		files = await ctx.get(Files, { workspace, machine });
	} catch (error) {
		if (isChordError(error) && error.code === "forbidden") return refused(403);
		throw error;
	}
	const ended = new AbortController();
	abortWhenLost(files, "read", ended, ctx);
	let released = false;
	let unwatch = () => {};
	const release = () => {
		if (released) return;
		released = true;
		ended.abort();
		unwatch();
		files.release();
	};
	const working = withAbortSignal(ended.signal, ctx);
	try {
		const watch = await files.access.watch(working);
		unwatch = () => void watch.stop();
		const access = watch.value;
		watch.start(async (call) => {
			if (call.kind !== "value" || !sameReach(call.value, access)) ended.abort();
		});
		const at = await reached(things, keep, workspace, machine, working);
		return {
			kind: "started",
			transfer: { at, workspace, machine, access, path, lost: ended.signal, working, release },
		};
	} catch (error) {
		// Read before `release` aborts it too: Use withdrawn while connecting is the person's refusal.
		const lostUse = ended.signal.aborted && ctx.abortSignal?.aborted !== true;
		release();
		if (lostUse) return refused(403);
		// A machine that isn't there or can't be reached, as every file's failure: not found.
		if (isChordError(error) && error.code === "invalid") return refused(404);
		throw error;
	}
}

/** Whether `a` and `b` reach the same: both all of the machine, or the same folders. */
function sameReach(a: FilesReach, b: FilesReach): boolean {
	if (a.kind === "use" || b.kind === "use") return a.kind === b.kind;
	return sameFolders(a.folders, b.folders);
}

/** Whether `value` is there and passes `schema`. */
function valid(schema: typeof FilePath | typeof WorkspaceId | typeof MachineId, value: string | undefined): boolean {
	return value !== undefined && checkValue(schema, value) === undefined;
}

/** Calls `end` once when the request's scope (`context`) ends; at once when it ended already. */
export function onEnd(context: Context, end: () => void): void {
	const signal = context.abortSignal;
	if (signal === undefined || signal.aborted) {
		end();
		return;
	}
	signal.addEventListener("abort", end, { once: true });
}

/** A refusal with `status`. */
function refused(status: number): Started {
	return { kind: "refused", response: { kind: "error", status } };
}
