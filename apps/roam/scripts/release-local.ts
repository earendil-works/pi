// A local release of Pi Roam (as p3's release slice designed it, `075bf7226:apps/p3/docs/slices/26-release.md`): builds
// Pi Roam and the workspace packages it depends on, directly or through another of them (Chord, pi-ai, Durable,
// pi-telemetry and theirs: their published versions do not have what Pi Roam uses yet), packs them and installs
// Pi Roam's tarball, the others as overrides, into a directory outside the repository, as a user installing from npm
// would (no lifecycle script of a dependency runs), so nothing there resolves a workspace source. Its other
// dependencies (React, Elanor, esbuild, ws) come from the registry at the versions the repository's package-lock.json
// holds: `npm ci` installs a lock made from it (release-lock.ts), so two releases of one commit hold the same packages.
// pi-env's package carries every system's daemon in `packages/env/bin/`, prebuilt and put there before (a released
// Pi Roam deploys them over SSH): without all of them, each a regular file with the execute mode, it refuses before it
// touches the output directory or builds anything, and it checks pi-env's tarball for them again. Then the release test
// runs against the install, and with `--bench` the skeleton's and the harness's benches (the latter fails when a worker
// passed its 55 MiB budget). Run from the repository root:
//   npm run release:roam:local -- --out /tmp/pi-roam-release [--force] [--skip-test] [--bench]

