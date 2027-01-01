// Where Pi Roam's own files are, from a source checkout or from the built package.
// This module lies in one of three places: `src/` of a checkout, `dist/main.js` (the command's bundle), or `dist/src/`
// (compiled one by one with the API, which `/v1/testing` imports); `filesOf` finds Pi Roam's root from each.

import { existsSync, readFileSync, realpathSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import type { AppApi, HostResolution } from "@earendil-works/chord/plugins";
import { API } from "./app.ts";
import type { Checkout } from "./start-check.ts";

/** Pi Roam's files. */
export type Files = {
	/** Pi Roam's root: `apps/roam` of a checkout, or the installed package. */
	readonly root: string;
	/** The built-in plugins root: plugins are source in both layouts (the server builds them when it starts). */
	readonly plugins: string;
	/** How a session's worker starts: the source entry, or the built one; with the V8 flags for its memory. */
	readonly worker: { readonly entry: string; readonly execArgv: readonly string[] };
	/**
	 * The page's entry, which the web surface builds the page's base bundle from: a checkout's source, a release's
	 * compiled `dist/src/web/page.js` (it imports the compiled API modules, so the page holds one copy of each).
	 */
	readonly web: string;
	/** Node's arguments that run the `pi-roam` command. */
	readonly command: readonly string[];
	/** Node's arguments that run the background server's supervisor (`supervisor.ts`). */
	readonly supervisor: readonly string[];
	/**
	 * A source checkout: what a restart starts, which it checks first (`start-check.ts`): its root (the repository's,
	 * with its `package-lock.json` and `node_modules`), the command's, the workers' and the supervisor's entries.
	 * `undefined` in a release (the built package): its plugins and base code change only by an upgrade, which
	 * restarts, so its plugins root is marked installed and no base is recorded.
	 */
	readonly checkout: Checkout | undefined;
};

/** Pi Roam's files as this module finds them from `file`, its own path: a TypeScript file is a source checkout's. */
export function filesOf(file: string): Files {
	const dir = dirname(file);
	const root = basename(dir) === "src" && basename(dirname(dir)) === "dist" ? dirname(dirname(dir)) : dirname(dir);
	if (file.endsWith(".ts")) {
		const worker = { entry: join(root, "src", "worker.ts"), execArgv: [...SOURCE_FLAGS, ...WORKER_V8_FLAGS] };
		const command = { entry: join(root, "src", "bin.ts"), execArgv: SOURCE_FLAGS };
		const supervisor = { entry: join(root, "src", "supervisor.ts"), execArgv: SOURCE_FLAGS };
		return {
			root,
			plugins: join(root, "plugins"),
			worker,
			web: join(root, "src", "web", "page.tsx"),
			command: [...command.execArgv, command.entry],
			supervisor: [...supervisor.execArgv, supervisor.entry],
			// A checkout's Pi Roam is its repository's `apps/roam`.
			checkout: { root: dirname(dirname(root)), server: command, worker, supervisor },
		};
	}
	const dist = join(root, "dist");
	return {
		root,
		plugins: join(root, "plugins"),
		worker: { entry: join(dist, "worker.js"), execArgv: [BUILT_FLAG, ...WORKER_V8_FLAGS] },
		web: join(dist, "src", "web", "page.js"),
		command: [join(dist, "pi-roam.js")],
		supervisor: [join(dist, "supervisor.js")],
		checkout: undefined,
	};
}

/** The flags a source checkout's processes need: workspace sources resolve, and no experimental warning prints. */
const SOURCE_FLAGS = ["--conditions=source", "--disable-warning=ExperimentalWarning"];

/** The flag a built worker needs: no experimental warning prints (`node:sqlite`). */
const BUILT_FLAG = "--disable-warning=ExperimentalWarning";

/**
 * What a session worker's V8 runs with, for its memory (owner, 2026-11-16 and 2026-11-18, measured):
 * - `--liftoff-only`: WebAssembly (undici's HTTP parser) is never compiled a second time, optimized;
 * - `--optimize-for-size`: a smaller heap and young generation in a burst of turns;
 * - `--max-semi-space-size=4`: a young generation of at most 4 MiB a semi-space;
 * - `--gc-memory-reducer-start-delay-ms=8000`: V8 starts shrinking the heap 8 s after work, not 30 s;
 * - `--managed-zone-memory`: V8 pools its compilers' zone memory itself, so glibc keeps less freed memory;
 * - `--expose-gc`: the worker's image processor collects the instance it drops after a burst of images at once (a few
 *   milliseconds), since an idle worker's V8 may not collect it for a long time (measured: settled at 43 to 44 MiB
 *   after a 4000x3000 PNG instead of about 35, and two dead instances held at once in a run of five).
 */
export const WORKER_V8_FLAGS: readonly string[] = [
	"--liftoff-only",
	"--optimize-for-size",
	"--max-semi-space-size=4",
	"--gc-memory-reducer-start-delay-ms=8000",
	"--managed-zone-memory",
	"--expose-gc",
];

/** This install's files. */
const FILES = filesOf(import.meta.filename);

/** The built-in plugins root. */
export const PLUGINS = FILES.plugins;

/** Pi Roam's root: a checkout's `apps/roam`, or the installed package (what ships as source sits below it). */
export const ROOT = FILES.root;

/**
 * Where Pi Roam's hosts load the host packages plugin builds check their imports against (`HostExports`): Pi Roam's
 * package, under `source` in a checkout (its server, workers and page base run from sources) and as published in an
 * install (the compiled API, `dist/`).
 */
export const PLUGIN_HOSTS: HostResolution = hostsOf(FILES);

/** Where the hosts of the install `files` load the host packages (see `PLUGIN_HOSTS`). */
export function hostsOf(files: Files): HostResolution {
	return { dir: realpathSync(files.root), conditions: files.checkout === undefined ? [] : ["source"] };
}

/** Pi Roam's root as its real path, resolved once at the start: the plugin builds' and the shipped docs' folder. */
export const REAL_ROOT = realpathSync(ROOT);

/** Whether this install is a release (`Files.checkout`: none). */
export const INSTALLED = FILES.checkout === undefined;

/** How a session's worker starts. */
export const WORKER = FILES.worker;

/** The page's entry of this install. */
export const WEB_ENTRY = FILES.web;

/** Node's arguments that run the `pi-roam` command of this install. */
export const COMMAND = FILES.command;

/** Node's arguments that run the background server's supervisor. */
export const SUPERVISOR = FILES.supervisor;

/** What a restart of this install starts and checks first; none in a release. */
export const CHECKOUT = FILES.checkout;

/**
 * The files Pi Roam's API publishes, as plugin builds take them: the built-in plugins' contracts
 * (`@earendil-works/pi-roam/v1/<plugin>`, `/v1/<facet>/<plugin>`: `package.json` patterns onto each plugin's
 * `contract.ts` and `contract.<facet>.ts`). A plugin importing one gets a copy of the running Pi Roam's file, resolved
 * under `source` (the contracts ship as source in both layouts) and tracked, so an edit of a contract reloads every
 * plugin that copied it. The API's own modules are never copied; those no kind hosts (the testing ones, whose registers
 * install process-wide hooks) are refused to every facet.
 */
export const PLUGIN_API_FILES: NonNullable<AppApi["files"]> = {
	dir: REAL_ROOT,
	modules: ["server", "worker", "web", "web/kit", "testing", "testing/component", "testing/register"],
	conditions: ["source"],
};

/** Pi Roam's API as plugin builds take it (`PLUGIN_API_FILES`): a plugin with no Pi Roam of its own gets this one's contracts. */
export const PLUGIN_API: AppApi = { ...API, files: PLUGIN_API_FILES };

/** `PLUGIN_API`, each plugin's contracts from the Pi Roam `packageFor` names for it: what a server builds with. */
export function pluginApi(packageFor: NonNullable<AppApi["files"]>["packageFor"]): AppApi {
	return { ...API, files: { ...PLUGIN_API_FILES, packageFor } };
}

/** Pi Roam's version: its `package.json`'s. */
export function version(): string {
	return (JSON.parse(readFileSync(join(FILES.root, "package.json"), "utf8")) as { version: string }).version;
}

/**
 * Which build this install is: its commit's minute in UTC (docs/install.md "The pieces"), as `scripts/install-pieces.ts`
 * wrote it beside `package.json` (`build.json`: `{ "build": "202612211633" }`). `null` in a checkout and in an install
 * from npm, which its version names.
 */
export function build(): string | null {
	const file = join(FILES.root, "build.json");
	return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as { build: string }).build : null;
}
