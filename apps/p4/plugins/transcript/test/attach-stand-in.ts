// An `Attach` a page case drives (`uploads.test.tsx`, `composer-held-files.test.tsx`): each upload waits until the
// case lands or fails it by the file's name; one aborted rejects, as the contract says, and is listed in `aborted`.

import assert from "node:assert/strict";
import type { Attach } from "../contract.web.ts";

/**
 * An `Attach` the case drives: the names it was asked to upload, in order, and those aborted; `land(name, sent?)`
 * reports `sent` bytes (given) or lands the file; `fail(name, why)` fails it.
 */
export function attachStandIn() {
	const uploaded: string[] = [];
	const aborted: string[] = [];
	const tries = new Map<
		string,
		{
			readonly progress: (sent: number) => void;
			readonly settle: (result: Awaited<ReturnType<Attach["upload"]>>) => void;
		}
	>();
	const attach: Attach = {
		upload: (file, progress, signal) =>
			new Promise((resolve, reject) => {
				uploaded.push(file.name);
				let answered = false;
				const settle = (result: Awaited<ReturnType<Attach["upload"]>>) => {
					answered = true;
					resolve(result);
				};
				tries.set(file.name, { progress, settle });
				// An abort after the try answered is no abort of it.
				signal.addEventListener(
					"abort",
					() => {
						if (answered) return;
						aborted.push(file.name);
						reject(signal.reason);
					},
					{ once: true },
				);
			}),
	};
	const tryOf = (name: string) => {
		const found = tries.get(name);
		assert.ok(found !== undefined, `${name} uploading`);
		return found;
	};
	return {
		attach,
		uploaded,
		aborted,
		land: (name: string, sent?: number) => {
			if (sent !== undefined) return tryOf(name).progress(sent);
			tryOf(name).settle({
				kind: "landed",
				mention: { kind: "mention", type: "pi.files.file", subject: { path: name }, label: name } as never,
			});
		},
		fail: (name: string, why: string) => tryOf(name).settle({ kind: "failed", why }),
	};
}
