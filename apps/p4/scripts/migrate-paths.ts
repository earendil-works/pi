// Moves the Pis of the old layout, `~/.pi/p4/<name>`, to where this system puts each kind of a Pi's files
// (`src/files.ts`; pi-env's `docs/paths.md`): `pi.json` and `plugins/` to the config directory, `logs/` to the state
// directory, the rest to the data directory, the file vault's key folders (`.<name>.secrets-key-*`) beside it. Run
// once by hand, with every Pi stopped:
//
//   cd apps/p4 && npm run migrate-paths
//
// All or nothing: every Pi is checked before anything moves (not running, no new directory there yet, new directories
// that neither overlap nor lie in the old layout, a data directory whose sockets can be bound), the new directories
// are opened as p4 opens them (private, their owner and parent checked), and the moves are renames, undone in reverse
// order when one fails (another file system included: nothing is copied). The compile cache and the sockets' files are
// dropped only after every move (p4 makes them again). Every moved file keeps its mode: a blanket 0600 would strip the
// execute bits under `plugins/`, and the vault's keys keep the exact modes it checks. `~/.pi/p4` goes once empty;
// `~/.pi` (the coding agent's) stays. `~/p4-work` stays where it is: each session keeps the absolute path of its folder,
// so the sessions made there keep working there. The Mac app signs in once more: it keeps its website data per data
// directory.

import type { Dirent } from "node:fs";
import { lstat, readdir, rename, rm, rmdir, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, sep } from "node:path";
import { dirsOf, isPiName, openPiDirs, type PiDirs } from "../src/files.ts";
import { ASK_MS, checkSocketPaths, exchange, serverSocket, supervisorSocket } from "../src/local-socket.ts";

/** A Pi of the old layout, where its files go, and its vault key folders (names in the old root). */
type Move = { readonly name: string; readonly old: string; readonly to: PiDirs; readonly keys: readonly string[] };

/** A rename done, to undo when a later one fails. */
type Renamed = { readonly from: string; readonly to: string };

if (import.meta.main) {
	try {
		for (const line of await migratePaths()) console.log(line);
	} catch (error) {
		console.error(error instanceof Error ? error.message : String(error));
		process.exit(1);
	}
}

/** Moves every Pi of `~/.pi/p4` to this system's places for its files, all or nothing; what it did, one line each. */
export async function migratePaths(): Promise<readonly string[]> {
	const root = join(homedir(), ".pi", "p4");
	const entries = await readdir(root, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
		if (error.code === "ENOENT") return undefined;
		throw error;
	});
	if (entries === undefined) return [`nothing to move: there is no ${root}`];
	const lines = entries
		.filter((entry) => entry.isSymbolicLink() && isPiName(entry.name))
		.map((entry) => `skipped ${join(root, entry.name)}: a link; move the Pi it leads to by hand`);
	const moves = entries
		.filter((entry) => entry.isDirectory() && isPiName(entry.name))
		.map((entry) => moveOf(entry, entries, root));
	for (const move of moves) await checkMove(move, root);
	const done: Renamed[] = [];
	const made: string[] = [];
	try {
		for (const move of moves) await moveOne(move, root, done, made);
	} catch (error) {
		await undo(done, made);
		throw error;
	}
	for (const move of moves)
		lines.push(
			...(await dropMade(move)),
			`${move.name}: config ${move.to.config}, data ${move.to.data}, log ${move.to.state}`,
		);
	lines.push(...(await removeRoot(root, moves.length)));
	if ((await kindOf(join(homedir(), "p4-work"))) !== "none") {
		lines.push(`${join(homedir(), "p4-work")} stays: the sessions made there keep working there`);
	}
	if (moves.length > 0)
		lines.push("the Mac app signs in to a moved Pi once more: its website data is kept per data directory");
	return lines;
}

/** The move of the Pi in the old root's directory `entry`, of the root's `entries`. */
function moveOf(entry: Dirent, entries: readonly Dirent[], root: string): Move {
	return {
		name: entry.name,
		old: join(root, entry.name),
		to: dirsOf({ pi: entry.name }),
		// Named by the data directory's name, which stays `<name>` (`plugins/secrets/file-vault.ts`); folders only.
		keys: entries
			.filter((key) => key.isDirectory() && key.name.startsWith(`.${entry.name}.secrets-key-`))
			.map((key) => key.name),
	};
}

/**
 * Throws unless `move` can be done: its Pi does not run (neither its server nor its supervisor holds its socket), none
 * of its new directories or key folders is there yet, its config, data and state directories neither overlap each
 * other nor lie in the old root, and its data directory's sockets can be bound (`checkSocketPaths`).
 */
