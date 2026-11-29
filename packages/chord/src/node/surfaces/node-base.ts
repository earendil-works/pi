// A Node entry's base code as a record (decision "Workers start from the base code the server booted with"; design §21,
// the reload loop): the files of its static import graph with their bytes' hashes, scanned in the base child
// (`base-process.ts`) without writing or running anything, and the rule for code loaded before the scan read it
// (`editedSince`). The app kit records the server's own code this way after its start; an app that scans later (at its
// first apply) marks what changed since its code was loaded.

import { statSync } from "node:fs";
import { isBuiltin } from "node:module";
import { isAbsolute, resolve, sep } from "node:path";
import type { Plugin } from "esbuild";
import type { Context } from "../../context/index.ts";
import { esbuildBuild } from "../esbuild.ts";
import { type BaseInputs, recordedSources } from "../plugins/base-inputs.ts";
import { type BaseAnswer, failureOf, inBaseChild } from "./base-process.ts";
import { processConditions } from "./bundle.ts";

/**
 * The files of the static import graph of Node code started from `entry` with `conditions`, with their bytes' hashes,
 * scanned in the base child (killed at `context`'s abort). A best-effort scan: it sees the literal imports of the graph,
 * including lazy literal `import()`s Node may never run (conservative: such a file's edit counts as a change); a
 * computed `import(x)` and modules a loader provides are not seen. A static import of a file (`./x.ts`) that does not
 * resolve is recorded as gone (`GONE`: the loaded code had it, so it changed since); a dynamic import or a package
 * that does not resolve is left out (an optional import, a loader's scheme). It resolves as Node does: the conditions,
 * `main`, no `tsconfig.json` `paths`; installed packages are left out (never compared). Rejects with esbuild's failure
 * for anything else (a file it cannot parse), when the child ends without an answer, or at the abort.
 */
export async function nodeBaseInputs(
	entry: string,
	conditions: readonly string[],
	context: Context,
): Promise<BaseInputs> {
	const own = processConditions(process.execArgv, process.env.NODE_OPTIONS);
	// The child answers a scan with the inputs or the failure.
	const answer = (await inBaseChild({ kind: "scan", entry, conditions }, own, context)) as Exclude<
		BaseAnswer,
		{ readonly kind: "built" }
	>;
	if (answer.kind === "scanned") return answer.inputs;
	throw failureOf(answer);
}

/** What a record holds for a file a static import names that does not resolve: a hash no bytes have. */
export const GONE = "gone since the code was loaded";

/** What `editedSince` records for a file changed after its code was loaded: a hash no bytes have. */
export const EDITED = "changed since the code was loaded";

/** How far in the future a file's timestamp may be and still count as an edit since the load: clock skew. */
const FUTURE_SLACK_MS = 5_000;

/**
 * `inputs` with every file changed since `since` (milliseconds since the epoch: when its code was loaded; its mtime or
 * ctime after it) recorded as `EDITED`: the code may have loaded other bytes than the scan read, so its first
 * comparison marks the file as changed. Conservative: an edit loaded anyway (made during the loading, before the file
 * was read) or a change of metadata only (ctime) counts too. Per timestamp: one later than now (plus a slack for clock
 * skew) is no edit since (a file stamped in the future, by a skewed clock or an archive, would count until that time);
 * a file neither of whose timestamps is in range keeps its hash, compared by content alone.
 */
export function editedSince(inputs: BaseInputs, since: number): BaseInputs {
	const latest = Date.now() + FUTURE_SLACK_MS;
	return new Map(
		[...inputs].map(([path, hash]) => {
			try {
				const { mtimeMs, ctimeMs } = statSync(path);
				const edited = [mtimeMs, ctimeMs].some((time) => time > since && time <= latest);
				return [path, edited ? EDITED : hash];
			} catch {
				// Gone: its first comparison finds it so.
				return [path, hash];
			}
		}),
	);
}

/** Scans `entry`'s static import graph in this process: the base child's work (`nodeBaseInputs`). */
export async function scanHere(entry: string, conditions: readonly string[]): Promise<BaseInputs> {
	const inputs = new Map<string, string>();
	await esbuildBuild({
		entryPoints: [entry],
		write: false,
		bundle: true,
		format: "esm",
		platform: "node",
		conditions: [...conditions],
		mainFields: ["main"],
		// Node reads no tsconfig.json: its `paths` would resolve an import elsewhere than Node does.
		tsconfigRaw: "{}",
		// Every file the bundle reaches is read, as Node would load it; the output is dropped.
		ignoreAnnotations: true,
		plugins: [staticGraph(inputs), recordedSources(inputs)],
		logLevel: "silent",
	});
	return inputs;
}

/**
 * The scan's resolution: an import resolving under a `node_modules` directory is left out (external); a static import
 * of a file that does not resolve is recorded in `inputs` as `GONE` and left out; any other import that does not
 * resolve is left out; the rest resolves as esbuild does.
 */
function staticGraph(inputs: Map<string, string>): Plugin {
	return {
		name: "chord-node-base-static-graph",
		setup(builder) {
			builder.onResolve({ filter: /.*/ }, async (args) => {
				if (args.pluginData === RESOLVING || args.kind === "entry-point" || isBuiltin(args.path)) return undefined;
				const resolved = await builder.resolve(args.path, {
					kind: args.kind,
					importer: args.importer,
					resolveDir: args.resolveDir,
					pluginData: RESOLVING,
				});
				if (resolved.errors.length > 0) {
					const file = args.path.startsWith(".") || isAbsolute(args.path);
					if (file && args.kind === "import-statement") inputs.set(resolve(args.resolveDir, args.path), GONE);
					return { path: args.path, external: true };
				}
				if (resolved.external || resolved.path.split(sep).includes("node_modules"))
					return { path: args.path, external: true };
				return resolved;
			});
		},
	};
}

/** Marks the resolver's own call, so the plugin does not resolve it again. */
const RESOLVING = Symbol("chord.node-base.resolving");
