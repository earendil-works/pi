// The base's files: which Pi a command line names, where it keeps its files by kind (config, data, state, cache: the
// XDG base directories), its kept port (`pi.json`), and private files and stores. Every directory of a Pi and its
// stores are made private at every open (directories 0700, files 0600): the data directory holds the sign-ins and the
// sockets (`local-socket.ts`), the config directory plugin code the server runs, the state directory the server's log,
// the cache directory code Node runs. The modes protect on POSIX only.
//
// On macOS the `XDG_*` variables are not read, only their defaults: an app started from Finder does not see a shell's
// variables, and the command and the Mac app must find one Pi in one place.

import { randomBytes } from "node:crypto";
import { chmod, mkdir, open, readdir, readFile, realpath, rename, rm, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, parse, resolve } from "node:path";
import { type ChordStore, openStore, type StoreOptions, sqliteBackend } from "@earendil-works/chord";
import { flushDir } from "@earendil-works/chord/app/files";
import type { Context } from "@earendil-works/chord/context";
import { openNodeSqliteDatabase } from "@earendil-works/chord/sqlite/node";
import { checkSocketPaths } from "./local-socket.ts";

/** Which Pi a command line names: `--pi <name>`, `--dir <path>`, or neither (the default Pi). */
export type PiChoice = { readonly pi?: string; readonly dir?: string };

/** Where a Pi keeps its files, by kind. `--dir` puts them all in one directory (`inOneDirectory`). */
export type PiDirs = {
	/** What a person writes: `pi.json` and the plugin root `plugins/`. */
	readonly config: string;
	/** The stores, the sign-ins and the sockets: the machine's own, private. */
	readonly data: string;
	/** The background server's log, `logs/server.log`. */
	readonly state: string;
	/** What can be made again: Node's compile cache for the workers, `node/`. */
	readonly cache: string;
};

/** The XDG base directories this machine's Pis live under: each the base of `PiDirs`'s field of its name. */
export type BaseDirs = {
	readonly config: string;
	readonly data: string;
	readonly state: string;
	readonly cache: string;
};

/** The variable that moves each base directory on Linux. */
export const XDG_VARIABLES: { readonly [kind in keyof BaseDirs]: string } = {
	config: "XDG_CONFIG_HOME",
	data: "XDG_DATA_HOME",
	state: "XDG_STATE_HOME",
	cache: "XDG_CACHE_HOME",
};

/** The default Pi's name. */
export const DEFAULT_PI = "default";

/** The default Pi's port (p2 keeps 8788). Every other Pi takes a free one at its first start and keeps it. */
export const DEFAULT_PORT = 8799;

/** Whether `name` can name a Pi: lower case letters, digits, `-` and `_`, at most 32. */
export function isPiName(name: string): boolean {
	return /^[a-z0-9][a-z0-9_-]{0,31}$/.test(name);
}

/** The directories of the Pi `choice` names: `<base>/pi/<name>` for each kind, or the one directory of `--dir`. */
export function dirsOf(choice: PiChoice): PiDirs {
	if (choice.dir !== undefined) return inOneDirectory(resolve(choice.dir));
	const bases = machineBases();
	const name = choice.pi ?? DEFAULT_PI;
	return {
		config: join(bases.config, "pi", name),
		data: join(bases.data, "pi", name),
		state: join(bases.state, "pi", name),
		cache: join(bases.cache, "pi", name),
	};
}

/** A Pi kept in the one directory `dir` (`--dir`, a test's server): its log in `logs/`, its cache in `cache/`. */
export function inOneDirectory(dir: string): PiDirs {
	return { config: dir, data: dir, state: dir, cache: join(dir, "cache") };
}

/** This process's base directories: `baseDirs` of its platform, its environment and its user's home. */
function machineBases(): BaseDirs {
	return baseDirs(process.platform, process.env, homedir());
}

/**
 * The XDG base directories on `platform` for the user whose home is `home`: each `XDG_VARIABLES` of `env` that is an
 * absolute path, else `~/.config`, `~/.local/share`, `~/.local/state` and `~/.cache`; on macOS always the latter (the
 * file's head says why).
 */
