// The upload route (`PUT /x/pi.files/upload/<workspace>/<machine>/<path…>`): a file landed whole in a folder; for a
// person with Read alone only at the address `Files.attach` answered them (its slot, `AttachSlots`: a new name in the
// place's uploads folder, used up by its landing), 403 anywhere else, whatever signs the request in (a bearer, a
// cookie, a URL token): Read never lands over a file, and two attachments land as two files.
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
	isChordError,
	lastName,
	type PiRoamPrincipal,
	parentPath,
	type Reference,
	reportError,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { Http, type HttpRequest, type HttpResponse, Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, type MachineHost, type MachineKeep } from "@earendil-works/pi-roam/v1/server/environments";
import { AttachSlots } from "./attach-slots.ts";
import { FILES_UPLOAD_MAX } from "./contract.ts";
import { FileChanges } from "./folder-listing.ts";
import { SLOT_PARAM, UPLOAD_PATH } from "./own.ts";
import { joined, must, placedIn } from "./places.ts";
import { filesPlugin } from "./plugin.ts";
import { startTransfer } from "./transfer.ts";

/** Serves the upload route on `host`. */
export function serveUpload(host: FacetHost<PiRoamPrincipal>): void {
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
	const { at, machine, access, path, lost, working, release } = started.transfer;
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
		const secret = request.query.get(SLOT_PARAM) ?? "";
		if (access.kind === "read" && !(await slotTaken(machine, target.path, secret, ctx))) {
			return { kind: "error", status: 403 };
		}
		await land(at, target, request.body(FILES_UPLOAD_MAX), lost, working);
		await told(machine, target, ctx);
		return { kind: "json", value: {} };
	} catch (error) {
		if (lost.aborted && ctx.abortSignal?.aborted !== true) return { kind: "error", status: 403 };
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

/**
 * Whether the person `ctx` acts as may land at `path` on `machine` with Read alone: `Files.attach` answered them that
 * address, whose `secret` the request carries (its slot, used up now).
 */
async function slotTaken(machine: MachineId, path: string, secret: string, ctx: Ctx): Promise<boolean> {
	// Pi Roam's server signs requests in as its principals only.
	const person = ctx.principal as PiRoamPrincipal | undefined;
	// `Files` let only a person in (the transfer holds it as the request's principal).
	if (person?.kind !== "person") return false;
	const slots = await ctx.get(AttachSlots, {});
	try {
		return await slots.take({ machine, path, person: person.person, secret }, ctx);
	} finally {
		slots.release();
	}
}

/**
 * Lands `body` as `target.path` in its folder on `at`, in `working` (cut by `lost`, the loss of the hold): through a
 * temp file beside it, renamed onto it once all of it came. Rejects before the rename, having removed the temp file (a
 * failed removal reported); resolves once the rename succeeded, the folder's flush done or its failure reported.
 */
export async function land(
	at: MachineHost,
	target: { readonly folder: string; readonly path: string },
	body: AsyncIterable<Uint8Array>,
	lost: AbortSignal,
	working: Context,
): Promise<void> {
	// A fixed length, whatever the target's name: any name up to the machine's longest fits.
	const temp = joined(target.folder, `.pi-roam-upload-${uuidv7()}`);
	try {
		must(await at.env.writeFile(temp, new Uint8Array(), working));
		for await (const chunk of body) {
			lost.throwIfAborted();
			must(await at.env.appendFile(temp, chunk, working));
		}
		must(await at.env.flushFile(temp, working));
		lost.throwIfAborted();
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
