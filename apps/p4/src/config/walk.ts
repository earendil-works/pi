// One config source's chain, walked and read so that what is checked is what is read: from `/`, component by
// component, each folder and link judged (`trust.ts`), each link's target followed (`..` after the link is resolved),
// the leaf opened without following a link and matched to the walk's last `lstat`, its owner and mode judged on that
// descriptor, its bytes read, and its stamp taken again after the read (an in-place write while reading is
// `unstable`). `recheck` walks a chain again and says whether anything it relied on moved. A missing ordinary
// component is absence; a dangling link, a loop, no access or any other error is unreadable, with a fixed text per
// code, never the error's message. Every file system call goes through `ConfigIo` (tests gate and flip them).

import { execFile } from "node:child_process";
import { type BigIntStats, constants } from "node:fs";
import { lstat, open, readdir, readlink, realpath } from "node:fs/promises";
import { dirname, isAbsolute, join, parse } from "node:path";
import type { Owners } from "./places.ts";
import { distrust, type Role } from "./trust.ts";

/** What a reader asks of the file system: the calls a walk, a read, a listing and the OS stores make. */
export type ConfigIo = {
	lstat(path: string): Promise<BigIntStats>;
	readlink(path: string): Promise<string>;
	readdir(path: string): Promise<string[]>;
	realpath(path: string): Promise<string>;
	/**
	 * Opens `path` without following a link and without blocking, and reads it whole: the descriptor's stats before and
	 * after the read, and the bytes.
	 */
	read(path: string): Promise<FileRead>;
	/** Runs `program` with `args` and `input` on its stdin, killed after `timeoutMs`: its exit code (`null`: killed) and stdout. */
	run(program: string, args: readonly string[], input: Uint8Array | undefined, timeoutMs: number): Promise<RunResult>;
};

/** A read of a file: its stats on the descriptor before and after the bytes were read. */
export type FileRead = { readonly before: BigIntStats; readonly bytes: Buffer; readonly after: BigIntStats };

/** A program's outcome. */
export type RunResult = { readonly code: number | null; readonly stdout: Buffer };

/** The node file system, as `ConfigIo`. */
export const NODE_IO: ConfigIo = {
	lstat: (path) => lstat(path, { bigint: true }),
	readlink: (path) => readlink(path),
	readdir: (path) => readdir(path),
	realpath: (path) => realpath(path),
	read: async (path) => {
		const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
		try {
			const before = await handle.stat({ bigint: true });
			const bytes = before.isFile() ? await handle.readFile() : Buffer.alloc(0);
			return { before, bytes, after: await handle.stat({ bigint: true }) };
		} finally {
			await handle.close();
		}
	},
	run: (program, args, input, timeoutMs) =>
		new Promise((resolve) => {
			const child = execFile(
				program,
				[...args],
				{ encoding: "buffer", timeout: timeoutMs, windowsHide: true, maxBuffer: 16 * 1024 * 1024 },
				(error, stdout) => {
					const code = error === null ? 0 : typeof error.code === "number" ? error.code : null;
					resolve({ code, stdout });
				},
			);
			child.stdin?.end(input);
		}),
};

/** One element of a chain: a folder on the way, a link, or the leaf, with the facts a recheck compares. */
export type Element = {
	readonly path: string;
	readonly role: Role;
	readonly dev: bigint;
	readonly ino: bigint;
	readonly uid: number;
	readonly gid: number;
	readonly mode: number;
	/** A link's target as written. */
	readonly target?: string;
	/** The leaf's size and times (a folder's change with every entry, so only the leaf's count). */
	readonly stamp?: { readonly size: bigint; readonly mtimeNs: bigint; readonly ctimeNs: bigint };
};

/** What a walk found at the end of a chain. */
export type Walked =
	| { readonly kind: "found"; readonly elements: readonly Element[]; readonly leaf: Element }
	| { readonly kind: "missing"; readonly elements: readonly Element[]; readonly at: string }
	| {
			readonly kind: "unreadable";
			readonly elements: readonly Element[];
			readonly at: string;
			readonly text: string;
			readonly ownership: boolean;
	  };

/** What the leaf must be: a regular file, or a folder that is listed (a drop-in folder). */
export type Expected = "file" | "listing";

/** How many links a walk follows before it gives up (as the system's `ELOOP`). */
const MAX_LINKS = 40;

/** A component of a path still to walk, and whether it came from a link's target (missing there: the link dangles). */
type Component = { readonly name: string; readonly fromLink: boolean };

