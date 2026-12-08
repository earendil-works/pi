// pi-env's daemons as p4 finds them (`piEnvDaemons`, through `/v1/server` and `/v1/worker`): a directory laid out as
// pi-env's `bin/` (`pi-env-<platform>-<arch>/pi-env`, `pi-env.exe` on Windows). `P4_PI_ENV_DAEMONS` (the gates, a
// developer) names one, and when it is set it is the only place: checked first (set but naming no directory throws,
// empty too), and neither a checkout's build nor the installed package answers then. Without it, this machine's daemon
// is a checkout's cargo build (`npm run build:daemon` in `packages/env`, found beside pi-env's sources: a release's
// package has none), so a developer's change to the daemon runs, else the installed pi-env package's own `bin/`, which a
// release carries with every supported system's daemon (pi-env's code is bundled into p4's, so its own
// `packagedDaemon` would look in p4's folder). Another system's daemon (`for`, an SSH host's after its system is
// detected) comes from the same places, but a checkout's build, which is this machine's only. A daemon is a regular
// file, reached through valid links. Resolved at each call: a facet's setup calls it (a registry is no setup's to
// read), so the environments plugin can refuse the start under `P4_LOCAL_PI_ENV=1` with no daemon.

import { realpathSync, type Stats, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** pi-env's daemons as p4 finds them now. */
export type PiEnvDaemons = {
	/** This machine's daemon; `undefined` where none is found (a checkout without a build, an unsupported system). */
	readonly local: string | undefined;
	/** The daemon of `system` (a remote machine's); `undefined` where none is found. */
	for(system: System): string | undefined;
};

/** A system as pi-env's `bin/` names it. */
export type System = { readonly platform: "linux" | "android" | "darwin" | "windows"; readonly arch: "x64" | "arm64" };

/**
 * Where p4 looks for daemons: the variable's value (`named`, `undefined` when unset), the cargo target directory beside
 * the installed pi-env's sources (`checkout`: there only in a checkout), the installed pi-env's `bin/` (`installed`),
 * and this machine as pi-env names it (`system`).
 */
export type DaemonPlaces = {
	readonly named: string | undefined;
	readonly checkout: string | undefined;
	readonly installed: string | undefined;
	readonly system: System | undefined;
};

/**
 * pi-env's daemons now: only `P4_PI_ENV_DAEMONS`'s directory when it is set (set but no directory throws), else a
 * checkout's cargo build, then the installed pi-env's `bin/`.
 */
export function piEnvDaemons(): PiEnvDaemons {
	const env = packageRoot();
	return daemonsOf({
		named: process.env.P4_PI_ENV_DAEMONS,
		// Only a checkout's package has its daemon's sources beside it (a published one ships `dist/`, `bin/`, `docs/`).
		checkout: env === undefined ? undefined : join(env, "daemon", "target"),
		installed: env === undefined ? undefined : join(env, "bin"),
		system: systemOf(process.platform, process.arch),
	});
}

/**
 * The daemons `places` give: a set variable is checked first and is then the only place; else this machine's is the
 * checkout's release build, its debug build, then the package's, the first that is a regular file; another system's
 * the package's.
 */
export function daemonsOf(places: DaemonPlaces): PiEnvDaemons {
	const { named, checkout, installed, system } = places;
	const directory = named === undefined ? undefined : namedDirectory(named);
	const of = (wanted: System): string | undefined => {
		if (directory !== undefined) return [inDirectory(directory, wanted)].find(isRegularFile);
		const file = daemonFile(wanted);
		// A checkout's cargo build is this machine's system only.
		const built = checkout !== undefined && system !== undefined && sameSystem(system, wanted);
		return [
			...(built ? [join(checkout, "release", file), join(checkout, "debug", file)] : []),
			...(installed === undefined ? [] : [inDirectory(installed, wanted)]),
		].find(isRegularFile);
	};
	return { local: system === undefined ? undefined : of(system), for: of };
}

/** Whether two systems are the same, field by field. */
function sameSystem(a: System, b: System): boolean {
	return a.platform === b.platform && a.arch === b.arch;
}

/** A Node platform and architecture as pi-env's `bin/` names them; `undefined` for a system pi-env ships none for. */
export function systemOf(platform: NodeJS.Platform, arch: NodeJS.Architecture): System | undefined {
	const named = platform === "win32" ? "windows" : platform;
	if (named !== "linux" && named !== "android" && named !== "darwin" && named !== "windows") return undefined;
	if (arch !== "x64" && arch !== "arm64") return undefined;
	return { platform: named, arch };
}

/** The variable's directory through links: a trust boundary (the environment), refused loudly when it is none. */
function namedDirectory(named: string): string {
	if (named === "" || statOf(named)?.isDirectory() !== true) {
		throw new Error(`p4: P4_PI_ENV_DAEMONS names no directory: "${named}"`);
	}
	return realpathSync(named);
}

/** Whether `path` is a regular file, through valid links (a broken link, a directory or nothing there is none). */
function isRegularFile(path: string): boolean {
	return statOf(path)?.isFile() === true;
}

/** `path`'s status through links; `undefined` when nothing is reached there (missing, a broken link, no directory). */
function statOf(path: string): Stats | undefined {
	try {
		return statSync(path);
	} catch {
		return undefined;
	}
}

/** The daemon of `system` in a directory laid out as pi-env's `bin/`. */
function inDirectory(directory: string, system: System): string {
	return join(directory, `pi-env-${system.platform}-${system.arch}`, daemonFile(system));
}

/** The daemon's file name on `system`. */
function daemonFile(system: System): string {
	return system.platform === "windows" ? "pi-env.exe" : "pi-env";
}

/**
 * The installed pi-env package's root, resolved from this module (the base's bundle in a release, a checkout's source):
 * its entry module (`src/index.ts` from source, `dist/index.js` built) is one folder below it. `undefined` when pi-env
 * is not installed.
 */
function packageRoot(): string | undefined {
	try {
		return dirname(dirname(fileURLToPath(import.meta.resolve("@earendil-works/pi-env"))));
	} catch {
		return undefined;
	}
}