async function checkMove({ name, old, to, keys }: Move, root: string): Promise<void> {
	for (const socket of [serverSocket(old), supervisorSocket(old)]) {
		const reply = await exchange(socket, { kind: "status" }, ASK_MS);
		if (reply.kind !== "none") throw refusal(name, `it runs; stop it first: p4 stop --dir ${old}`);
	}
	const dirs = [to.config, to.data, to.state];
	for (const dir of [...dirs, to.cache, ...keys.map((key) => join(dirname(to.data), key))]) {
		if ((await kindOf(dir)) !== "none") throw refusal(name, `${dir} is there already`);
	}
	for (const dir of [...dirs, to.cache]) {
		if (within(dir, root)) throw refusal(name, `${dir} lies in ${root}`);
	}
	for (const [i, a] of dirs.entries()) {
		for (const b of dirs.slice(i + 1)) {
			if (within(a, b) || within(b, a)) throw refusal(name, `${a} and ${b} overlap`);
		}
	}
	await checkSocketPaths(to.data);
}

/** A refusal of the Pi `name`'s move: nothing moved. */
function refusal(name: string, why: string): Error {
	return new Error(`migrate-paths: the Pi ${name} cannot move: ${why}; nothing was moved`);
}

/** Whether `path` is `dir` or lies in it. */
function within(path: string, dir: string): boolean {
	const rel = relative(dir, path);
	return rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

/**
 * Opens `move`'s new directories as p4 opens them (`made` gets each one that was not there and its missing ancestors,
 * outermost first, to remove on undo), then renames its files into them; `done` gets each rename.
 */
async function moveOne({ old, to, keys }: Move, root: string, done: Renamed[], made: string[]): Promise<void> {
	for (const dir of [to.config, to.data, to.state, to.cache]) made.push(...(await missing(dir)));
	await openPiDirs(to);
	const renames = [
		{ from: join(old, "pi.json"), to: join(to.config, "pi.json") },
		{ from: join(old, "plugins"), to: join(to.config, "plugins") },
		{ from: join(old, "logs"), to: join(to.state, "logs") },
		// Onto the empty data directory just opened: a rename replaces an empty directory.
		{ from: old, to: to.data },
		...keys.map((key) => ({ from: join(root, key), to: join(dirname(to.data), key) })),
	];
	for (const step of renames) {
		if ((await kindOf(step.from)) === "none") continue;
		await rename(step.from, step.to);
		done.push(step);
	}
	// Again: the data directory is now the old Pi folder itself, with whatever mode that had.
	await openPiDirs(to);
}

/** `dir` and its ancestors that are not there yet, outermost first; none when `dir` is there. */
async function missing(dir: string): Promise<string[]> {
	if ((await kindOf(dir)) !== "none") return [];
	const parent = dirname(dir);
	return parent === dir ? [dir] : [...(await missing(parent)), dir];
}

/**
 * Undoes the renames `done`, last first, then removes the directories `made`, innermost first, each only while empty:
 * one that holds what something else put there since stays.
 */
async function undo(done: readonly Renamed[], made: readonly string[]): Promise<void> {
	for (const step of [...done].reverse()) await rename(step.to, step.from);
	for (const dir of [...made].reverse()) {
		await rmdir(dir).catch((error: NodeJS.ErrnoException) => {
			if (error.code !== "ENOENT" && error.code !== "ENOTEMPTY" && error.code !== "EEXIST") throw error;
		});
	}
}

/**
 * Drops what p4 makes again from `move`'s data directory: the compile cache's folder and the sockets' files (only a
 * socket or a plain file there: anything else is left and named).
 */
async function dropMade({ to }: Move): Promise<string[]> {
	const lines: string[] = [];
	if ((await kindOf(join(to.data, "cache"))) === "directory") await rm(join(to.data, "cache"), { recursive: true });
	for (const socket of [serverSocket(to.data), supervisorSocket(to.data)]) {
		const kind = await kindOf(socket);
		if (kind === "socket" || kind === "file") await unlink(socket);
		else if (kind !== "none") lines.push(`left ${socket}: no socket; remove it by hand`);
	}
	return lines;
}

/** Removes the old root once it is empty; what happened to it. */
async function removeRoot(root: string, moved: number): Promise<string[]> {
	return rmdir(root).then(
		() => [moved === 0 ? `nothing to move: removed the empty ${root}` : `removed ${root}`],
		(error: NodeJS.ErrnoException) => {
			if (error.code !== "ENOTEMPTY" && error.code !== "EEXIST") throw error;
			return [`left ${root}: it holds more than Pis`];
		},
	);
}

/** What is at `path`, not following a link: nothing, a directory, a socket, a plain file, or something else. */
async function kindOf(path: string): Promise<"none" | "directory" | "socket" | "file" | "other"> {
	const stats = await lstat(path).catch((error: NodeJS.ErrnoException) => {
		if (error.code === "ENOENT") return undefined;
		throw error;
	});
	if (stats === undefined) return "none";
	if (stats.isDirectory()) return "directory";
	if (stats.isSocket()) return "socket";
	return stats.isFile() ? "file" : "other";
}