/** Walks `path` (a full path) to its leaf, judging every element by `rules`. */
export async function walk(path: string, expected: Expected, rules: Owners, io: ConfigIo): Promise<Walked> {
	const elements: Element[] = [];
	const queue: Component[] = componentsOf(path, false);
	let current = rootOf(path);
	let currentStats: BigIntStats;
	try {
		currentStats = await io.lstat(current);
	} catch (error) {
		return failed(elements, current, error, false);
	}
	let links = 0;
	while (queue.length > 0) {
		const { name, fromLink } = queue.shift()!;
		if (name === "." || name === "") continue;
		if (name === "..") {
			current = dirname(current);
			try {
				currentStats = await io.lstat(current);
			} catch (error) {
				return failed(elements, current, error, fromLink);
			}
			continue;
		}
		const given = join(current, name);
		let stats: BigIntStats;
		try {
			stats = await io.lstat(given);
		} catch (error) {
			return failed(elements, given, error, fromLink);
		}
		// What the watch plan wants (a link, the leaf) by the name its folder lists; never a store folder listed for it.
		const wanted = stats.isSymbolicLink() || queue.length === 0;
		const at = wanted && !storeFolder(currentStats) ? join(current, await spelling(current, name, io)) : given;
		const folder = elementOf(current, "traversed", currentStats);
		const folderDistrust = distrust("traversed", folder, rules, ownershipOf(stats));
		if (folderDistrust !== undefined) return untrusted(elements, current, folderDistrust);
		elements.push(folder);
		if (stats.isSymbolicLink()) {
			const link = elementOf(at, "link", stats);
			const linkDistrust = distrust("link", link, rules);
			if (linkDistrust !== undefined) return untrusted(elements, at, linkDistrust);
			if (++links > MAX_LINKS) return unreadable(elements, at, "too many links on the way (a loop)");
			let target: string;
			try {
				target = await io.readlink(at);
			} catch (error) {
				return failed(elements, at, error, fromLink);
			}
			elements.push({ ...link, target });
			queue.unshift(...componentsOf(target, true));
			if (isAbsolute(target)) {
				current = rootOf(target);
				try {
					currentStats = await io.lstat(current);
				} catch (error) {
					return failed(elements, current, error, true);
				}
			}
			continue;
		}
		if (queue.length > 0) {
			if (!stats.isDirectory()) return unreadable(elements, at, "not a folder");
			current = at;
			currentStats = stats;
			continue;
		}
		if (expected === "file" ? !stats.isFile() : !stats.isDirectory()) {
			return unreadable(elements, at, expected === "file" ? "not a regular file" : "not a folder");
		}
		const role: Role = expected === "file" ? "file" : "listing";
		const leaf = { ...elementOf(at, role, stats), stamp: stampOf(stats) };
		const leafDistrust = distrust(role, leaf, rules);
		if (leafDistrust !== undefined) return untrusted(elements, at, leafDistrust);
		elements.push(leaf);
		return { kind: "found", elements, leaf };
	}
	// The path named the root itself: no config source is.
	return unreadable(elements, current, "not a regular file");
}

/** What a read of a walked file gave: its bytes, or why not (`unstable`: it moved or changed meanwhile). */
export type Read =
	| { readonly kind: "bytes"; readonly bytes: Buffer }
	| { readonly kind: "unstable" }
	| { readonly kind: "unreadable"; readonly text: string; readonly ownership: boolean };

/**
 * Reads the leaf `leaf` of a walk: opened without following a link; the descriptor must be the walk's leaf (same
 * device and inode), its owner and mode judged there, and its size and times unchanged by the read.
 */
export async function readLeaf(leaf: Element, rules: Owners, io: ConfigIo): Promise<Read> {
	let read: FileRead;
	try {
		read = await io.read(leaf.path);
	} catch (error) {
		const code = codeOf(error);
		// A link put in its place, or the file gone, since the walk: the walk is taken again.
		if (code === "ELOOP" || code === "ENOENT" || code === "ENOTDIR" || code === "EMLINK") return { kind: "unstable" };
		return { kind: "unreadable", text: codeText(code), ownership: false };
	}
	const { before, after } = read;
	if (!before.isFile() || before.dev !== leaf.dev || before.ino !== leaf.ino) return { kind: "unstable" };
	const distrusted = distrust("file", ownershipOf(before), rules);
	if (distrusted !== undefined) return { kind: "unreadable", text: distrusted, ownership: true };
	if (!sameStamp(stampOf(before), stampOf(after)) || !sameStamp(stampOf(before), leaf.stamp!)) {
		return { kind: "unstable" };
	}
	return { kind: "bytes", bytes: read.bytes };
}