import { execFileSync } from "node:child_process";
import { lstat, mkdir, readdir, readFile, readlink, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import { buildRelease, REPOSITORY, ROAM, type WorkspacePackage, workspacePackage } from "./build-release.ts";
import { type Lock, releaseLock, type Tarball } from "./release-lock.ts";

const USAGE = `Usage: npm run release:roam:local -- --out <dir> [--force] [--skip-test] [--bench]

  --out <dir>   Where the release goes, outside the repository: tarballs/, install/ (an isolated npm install of
                Pi Roam's tarball) and pi-roam (a link to the installed command)
  --force       Replace the release a previous run left in <dir>
  --skip-test   Do not run the release test against the install
  --bench       Run bench/skeleton.ts and bench/harness.ts (the worker's 55 MiB memory test) against the install
                afterwards`;

/** The file that marks a directory as a release this script made: only such a directory is ever emptied. */
const MARKER = ".pi-roam-release";

/** The mark of a release made before the rename: such a directory is this script's too (with its link `p4`). */
const OLD_MARKER = ".p4-release";

/** What the script makes in its output directory, and so what `--force` removes there, beside `COMMANDS`. */
const MADE = [MARKER, OLD_MARKER, "tarballs", "install"];

/**
 * The links to the installed command a run leaves in its output directory: `pi-roam`, and `p4` from a run before the
 * rename. `--force` removes one only when it is that link (`commandLink`): anything else of that name is not ours.
 */
const COMMANDS = ["pi-roam", "p4"];

/**
 * The workspace packages Pi Roam's `dependencies` name, directly or through another workspace package, each after the
 * workspace packages it depends on (the order they build in).
 */
export async function workspaceDependencies(
	dependencies: Readonly<Record<string, string>>,
): Promise<WorkspacePackage[]> {
	const ordered: WorkspacePackage[] = [];
	const seen = new Set<string>();
	const visit = async (name: string): Promise<void> => {
		if (seen.has(name)) return;
		seen.add(name);
		const found = await workspacePackage(name);
		if (found === undefined) return;
		for (const dependency of Object.keys(found.dependencies)) await visit(dependency);
		ordered.push(found);
	};
	for (const name of Object.keys(dependencies)) await visit(name);
	return ordered;
}

/**
 * Every system pi-env ships a daemon for, as its `bin/` names them: a released Pi Roam deploys them to SSH machines, so
 * its pi-env package must carry all of them (`build-binaries.yml`'s `publish-npm` checks the same list).
 */
export const DAEMON_SYSTEMS = [
	"linux-x64",
	"linux-arm64",
	"android-arm64",
	"android-x64",
	"darwin-arm64",
	"darwin-x64",
	"windows-x64",
	"windows-arm64",
] as const;

/** Daemon `system`'s path in pi-env's `bin/`. */
function daemonPath(system: (typeof DAEMON_SYSTEMS)[number]): string {
	return join(`pi-env-${system}`, system.startsWith("windows-") ? "pi-env.exe" : "pi-env");
}

/**
 * The daemons the pi-env package at `directory` would not ship runnable, as `bin/`'s relative paths: missing, empty, a
 * link or in a linked folder (`npm pack` leaves links out of `files`: `bin/` and each system's folder must be real
 * folders too), or without the execute mode for everyone (CI's artifacts lose it: `build-binaries.yml` sets it again
 * before publishing; an install keeps a packed file's mode, so one the owner can't run fails there).
 */
export async function missingDaemons(directory: string): Promise<string[]> {
	const bin = join(directory, "bin");
	if (!(await isRealFolder(bin))) return DAEMON_SYSTEMS.map(daemonPath);
	const missing: string[] = [];
	for (const system of DAEMON_SYSTEMS) {
		const file = daemonPath(system);
		const found = await lstat(join(bin, file)).catch(() => undefined);
		const shipped = (await isRealFolder(join(bin, dirname(file)))) && found?.isFile() === true && runnable(found);
		if (!shipped) missing.push(file);
	}
	return missing;
}

/** Whether `path` is a folder itself, not a link to one. */
async function isRealFolder(path: string): Promise<boolean> {
	return (await lstat(path).catch(() => undefined))?.isDirectory() === true;
}

/** The execute bits of `0755`: what `chmod +x` gives and every consumer of an install needs. */
const EXECUTABLE = 0o111;

/** Whether a daemon file runs once shipped: not empty, executable by its owner, its group and everyone else. */
function runnable(file: { readonly size: number; readonly mode: number }): boolean {
	return file.size > 0 && (file.mode & EXECUTABLE) === EXECUTABLE;
}

/** A file of a tarball as `npm pack --json` lists it (regular files only). */
export type PackedFile = { readonly path: string; readonly size: number; readonly mode: number };

/** The daemons a pi-env tarball lacks or holds not runnable, by `npm pack`'s list of its files (`files`). */
export function unpackedDaemons(files: readonly PackedFile[]): string[] {
	const packed = new Map(files.map((file) => [file.path, file]));
	return DAEMON_SYSTEMS.map(daemonPath).filter((file) => {
		const found = packed.get(`bin/${file.split(sep).join("/")}`);
		return found === undefined || !runnable(found);
	});
}

/** The package that carries the daemons. */
const PI_ENV = "@earendil-works/pi-env";

/** How a local release gets its daemons: prebuilt, never built here. */
const NO_DAEMONS =
	"packages/env/bin/ must hold every system's pi-env daemon before a release, each a regular file with mode 0755, " +
	"not a link nor in a linked folder (prebuilt: CI's env-daemons artifacts of this commit, `chmod 755` again, or a " +
	"released pi-env's bin/ of the same version, e.g. from `npm pack @earendil-works/pi-env@<version>`)";

/**
 * Builds the workspace package `found` for packing: `build:offline` when it has one (pi-ai's `build` first regenerates
 * its model catalog from the network, which a release of Pi Roam must not change), else `build`.
 */
function buildPackage(found: WorkspacePackage): void {
	const script = Object.hasOwn(found.scripts, "build:offline") ? "build:offline" : "build";
	execFileSync("npm", ["run", script], { cwd: found.directory, stdio: "inherit" });
}

/**
 * A release's inputs checked, then its output directory `out` ready (`prepareOutput`): without pi-env among `workspace`,
 * or with its package lacking a daemon it would ship runnable (`missingDaemons`), it refuses before anything is
 * removed, so a previous release stays.
 */
export async function prepareRelease(
	out: string,
	force: boolean,
	workspace: readonly WorkspacePackage[],
): Promise<string> {
	const env = workspace.find(({ name }) => name === PI_ENV);
	if (env === undefined) throw new Error(`release-local: ${PI_ENV} is not among Pi Roam's workspace dependencies`);
	const absent = await missingDaemons(env.directory);
	if (absent.length > 0) throw new Error(`release-local: ${NO_DAEMONS}\n  missing: ${absent.join(", ")}`);
	return prepareOutput(out, force);
}

/**
 * The output directory `out`, ready: made when missing, used when empty, and with `force` cleared of what a previous
 * run made there. Refused before anything is removed: the repository, a directory above it (a file system's root is
 * one) or inside it, by real paths, so not through a link either; and a directory with other content, which is not
 * ours to empty.
 */
export async function prepareOutput(out: string, force: boolean): Promise<string> {
	const path = await realOf(resolve(out));
	const repository = await realpath(REPOSITORY);
	if (within(repository, path) || within(path, repository)) {
		throw new Error(`release-local: ${path} must be outside the repository, and not above it`);
	}
	await mkdir(path, { recursive: true });
	const present = await readdir(path);
	if (present.length > 0) {
		if (!present.includes(MARKER) && !present.includes(OLD_MARKER)) {
			throw new Error(`release-local: ${path} holds something else than a release of this script; not touched`);
		}
		if (!force) throw new Error(`release-local: ${path} holds a release (pass --force to replace it)`);
		for (const name of MADE) await rm(join(path, name), { recursive: true, force: true });
		for (const name of COMMANDS) {
			// Missing, or no link (a folder of that name): `undefined`, and nothing removed.
			const target = await readlink(join(path, name)).catch(() => undefined);
			if (target === commandLink(name)) await rm(join(path, name));
		}
	}
	await writeFile(join(path, MARKER), "A local release of Pi Roam, made by apps/roam/scripts/release-local.ts.\n");
	return path;
}

/** Where the link to the installed command `name` in a release's output directory points. */
function commandLink(name: string): string {
	return join("install", "node_modules", ".bin", name);
}

/** Whether `path` is `directory` or lies in it, by path segments. */
export function within(path: string, directory: string): boolean {
	const from = relative(directory, path);
	return from === "" || !(from === ".." || from.startsWith(`..${sep}`) || isAbsolute(from));
}

/** `path` with its existing part resolved through links: the part that does not exist yet is appended as it is. */
export async function realOf(path: string): Promise<string> {
	try {
		return await realpath(path);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
		return join(await realOf(dirname(path)), basename(path));
	}
}

/** Runs npm in `cwd` and answers what it printed; no lifecycle script of any package runs. */
function npm(args: readonly string[], cwd: string): string {
	return execFileSync("npm", [...args, "--ignore-scripts"], {
		cwd,
		encoding: "utf8",
		stdio: ["ignore", "pipe", "inherit"],
	});
}

/** A packed package: its name, its tarball's path and integrity, and the files in it. */
type Packed = {
	readonly name: string;
	readonly tarball: string;
	readonly integrity: string;
	readonly files: readonly PackedFile[];
};

/** Packs the package in `directory` into `tarballs`. */
function pack(directory: string, tarballs: string): Packed {
	const [packed] = JSON.parse(npm(["pack", "--json", "--pack-destination", tarballs], directory)) as [
		{
			readonly name: string;
			readonly filename: string;
			readonly integrity: string;
			readonly files: readonly PackedFile[];
		},
	];
	return {
		name: packed.name,
		tarball: join(tarballs, packed.filename),
		integrity: packed.integrity,
		files: packed.files,
	};
}

/** Runs a script of Pi Roam's checkout against the install `install`. */
function run(args: readonly string[], install: string): void {
	execFileSync(args[0]!, args.slice(1), {
		cwd: ROAM,
		stdio: "inherit",
		env: { ...process.env, PI_ROAM_RELEASE: install },
	});
}

if (import.meta.main) {
	const { values } = parseArgs({
		options: {
			out: { type: "string" },
			force: { type: "boolean", default: false },
			"skip-test": { type: "boolean", default: false },
			bench: { type: "boolean", default: false },
			help: { type: "boolean", default: false },
		},
	});
	if (values.help || values.out === undefined) {
		console.log(USAGE);
		process.exit(values.help ? 0 : 2);
	}
	const manifest = JSON.parse(await readFile(join(ROAM, "package.json"), "utf8")) as {
		readonly dependencies: Readonly<Record<string, string>>;
	};
	const workspace = await workspaceDependencies(manifest.dependencies);
	const out = await prepareRelease(values.out, values.force, workspace);
	for (const found of workspace) buildPackage(found);
	const built = await buildRelease();
	console.log(`Built ${built.dist}: ${built.files.length} files, ${(built.bytes / 1024).toFixed(0)} KiB of bundles`);
	const tarballs = join(out, "tarballs");
	await mkdir(tarballs);
	const roam = pack(ROAM, tarballs);
	const dependencies = workspace.map(({ directory }) => pack(directory, tarballs));
	// What npm shipped, not what the folder held: the tarball itself carries every daemon, runnable.
	// There: `prepareRelease` refused a workspace without it.
	const env = dependencies.find(({ name }) => name === PI_ENV)!;
	const unpacked = unpackedDaemons(env.files);
	if (unpacked.length > 0) {
		throw new Error(`release-local: ${env.tarball} lacks runnable daemons: ${unpacked.join(", ")}`);
	}
	// An isolated consumer: a private package whose one dependency is Pi Roam's tarball. Its dependencies of the
	// workspace come from their tarballs too, not from the registry; the others at the repository's lock's versions,
	// which `npm ci` installs from the lock made of it (release-lock.ts). The tarballs by their absolute paths: the
	// release test installs the same package.json again elsewhere.
	const install = join(out, "install");
	await mkdir(install);
	const own = new Map<string, Tarball>(
		[roam, ...dependencies].map(({ name, tarball, integrity }) => [name, { spec: `file:${tarball}`, integrity }]),
	);
	const consumer = {
		private: true,
		type: "module",
		dependencies: { [roam.name]: own.get(roam.name)!.spec },
		overrides: Object.fromEntries(dependencies.map(({ name }) => [name, own.get(name)!.spec])),
	};
	await writeFile(join(install, "package.json"), `${JSON.stringify(consumer, null, "\t")}\n`);
	const repositoryLock = JSON.parse(await readFile(join(REPOSITORY, "package-lock.json"), "utf8")) as Lock;
	const lock = releaseLock(repositoryLock, relative(REPOSITORY, ROAM), own);
	await writeFile(join(install, "package-lock.json"), `${JSON.stringify(lock, null, "\t")}\n`);
	npm(["ci", "--omit=dev", "--no-audit", "--no-fund"], install);
	await symlink(commandLink("pi-roam"), join(out, "pi-roam"));
	if (!values["skip-test"]) run(["npm", "run", "test:release"], install);
	if (values.bench) {
		const flags = ["--conditions=source", "--disable-warning=ExperimentalWarning"];
		for (const bench of ["bench/skeleton.ts", "bench/harness.ts"])
			run([process.execPath, ...flags, bench, "--release", out], install);
	}
	console.log(
		`\nLocal release of ${roam.name}: ${out}\n  the command: ${join(out, "pi-roam")}\n  the tarball: ${roam.tarball}`,
	);
}
