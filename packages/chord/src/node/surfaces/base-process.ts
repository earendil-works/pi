// The base child (slice 11 §1; design §23, the app kit's "Restart needed"): a base bundle's build (`buildBase`) and a
// Node entry's scan (`nodeBaseInputs`) run in a child process of their own, which answers one request over IPC and
// exits: esbuild's JS API and the reads of every input file leave tens of MiB of garbage the server's heap and
// allocator would keep for good. The caller's context bounds the child: its abort kills it (a read stalled on a pipe, a
// build that never ends), so a cancelled apply or a closed surface leaves no process behind.

import { fork } from "node:child_process";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { awaitWithContext, type Context } from "../../context/index.ts";
import type { BaseInputs } from "../plugins/base-inputs.ts";
import type { BaseBundle, BasePlatform } from "./bundle.ts";

/** What the base child is asked: a base bundle's build (`buildBase`'s arguments, the conditions resolved), or a scan. */
export type BaseRequest =
	| {
			readonly kind: "build";
			readonly entry: string;
			readonly platform: BasePlatform;
			readonly prefix: string;
			readonly resolution: { readonly conditions: readonly string[]; readonly tsconfig?: string };
	  }
	| { readonly kind: "scan"; readonly entry: string; readonly conditions: readonly string[] };

/** What the base child answers: the bundle, the scanned inputs, or esbuild's failure as data. */
export type BaseAnswer =
	| { readonly kind: "built"; readonly bundle: BaseBundle }
	| { readonly kind: "scanned"; readonly inputs: BaseInputs }
	| { readonly kind: "failed"; readonly message: string; readonly errors: unknown; readonly warnings: unknown };

/**
 * Runs `request` in a new base child, which loads Chord with `conditions` (this process's: it resolves Chord and
 * esbuild as this process does). Resolves with its answer; rejects when it ends without one (once its IPC channel
 * closed: an answer still being read is never lost to the exit), or with the context's abort error, the child killed.
 */
export async function inBaseChild(
	request: BaseRequest,
	conditions: readonly string[],
	context: Context,
): Promise<BaseAnswer> {
	const signal = context.abortSignal;
	signal?.throwIfAborted();
	const child = fork(childEntry(), [], {
		// None of this process's other flags (a test runner's, an inspector's, a worker's memory limits).
		execArgv: [
			...conditions.map((condition) => `--conditions=${condition}`),
			"--disable-warning=ExperimentalWarning",
		],
		serialization: "advanced",
		stdio: ["ignore", "inherit", "inherit", "ipc"],
	});
	const kill = (): void => void child.kill("SIGKILL");
	signal?.addEventListener("abort", kill, { once: true });
	const answered = new Promise<BaseAnswer>((resolve, reject) => {
		let answer: BaseAnswer | undefined;
		child.once("message", (message: BaseAnswer) => {
			answer = message;
			resolve(message);
		});
		child.once("error", (error) => {
			if (answer === undefined) reject(error);
		});
		// `close`, not `exit`: the exit may come before this process read the answer the child sent (a busy parent).
		child.once("close", (code, ended) => {
			signal?.removeEventListener("abort", kill);
			if (answer === undefined)
				reject(new Error(`chord: the base child ended without an answer (${ended ?? code})`));
		});
	});
	child.send(request);
	return awaitWithContext(answered, context);
}

/** The error a base child's failure stands for: esbuild's failure keeps its `errors` and `warnings`. */
export function failureOf(answer: Extract<BaseAnswer, { readonly kind: "failed" }>): Error {
	return Object.assign(new Error(answer.message), { errors: answer.errors, warnings: answer.warnings });
}

/**
 * The child's module, beside this one's as the package resolves it: from Chord's sources or its built files. Through
 * the package, not this module's URL: an app may inline Chord into a bundle of its own, where this module has no
 * file (p3's release), while the installed package still has it.
 */
function childEntry(): string {
	const surfaces = fileURLToPath(import.meta.resolve("@earendil-works/chord/surfaces"));
	return join(dirname(surfaces), `base-child${extname(surfaces)}`);
}