export function baseDirs(platform: NodeJS.Platform, env: NodeJS.ProcessEnv, home: string): BaseDirs {
	// A trust boundary: the environment. The spec has a relative path ignored.
	const from = (kind: keyof BaseDirs, fallback: string): string => {
		const value = platform === "darwin" ? undefined : env[XDG_VARIABLES[kind]];
		return value !== undefined && isAbsolute(value) ? value : join(home, fallback);
	};
	return {
		config: from("config", ".config"),
		data: from("data", join(".local", "share")),
		state: from("state", join(".local", "state")),
		cache: from("cache", ".cache"),
	};
}

/** The Pis of this machine: every directory with a Pi's name in `<data base>/pi/`, by name, with its directories. */
export async function pis(): Promise<{ readonly name: string; readonly dirs: PiDirs }[]> {
	const root = join(machineBases().data, "pi");
	const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
	return entries
		.filter((entry) => entry.isDirectory() && isPiName(entry.name))
		.map((entry) => ({ name: entry.name, dirs: dirsOf({ pi: entry.name }) }))
		.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The port the Pi with the opened directories `dirs` keeps: its `pi.json`'s, else 8799 for the default Pi and 0 (a
 * free one) for others. The default Pi is known by its data directory's real path: a home reached through a link is
 * still the home.
 */
export async function keptPort(dirs: PiDirs): Promise<{ readonly port: number; readonly kept: boolean }> {
	const port = (await readConfig(dirs.config))?.port;
	if (port !== undefined) return { port, kept: true };
	const defaultData = dirsOf({}).data;
	const defaultDir = await realpath(defaultData).catch(() => defaultData);
	return { port: dirs.data === defaultDir ? DEFAULT_PORT : 0, kept: false };
}

/** Keeps `port` as the Pi's port (`pi.json` in its config directory `configDir`). */
export async function keepPort(configDir: string, port: number): Promise<void> {
	await writePrivate(configFile(configDir), JSON.stringify({ port }, null, "\t"));
}

/** Makes the Pi's config when it has none yet: an empty one (a start with `--port` keeps no port). */
export async function keepConfig(configDir: string): Promise<void> {
	if ((await readConfig(configDir)) === undefined) await writePrivate(configFile(configDir), "{}");
}

/** The Pi's config in its config directory `configDir`, or `undefined` before its first start. */
export async function readConfig(configDir: string): Promise<{ readonly port?: number } | undefined> {
	const text = await readFile(configFile(configDir), "utf8").catch((error: NodeJS.ErrnoException) => {
		if (error.code === "ENOENT") return undefined;
		throw error;
	});
	if (text === undefined) return undefined;
	// A trust boundary: a file people edit.
	const { port } = JSON.parse(text) as { readonly port?: unknown };
	if (port !== undefined && !(typeof port === "number" && Number.isInteger(port) && port > 0 && port <= 65535)) {
		throw new Error(`${configFile(configDir)}: "port" must be a port number`);
	}
	return port === undefined ? {} : { port };
}

/** The Pi's config file. */
function configFile(configDir: string): string {
	return join(configDir, "pi.json");
}

/**
 * The real paths of the Pi's directories `dirs`, each made private (0700) and made when missing, and refused as
 * `openDataDir` refuses a data directory; only the data directory holds sockets, so only its path length is checked.
 * The config directory and its plugin root hold code the server runs, the cache directory code Node runs: a mode made
 * private now would not vet what others may already have put there, so a config others may write to is refused
 * (`openCodeDir`) and such a cache is made again, empty (`openCacheDir`).
 */
export async function openPiDirs(dirs: PiDirs): Promise<PiDirs> {
	return {
		config: await openCodeDir(dirs.config),
		data: await openDataDir(dirs.data),
		state: await openPrivateDir(dirs.state),
		cache: await openCacheDir(dirs.cache),
	};
}

