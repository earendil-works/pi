// How a file's bytes reach a machine (the seam an upload's engine plugs in at, ERNDL-1558): `sendFile` lands one file
// whole as `target.name` in folder `target.folder`, reporting the bytes sent, until `signal` aborts it, its call made in
// the caller's context (a page's `useAction` run); `putFile` sends
// one to an upload address already had (a composer's attachment, `attach.tsx`). The Files pane's uploads (`uploads.ts`)
// call only `sendFile`: what comes before it (the name's check, Replace) and after it (the folder read again) is
// theirs. Today it is one request: the address `Files.upload` answers (single use, for that target only), then the
// whole file `PUT` to it with `XMLHttpRequest` (its upload progress, its abort). A chunked, resumable engine replaces
// these functions' bodies and keeps their contracts.

import { type Context, reportError, withAbortSignal } from "@earendil-works/p4/v1";
import type { FilesAccess } from "./machine-files.ts";

/** Where a file goes: the machine's files as the person holds them, the folder and the name it lands as. */
export type SendTarget = {
	readonly files: FilesAccess;
	readonly folder: string;
	readonly name: string;
};

/**
 * The route's status for a file that landed; any other is a refusal (403) or a failure (0: no answer came: the network
 * failed, the request was aborted by anything but the caller's signal, or it couldn't be sent).
 */
export const LANDED = 200;

/**
 * Sends `file` to `target`, calling `onProgress` with the bytes sent so far, its call in `ctx`; resolves the route's
 * status once it answered (`LANDED`, or why not). Rejects with the call's own error when its address can't be had, and
 * with the signal's reason once `signal` aborts it (also before anything was sent): an aborted send never lands.
 */
export async function sendFile(
	file: File,
	target: SendTarget,
	onProgress: (sent: number) => void,
	signal: AbortSignal,
	ctx: Context,
): Promise<number> {
	const { url } = await target.files.upload(
		{ folder: target.folder, name: target.name },
		withAbortSignal(signal, ctx),
	);
	return await putFile(url, file, onProgress, signal);
}

/**
 * Sends `file` whole to upload address `url` (one a `Files` call answered), calling `onProgress` with the bytes sent so
 * far; resolves the route's status once it answered (`LANDED`, 403 refused, 0 no answer: see `LANDED`). Rejects only
 * with the signal's reason, once `signal` aborts it (also before anything was sent): every other end is a status, so a
 * caller waiting on it (a composer's attachment) always settles.
 */
export async function putFile(
	url: string,
	file: File,
	onProgress: (sent: number) => void,
	signal: AbortSignal,
): Promise<number> {
	signal.throwIfAborted();
	return await new Promise<number>((resolve, reject) => {
		const request = new XMLHttpRequest();
		request.upload.onprogress = (event) => onProgress(event.loaded);
		request.onload = () => resolve(request.status);
		request.onerror = () => resolve(0);
		// Aborted by the browser, not by the caller: no answer came.
		request.onabort = () => (signal.aborted ? reject(signal.reason) : resolve(0));
		signal.addEventListener("abort", () => request.abort(), { once: true });
		try {
			request.open("PUT", url);
			request.send(file);
		} catch (error) {
			// A request that couldn't be sent has no answer either; why is a bug's, for the log.
			reportError("files: an upload could not be sent", error);
			resolve(0);
		}
	});
}
