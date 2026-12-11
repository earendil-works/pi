// How a file's bytes reach a machine (the seam an upload's engine plugs in at, ERNDL-1558): `sendFile` lands one file
// whole as `target.name` in folder `target.folder`, reporting the bytes sent, until `signal` aborts it; `putFile` sends
// one to an upload address already had (a composer's attachment, `attach.tsx`). The Files pane's uploads (`uploads.ts`)
// call only `sendFile`: what comes before it (the name's check, Replace) and after it (the folder read again) is
// theirs. Today it is one request: the address `Files.upload` answers (single use, for that target only), then the
// whole file `PUT` to it with `XMLHttpRequest` (its upload progress, its abort). A chunked, resumable engine replaces
// these functions' bodies and keeps their contracts.

import { BACKGROUND_CONTEXT, type Reference, withAbortSignal } from "@earendil-works/p4/v1";
import type { Files } from "./contract.ts";

/** Where a file goes: the machine's files as the person holds them, the folder and the name it lands as. */
export type SendTarget = {
	readonly files: Reference<typeof Files>;
	readonly folder: string;
	readonly name: string;
};

/** A send the machine's route answered with another status than landed: 403 refused, 0 a network failure. */
export class SendFailed extends Error {
	readonly status: number;
	constructor(status: number) {
		super(`files: an upload answered ${status}`);
		this.name = "SendFailed";
		this.status = status;
	}
}

/**
 * Sends `file` to `target`, calling `onProgress` with the bytes sent so far; resolves once it landed. Rejects with
 * `SendFailed` when the route refuses it, with the call's own error when its address can't be had, and with the
 * signal's reason once `signal` aborts it (also before anything was sent): an aborted send never lands.
 */
export async function sendFile(
	file: File,
	target: SendTarget,
	onProgress: (sent: number) => void,
	signal: AbortSignal,
): Promise<void> {
	const { url } = await target.files.upload(
		{ folder: target.folder, name: target.name },
		withAbortSignal(signal, BACKGROUND_CONTEXT),
	);
	await putFile(url, file, onProgress, signal);
}

/**
 * Sends `file` whole to upload address `url` (one a `Files` call answered), calling `onProgress` with the bytes sent so
 * far; resolves once it landed. Rejects with `SendFailed` when the route refuses it, and with the signal's reason once
 * `signal` aborts it (also before anything was sent).
 */
export async function putFile(
	url: string,
	file: File,
	onProgress: (sent: number) => void,
	signal: AbortSignal,
): Promise<void> {
	signal.throwIfAborted();
	const status = await new Promise<number>((resolve, reject) => {
		const request = new XMLHttpRequest();
		request.upload.onprogress = (event) => onProgress(event.loaded);
		request.onload = () => resolve(request.status);
		request.onerror = () => resolve(0);
		request.onabort = () => reject(signal.reason);
		signal.addEventListener("abort", () => request.abort(), { once: true });
		request.open("PUT", url);
		request.send(file);
	});
	if (status !== 200) throw new SendFailed(status);
}