/** Whether a walk of `path` now finds the same chain as `before` (every element's identity, owner, mode, target, the leaf's stamp). */
export async function unchanged(
	path: string,
	expected: Expected,
	before: Walked,
	rules: Owners,
	io: ConfigIo,
): Promise<boolean> {
	const now = await walk(path, expected, rules, io);
	if (now.kind !== before.kind) return false;
	if (now.kind === "unreadable" && before.kind === "unreadable" && now.text !== before.text) return false;
	if (now.elements.length !== before.elements.length) return false;
	return now.elements.every((element, i) => sameElement(element, before.elements[i]!));
}

/** Why a call failed, in fixed words per code (never the error's message, which may quote a path's content). */
export function codeText(code: string): string {
	switch (code) {
		case "EACCES":
		case "EPERM":
			return "no access";
		case "ELOOP":
			return "too many links on the way (a loop)";
		case "ENOENT":
		case "ENOTDIR":
			return "the link leads nowhere";
		default:
			return `read failed (${code === "" ? "unknown error" : code})`;
	}
}

/** A Node error's code: a trust boundary of a kind, Node's errors carry their `code`. */
export function codeOf(error: unknown): string {
	return (error as NodeJS.ErrnoException).code ?? "";
}

/** The result of a failed call at `at`: absence for a missing ordinary component, else unreadable. */
function failed(elements: readonly Element[], at: string, error: unknown, fromLink: boolean): Walked {
	const code = codeOf(error);
	if ((code === "ENOENT" || code === "ENOTDIR") && !fromLink) return { kind: "missing", elements, at };
	return unreadable(elements, at, codeText(code));
}

function unreadable(elements: readonly Element[], at: string, text: string): Walked {
	return { kind: "unreadable", elements, at, text, ownership: false };
}

function untrusted(elements: readonly Element[], at: string, text: string): Walked {
	return { kind: "unreadable", elements, at, text, ownership: true };
}

/** The separators of a path on this machine: `/`, and on Windows `\\` too (a POSIX name may hold a backslash). */
const SEPARATORS = process.platform === "win32" ? /[\\/]/ : /\//;

/** The components of `path` after its root, each marked as coming from a link's target or not. */
function componentsOf(path: string, fromLink: boolean): Component[] {
	return path
		.slice(rootOf(path).length)
		.split(SEPARATORS)
		.filter((name) => name !== "")
		.map((name) => ({ name, fromLink }));
}

/** The root of a path on this machine (`/`, `C:\\`); none for a relative one (a link's target, read in its folder). */
function rootOf(path: string): string {
	return parse(path).root;
}

/** Whether names differing only in letter case are one file: macOS's and Windows' default volumes. */
const CASE_FOLDING = process.platform === "darwin" || process.platform === "win32";

/**
 * Whether a folder of stats `stats` is a store's (sticky and root's, `/nix/store`): listing it costs tens of thousands
 * of entries, and nothing in it is replaced but by a link elsewhere moving.
 */
function storeFolder(stats: BigIntStats): boolean {
	return stats.uid === 0n && (Number(stats.mode) & 0o1000) !== 0;
}

/**
 * `name`, found in folder `folder`, as the folder lists it: on a case-insensitive volume `PI.json` for `pi.json`, so a
 * watcher that compares listed names exactly wants the right one. Elsewhere the name as given is the listed one.
 */
async function spelling(folder: string, name: string, io: ConfigIo): Promise<string> {
	if (!CASE_FOLDING || folder === "") return name;
	let names: string[];
	try {
		names = await io.readdir(folder);
	} catch {
		return name;
	}
	if (names.includes(name)) return name;
	const folded = name.normalize("NFC").toLowerCase();
	return names.find((listedName) => listedName.normalize("NFC").toLowerCase() === folded) ?? name;
}

function elementOf(path: string, role: Role, stats: BigIntStats): Element {
	return { path, role, dev: stats.dev, ino: stats.ino, ...ownershipOf(stats) };
}

function ownershipOf(stats: BigIntStats): { uid: number; gid: number; mode: number } {
	return { uid: Number(stats.uid), gid: Number(stats.gid), mode: Number(stats.mode) };
}

function stampOf(stats: BigIntStats): NonNullable<Element["stamp"]> {
	return { size: stats.size, mtimeNs: stats.mtimeNs, ctimeNs: stats.ctimeNs };
}

function sameStamp(a: NonNullable<Element["stamp"]>, b: NonNullable<Element["stamp"]>): boolean {
	return a.size === b.size && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs;
}

function sameElement(a: Element, b: Element): boolean {
	return (
		a.path === b.path &&
		a.role === b.role &&
		a.dev === b.dev &&
		a.ino === b.ino &&
		a.uid === b.uid &&
		a.gid === b.gid &&
		a.mode === b.mode &&
		a.target === b.target &&
		(a.stamp === undefined) === (b.stamp === undefined) &&
		(a.stamp === undefined || sameStamp(a.stamp, b.stamp!))
	);
}
