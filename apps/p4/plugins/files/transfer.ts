// What Files' two routes share at their start (the download and the upload): the address's workspace, machine and
// path (`downloadPath`, `uploadPath`) checked against their schemas (a trust boundary: the URL), `Files` held as the
// request's person (the machine rule admits: 403 when it doesn't), the hold watched so a loss of it aborts the transfer
// (`abortWhenLost`), and the machine reached. The transfer's context carries that abort into every call on the
// machine; `release` gives the hold back, once.

import {
	type Context,
	type Ctx,
	checkValue,
	isChordError,
	type Reference,
	segmentsPath,
	WorkspaceId,
	withAbortSignal,
} from "@earendil-works/p4/v1";
import { MachineId } from "@earendil-works/p4/v1/environments";
import { abortWhenLost, type HttpResponse, type Things } from "@earendil-works/p4/v1/server";
import type { MachineHost, MachineKeep } from "@earendil-works/p4/v1/server/environments";
import { FilePath, Files } from "./contract.ts";
import { reached } from "./places.ts";

/** A transfer under way: the machine and its context (cut by a loss of the hold), its target, and its end. */
export type Transfer = {
	readonly at: MachineHost;
	/** The machine the address names. */
	readonly machine: MachineId;
	/** The full path the address names. */
	readonly path: string;
	/** Aborted once the person's hold loses `Files` (Use withdrawn) or the transfer is released. */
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
	const release = () => {
		if (released) return;
		released = true;
		ended.abort();
		files.release();
	};
	const working = withAbortSignal(ended.signal, ctx);
	try {
		const at = await reached(things, keep, workspace, machine, working);
		return { kind: "started", transfer: { at, machine, path, lost: ended.signal, working, release } };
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
