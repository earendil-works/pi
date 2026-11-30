// The base child (`base-process.ts`): it takes one request over IPC (a base bundle's build, a Node entry's scan), does
// it as the server would have, answers it (or esbuild's failure as data) with V8 serialization, and exits, taking
// esbuild's JS API's and the input reads' memory with it.

import type { BaseAnswer, BaseRequest } from "./base-process.ts";
import { buildHere } from "./bundle.ts";
import { scanHere } from "./node-base.ts";

process.once("message", (request: BaseRequest) => {
	const work: Promise<BaseAnswer> =
		request.kind === "build"
			? buildHere(request).then((bundle) => ({ kind: "built", bundle }))
			: scanHere(request.entry, request.conditions).then((inputs) => ({ kind: "scanned", inputs }));
	void work.then(answer, (error: unknown) => answer(failure(error)));
});

/** Sends `message` to the server, then exits. */
function answer(message: BaseAnswer): void {
	process.send?.(message, () => process.exit(0));
}

/** `error` as data the server makes its error from again: esbuild's failure keeps its `errors` and `warnings`. */
function failure(error: unknown): BaseAnswer {
	// A trust boundary of a kind: whatever the work threw, esbuild's `BuildFailure` or another error.
	const { errors, warnings } = (typeof error === "object" && error !== null ? error : {}) as {
		readonly errors?: unknown;
		readonly warnings?: unknown;
	};
	const message = error instanceof Error ? error.message : String(error);
	return { kind: "failed", message, errors: errors ?? [], warnings: warnings ?? [] };
}
