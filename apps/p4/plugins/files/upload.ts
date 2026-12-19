// The upload route (`PUT /x/pi.files/upload/<workspace>/<machine>/<path…>`): a file landed whole in a folder; for a
// person with Read alone only a new file in the place's uploads folder (a message's attachment, `Files.attach`, which
// names one no other has), never over a file there (someone's attachment), 403 elsewhere. That last check runs right
// before the rename: a file made there between the two is replaced, a residual race only someone with a shell on the
// machine can win.
// The body goes into a temp file in the target's folder, is renamed onto the target, then the folder is flushed. The
// rename is the point of no return: before it, a loss of the hold (checked between chunks; an append under way is not
// cut), a body cut short or any failure removes the temp file and lands nothing; after it the file has landed, and a
// failing flush is reported, never refused. A machine lost mid-upload can't remove its temp file: the failed removal is
// reported. Someone who replaced the temp file meanwhile loses it: a residual race, as whoever can do it has a shell
// there.

import {
	BACKGROUND_CONTEXT,
	type Context,
	type Ctx,
	contribute,
	type FacetHost,
	forbidden,
	isChordError,
	lastName,
	type P4Principal,
	parentPath,
	type Reference,
	reportError,
	uuidv7,
} from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { Http, type HttpRequest, type HttpResponse, Things } from "@earendil-works/p4/v1/server";
import { MachineConnections, type MachineHost, type MachineKeep } from "@earendil-works/p4/v1/server/environments";
import { uploadsFolderOn } from "./attachments.ts";
import { inFolders } from "./contract.server.ts";
import { FILES_UPLOAD_MAX } from "./contract.ts";
import { FileChanges } from "./folder-listing.ts";
import { messages } from "./messages.ts";
import { UPLOAD_PATH } from "./own.ts";
import { joined, must, placedIn } from "./places.ts";
import { filesPlugin } from "./plugin.ts";
import { startTransfer } from "./transfer.ts";

/** Serves the upload route on `host`. */
export function serveUpload(host: FacetHost<P4Principal>): void {
	contribute(host, filesPlugin.id("upload"), (self) => {
		const things = self.get(Things, {});
		const keep = self.registry(MachineConnections);
		self.contribute(Http, {
			routes: {
				[`PUT ${UPLOAD_PATH}/:workspace/:machine/*`]: {
					handler: (request, ctx) => upload(request, things, keep.value, ctx),
				},
			},
		});
	});
}

/** The answer to an upload `request`: landed (200), 400 for a malformed query, 403 when Files refuses or goes. */
async function upload(
	request: HttpRequest,
	things: Reference<typeof Things>,
	keep: MachineKeep,
	ctx: Ctx,
): Promise<HttpResponse> {
	const started = await startTransfer(request.params, things, keep, ctx);
	if (started.kind === "refused") return started.response;
	const { at, workspace, machine, access, path, lost, working, release } = started.transfer;
	// The address names the new file: its folder and its name (the router refuses `.`, `..` and `/` in a name). A full
	// path (`startTransfer` checked it) has a folder; a root has no name to make.
	const folder = parentPath(path)!;
	const name = lastName(path);
	if (name === "") {
		release();
		return { kind: "error", status: 400 };
	}
	try {
		const target = await placedIn(at, folder, name, working);
		if (access.kind === "read" && !inFolders([await uploadsFolderOn(at, workspace, working)], target.folder)) {
			return { kind: "error", status: 403 };
		}
		await land(at, target, request.body(FILES_UPLOAD_MAX), lost, working, access.kind === "read" ? "new" : "replace");
		await told(machine, target, ctx);
		return { kind: "json", value: {} };
	} catch (error) {
		if (lost.aborted && ctx.abortSignal?.aborted !== true) return { kind: "error", status: 403 };
		if (isChordError(error) && error.code === "forbidden") return { kind: "error", status: 403 };
		if (isChordError(error) && error.code === "invalid") return { kind: "error", status: 404 };
		// A body past the limit or cut short is the request's own answer (413, 400).
		throw error;
	} finally {
		release();
	}
}

/**
 * Tells `machine`'s `FileChanges` of a landing at `target`, so its folder's listings and the file's shown views read it
 * again. The file has landed whatever this does: a failure is reported, never the upload's.
 */
async function told(
	machine: MachineId,
	target: { readonly folder: string; readonly path: string },
	ctx: Ctx,
): Promise<void> {
	try {
		const changes = await ctx.get(FileChanges, { machine });
		try {
			await changes.tell({ path: target.path, folder: target.folder }, ctx);
		} finally {
			changes.release();
		}
	} catch (error) {
		reportError(`files: a landing at ${target.path} was not told to its readers`, error, BACKGROUND_CONTEXT);
	}
}

/** Whether a landing replaces a file of its name (`replace`) or is refused by one (`new`). */
export type Onto = "replace" | "new";

/**
 * Lands `body` as `target.path` in its folder on `at`, in `working` (cut by `lost`, the loss of the hold): through a
 * temp file beside it, renamed onto it once all of it came (`onto`: over a file there, or refused by one, checked right
 * before the rename). Rejects before the rename, having removed the temp file (a failed removal reported); resolves
 * once the rename succeeded, the folder's flush done or its failure reported.
 */
export async function land(
	at: MachineHost,
	target: { readonly folder: string; readonly path: string },
	body: AsyncIterable<Uint8Array>,
	lost: AbortSignal,
	working: Context,
	onto: Onto = "replace",
): Promise<void> {
	// A fixed length, whatever the target's name: any name up to the machine's longest fits.
	const temp = joined(target.folder, `.p4-upload-${uuidv7()}`);
	try {
		must(await at.env.writeFile(temp, new Uint8Array(), working));
		for await (const chunk of body) {
			lost.throwIfAborted();
			must(await at.env.appendFile(temp, chunk, working));
		}
		must(await at.env.flushFile(temp, working));
		lost.throwIfAborted();
		if (onto === "new" && (await at.env.fileInfo(target.path, working)).ok) throw taken(target.path);
		must(await at.env.renameFile(temp, target.path, working));
	} catch (error) {
		// Past the request's scope: a cut request still removes what it wrote.
		const removed = await at.env.remove(temp, { force: true }, BACKGROUND_CONTEXT);
		if (!removed.ok)
			reportError(`files: an upload's temp file ${temp} was not removed`, removed.error, BACKGROUND_CONTEXT);
		throw error;
	}
	// Landed: the flush runs past the request's cancellation, and its failure refuses nothing.
	const flushed = await at.env.flushDir(target.folder, BACKGROUND_CONTEXT);
	if (!flushed.ok)
		reportError(`files: ${target.folder} was not flushed after an upload landed`, flushed.error, BACKGROUND_CONTEXT);
}

/** The refusal of a landing over a file there for a person with Read alone (someone's attachment). */
function taken(path: string) {
	return forbidden(`files: ${path} is there already: Read lands only a new file`, {
		message: messages.message("viewOnly"),
	});
}