/**
 * The real path of the data directory `path`, made private (0700) and made when missing; refused when it is the home
 * directory, a file system's root, another user's, in a parent directory other users may change (`checkParent`: the
 * immediate parent only), or too long a path for its sockets.
 */
export async function openDataDir(path: string): Promise<string> {
	const dataDir = await openPrivateDir(path);
	checkSocketPaths(dataDir);
	return dataDir;
}

/** The real path of the Pi's directory `path`, made private and made when missing; refused as `checkOwnDir` says. */
async function openPrivateDir(path: string): Promise<string> {
	const { dir } = await ownDir(path);
	await chmod(dir, 0o700);
	return dir;
}

/**
 * The real path of the config directory `path`, opened as `openPrivateDir` opens one; refused when others may write
 * to it or to its plugin root: the owner checks what is there, then makes it theirs alone.
 */
async function openCodeDir(path: string): Promise<string> {
	const { dir, mode } = await ownDir(path);
	const root = join(dir, "plugins");
	const rootStats = await stat(root).catch((error: NodeJS.ErrnoException) => {
		if (error.code === "ENOENT") return undefined;
		throw error;
	});
	const rootMode = rootStats?.mode ?? 0;
	for (const [checked, bits] of [
		[dir, mode],
		[root, rootMode],
	] as const) {
		if ((bits & 0o022) === 0) continue;
		const shown = (bits & 0o777).toString(8);
		throw new Error(
			`p4: others may write to ${checked} (mode ${shown}), which holds code p4 runs; check what is in it, then chmod go-w it`,
		);
	}
	await chmod(dir, 0o700);
	return dir;
}

/** The real path of the cache directory `path`, opened as `openPrivateDir` opens one; made again, empty, when others may write to it. */
async function openCacheDir(path: string): Promise<string> {
	const { dir, mode } = await ownDir(path);
	if ((mode & 0o022) !== 0) {
		await rm(dir, { recursive: true, force: true });
		await mkdir(dir, { mode: 0o700 });
	}
	await chmod(dir, 0o700);
	return dir;
}

/** The real path of the Pi's directory `path`, made when missing (0700), and its mode; refused as `checkOwnDir` says. */
async function ownDir(path: string): Promise<{ readonly dir: string; readonly mode: number }> {
	await mkdir(path, { recursive: true, mode: 0o700 });
	const dir = await realpath(path);
	const { mode } = await checkOwnDir(dir);
	return { dir, mode };
}

/**
 * The real path of the existing data directory `path`, or `undefined` when there is none, for a command that asks its
 * sockets (`stop`, `status`): refused as `openDataDir` refuses, and when it is not private, since then others could
 * have made the sockets that would answer.
 */
export async function existingDataDir(path: string): Promise<string | undefined> {
	const dataDir = await realpath(path).catch((error: NodeJS.ErrnoException) => {
		if (error.code === "ENOENT") return undefined;
		throw error;
	});
	if (dataDir === undefined) return undefined;
	const { mode } = await checkOwnDir(dataDir);
	checkSocketPaths(dataDir);
	if ((mode & 0o077) !== 0) {
		const shown = (mode & 0o777).toString(8);
		throw new Error(
			`p4: the data directory ${dataDir} is not private (mode ${shown}; p4 makes it 0700 at every start)`,
		);
	}
	return dataDir;
}

/**
 * Throws unless the real path `dir` can be a directory of a Pi's (see `openDataDir`, less the socket check); its
 * stats.
 */
async function checkOwnDir(dir: string): Promise<{ readonly mode: number }> {
	const home = await realpath(homedir());
	if (dir === home || dir === parse(dir).root) {
		throw new Error(`p4: the directory ${dir} must be a directory of p4's own`);
	}
	const { uid, mode } = await stat(dir);
	// POSIX: `p4` refuses Windows (`bin.ts`).
	const own = process.getuid!();
	if (uid !== own) throw new Error(`p4: the directory ${dir} belongs to another user (uid ${uid})`);
	await checkParent(dir, own);
	return { mode };
}

/**
 * Throws when the immediate parent of the Pi's directory `dir` is another user's (not root's), or every user may write
 * to it without the sticky bit: another user could rename the directory away after its checks and put one of theirs in
 * its place. Only that parent is checked: an ancestor further up that others may change, or a parent its group may
 * write to (most systems give each user a group of their own, not all), is not refused (ERNDL-1059).
 */
async function checkParent(dir: string, own: number): Promise<void> {
	const parent = dirname(dir);
	const { uid, mode } = await stat(parent);
	const othersWrite = (mode & 0o002) !== 0 && (mode & 0o1000) === 0;
	if ((uid === own || uid === 0) && !othersWrite) return;
	throw new Error(`p4: the directory ${dir} is in ${parent}, which other users may change; choose another`);
}

/** Makes `dir` (and missing parents) with mode 0700, and sets 0700 on it when it existed. */
export async function privateDirectory(dir: string): Promise<void> {
	await mkdir(dir, { recursive: true, mode: 0o700 });
	await chmod(dir, 0o700);
}

/**
 * Opens the store file `path` of the server or a session's worker, private: created empty with mode 0600 when missing
 * (SQLite gives its journal files the database's mode), else set to 0600 with the journal files it has.
 */
export async function openPrivateStore(path: string, context: Context, options?: StoreOptions): Promise<ChordStore> {
	await (await open(path, "a", 0o600)).close();
	for (const file of [path, `${path}-wal`, `${path}-shm`]) {
		await chmod(file, 0o600).catch((error: NodeJS.ErrnoException) => {
			if (error.code !== "ENOENT") throw error;
		});
	}
	return openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context, options);
}

/**
 * The exit code of a server that asks to be started again at once (`ServerRuntime.restart`): its supervisor starts it
 * again without a crash's wait. 75 is `EX_TEMPFAIL`.
 */
export const RESTART_EXIT = 75;

/**
 * Where data staged to replace this Pi's lies (`staged/` in the data directory), each entry under its name in the data
 * directory (`server/`, `workers/`). It replaces them at the server's next start (`takeStaged`) once marked complete
 * (`completeStaged`): staging cut off leaves no mark, and its data is dropped.
 */
export function stagedDir(dataDir: string): string {
	return join(dataDir, "staged");
}

/** The mark of staged data complete, written last. */
const COMPLETE = ".complete";

/** Marks the data staged in `dataDir` complete: the next start takes it. */
export async function completeStaged(dataDir: string): Promise<void> {
	await writePrivate(join(stagedDir(dataDir), COMPLETE), "");
}

/**
 * At a start, before anything is opened: staged data marked complete replaces the data directory's entries of the same
 * names, one by one; unmarked staged data is dropped. A crash in between leaves the mark, so the next start goes on (an
 * entry already moved is no longer staged).
 */
export async function takeStaged(dataDir: string): Promise<void> {
	const staged = stagedDir(dataDir);
	const entries = await readdir(staged).catch((error: NodeJS.ErrnoException) => {
		if (error.code === "ENOENT") return undefined;
		throw error;
	});
	if (entries === undefined) return;
	if (entries.includes(COMPLETE)) {
		for (const name of entries) {
			if (name === COMPLETE) continue;
			await rm(join(dataDir, name), { recursive: true, force: true });
			await rename(join(staged, name), join(dataDir, name));
		}
		await flushDir(dataDir);
	}
	await rm(staged, { recursive: true, force: true });
}

/**
 * Writes `text` to `path` with mode 0600 in one step: a temporary file of the same directory, synced, renamed, and the
 * directory synced, so the new name survives a power loss too (#12683).
 */
export async function writePrivate(path: string, text: string): Promise<void> {
	const temporary = join(dirname(path), `.${randomBytes(9).toString("base64url")}.tmp`);
	const handle = await open(temporary, "wx", 0o600);
	try {
		await handle.writeFile(text);
		await handle.sync();
	} finally {
		await handle.close();
	}
	await rename(temporary, path).catch(async (error: unknown) => {
		await rm(temporary, { force: true });
		throw error;
	});
	await flushDir(dirname(path));
}
