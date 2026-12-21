// Following variables (`env-watch.ts`) on a stand-in machine (its reads, folder watches, registry helpers, stamps,
// links and settle timer all the test's): the first read tells every followed variable, a new one is read at once; a
// watched file's event waits for the settle time, compares, and reads again only when a stamp changed, telling only
// what changed; a file that changed while the shell ran reads again, and so does a read of files watched for the first
// time (verified against their first stamps), not again for a file that changed during the last read too (a startup
// that writes a watched file itself settles; an edit during a verifying read still reads); another file's event in the
// folder (a history file's, after every command) costs a name compare only; a linked dotfile's target folder is watched
// too; a file watched itself where the platform asks (macOS) has its watch dropped at a change and started again by the
// comparison; a folder's watch is kept when a read names more of its files; a missing folder is watched through its
// nearest existing parent, and watched itself once made; a watched folder that went traces again. Nothing runs on a
// clock: no interval anywhere in the plugin, no timer or stamp without an event. Failures: a folder's watch that can't
// start or breaks starts over once (every watch closed, read and watched anew), and a second failure stops following,
// told once with why, logged in one line (folder and code, never a value); a first read that fails starts over the same
// way; a later read that fails while watched is told once and the watch goes on, the next good read telling every
// value again, then that it resumed; a shell that is not read stops at once. Windows' registry: a helper starts after the first read, each line it
// prints reads once, its end starts over once, a second end stops; it is stopped with the watch. Close ends the
// watches, the helper and the timer, and a read under way tells nothing after it. On this machine, a folder's real
// watch (`fs.watch`) tells an entry's change, a missing folder as missing, and its folder removed, or made again at its
// path, as gone (each once the watch is live: on macOS a folder's watch misses what changed before; on Linux its own
// rename is gone, also when the folder made again has the old inode number); on macOS a file's
// own watch tells a change written right after it started, an editor's replacement by a rename, and its end on an
// error; no file is watched itself elsewhere, nor a folder or a missing file; a file's stamp hashed in chunks; a
// folder's stamp is its entries' names (nothing below it read), stamps compared field by field; a pipe's stamp is
// nothing, never read (a read of one may never end), also one the path became after its check.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import { EventEmitter } from "node:events";
import fsSync, { mkdirSync, rmSync } from "node:fs";
import fs, { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it, type TestContext } from "node:test";
import { eventually } from "../../../test/until.ts";
import {
	EnvWatch,
	type FolderEvent,
	NO_STAMP,
	SETTLE_MS,
	type StopReason,
	sameStamp,
	systemWatchDeps,
	type WatchDeps,
} from "../env-watch.ts";
import type { ShellRead } from "../login-shell-env.ts";
import type { RegistryHandlers } from "../registry-watch.ts";

/** A timer of the stand-in clock. */
type Timer = { readonly fn: () => void; readonly ms: number; cleared: boolean };

/** A folder watch the stand-in started. */
type Folder = { readonly onEvent: (event: FolderEvent) => void; closed: boolean };

/** A file watched itself (`watchFile`) the stand-in started. */
type File = { readonly onChange: () => void; closed: boolean };

/** A registry helper the stand-in started. */
type Helper = { readonly handlers: RegistryHandlers; stopped: boolean };

/**
 * The stand-in machine: what each read answers, stamps, links, folders missing or failing to watch (by folder, its
 * code), watched folders (the latest watch of each, and every one made), helpers, timers, the log and what was told.
 */
type Machine = {
	readonly deps: WatchDeps;
	answer: () => ShellRead | Error;
	readonly stamps: Map<string, string>;
	readonly links: Map<string, string>;
	readonly missing: Set<string>;
	readonly failing: Map<string, string>;
	readonly folders: Map<string, Folder>;
	/** The files watched themselves, the latest watch of each (none: the platform doesn't, as on Linux). */
	readonly files: Map<string, File>;
	/** Whether the stand-in platform watches files themselves (macOS). */
	fileWatches: boolean;
	readonly made: Folder[];
	readonly helpers: Helper[];
	readonly timers: Timer[];
	readonly log: string[];
	readonly told: [string, string | undefined][];
	/** What the watch told of its reads failing and resuming, in order. */
	readonly readsTold: ("unread" | "resumed")[];
	readonly stopped: StopReason[];
	reads: number;
	/** How many stamps were taken. */
	stamped: number;
	/** What a read waits for before it answers, when set. */
	gate: Promise<void> | undefined;
};

/** What a shell read answers: `values`, files `files`, folders `folders`. */
const shell = (
	values: Record<string, string>,
	files: readonly string[] = ["/home/ann/.zshrc"],
	folders: readonly string[] = [],
): ShellRead => ({ kind: "shell", values: new Map(Object.entries(values)), files, folders });

/** What a registry read answers: `values`. */
const registry = (values: Record<string, string>): ShellRead => ({
	kind: "registry",
	values: new Map(Object.entries(values)),
});

let m: Machine;

beforeEach(() => {
	const machine: Machine = {
		answer: () => shell({}),
		stamps: new Map(),
		links: new Map(),
		missing: new Set(),
		failing: new Map(),
		folders: new Map(),
		files: new Map(),
		fileWatches: false,
		made: [],
		helpers: [],
		timers: [],
		log: [],
		told: [],
		readsTold: [],
		stopped: [],
		reads: 0,
		stamped: 0,
		gate: undefined,
		deps: {
			read: async () => {
				machine.reads++;
				await machine.gate;
				const answer = machine.answer();
				if (answer instanceof Error) throw answer;
				return answer;
			},
			watchFolder: (folder, onEvent) => {
				if (machine.missing.has(folder)) return { kind: "missing" };
				const code = machine.failing.get(folder);
				if (code !== undefined) return { kind: "failed", code };
				const watched = { onEvent, closed: false };
				machine.folders.set(folder, watched);
				machine.made.push(watched);
				return {
					kind: "watching",
					watch: {
						close: () => {
							watched.closed = true;
						},
					},
				};
			},
			watchFile: (file, onChange) => {
				if (!machine.fileWatches) return undefined;
				const watched = { onChange, closed: false };
				machine.files.set(file, watched);
				return {
					close: () => {
						watched.closed = true;
					},
				};
			},
			watchRegistry: (handlers) => {
				const helper = { handlers, stopped: false };
				machine.helpers.push(helper);
				return {
					stop: () => {
						helper.stopped = true;
					},
				};
			},
			stamp: async (path) => {
				machine.stamped++;
				const text = machine.stamps.get(path);
				// The stand-in's stamps are texts: each a file's content hash, none a missing path.
				return text === undefined || text === "" ? NO_STAMP : { kind: "file", size: 0, mtimeMs: 0, hash: text };
			},
			target: async (path) => machine.links.get(path) ?? path,
			timers: {
				setTimeout: (fn, ms) => {
					const timer = { fn, ms, cleared: false };
					machine.timers.push(timer);
					return timer;
				},
				clearTimeout: (handle) => {
					if (handle !== undefined) (handle as Timer).cleared = true;
				},
			},
			log: (line) => machine.log.push(line),
		},
	};
	m = machine;
});

/** Runs the pending settle timers. */
function settle(): void {
	for (const timer of m.timers.filter((one) => !one.cleared)) {
		timer.cleared = true;
		timer.fn();
	}
}

/** The live timers. */
const pending = () => m.timers.filter((timer) => !timer.cleared).length;

/** Lets the watch's promise chains run out (its reads, stamps and folder setup are the stand-in's, all immediate). */
async function drained(): Promise<void> {
	for (let turn = 0; turn < 20; turn++) await new Promise((resolve) => setImmediate(resolve));
}

/** A watch on the stand-in machine, recording what it tells. */
function watching(): EnvWatch {
	return new EnvWatch(m.deps, {
		changed: (name, value) => m.told.push([name, value]),
		unread: () => m.readsTold.push("unread"),
		resumed: () => m.readsTold.push("resumed"),
		stopped: (reason) => m.stopped.push(reason),
	});
}

/** The folders watched now (not closed). */
const open = () => [...m.folders].filter(([, { closed }]) => !closed).map(([folder]) => folder);

describe("reading", () => {
	it("tells every followed variable at the first read, a newly followed one read at once", async () => {
		m.answer = () => shell({ OPENAI_API_KEY: "sk-1" });
		const watch = watching();
		watch.follow(new Set(["OPENAI_API_KEY", "ANTHROPIC_API_KEY"]));
		await drained();
		assert.deepEqual(m.told, [
			["OPENAI_API_KEY", "sk-1"],
			["ANTHROPIC_API_KEY", undefined],
		]);
		watch.follow(new Set(["OPENAI_API_KEY", "ANTHROPIC_API_KEY", "GEMINI_API_KEY"]));
		await drained();
		assert.equal(m.reads, 3, "a new variable is read at once");
		assert.deepEqual(m.told.at(-1), ["GEMINI_API_KEY", undefined], "only the new one told");
		watch.follow(new Set(["OPENAI_API_KEY"]));
		await drained();
		assert.equal(m.reads, 3, "following fewer reads nothing");
		watch.close();
	});
});

describe("no clock", () => {
	it("has no interval anywhere in the plugin's code", async () => {
		const folder = join(import.meta.dirname, "..");
		const sources = (await readdir(folder)).filter((name) => /\.tsx?$/.test(name));
		assert.ok(sources.includes("env-watch.ts"));
		for (const name of sources) {
			assert.equal((await readFile(join(folder, name), "utf8")).includes("setInterval"), false, name);
		}
	});

	it("sets no timer, takes no stamp and reads nothing without an event", async () => {
		m.stamps.set("/home/ann/.zshrc", "1");
		const watch = watching();
		watch.follow(new Set(["OPENAI_API_KEY"]));
		await drained();
		const stamped = m.stamped;
		await drained();
		await drained();
		assert.equal(pending(), 0, "no timer");
		assert.equal(m.timers.length, 0, "none ever set");
		assert.equal(m.stamped, stamped, "no stamp taken");
		assert.equal(m.reads, 2, "the first read, then the one that verifies it");
		watch.close();
	});
});

describe("watching the startup files", () => {
	it("after a file's event and the settle time, compares and reads again, telling only what changed", async () => {
		m.answer = () => shell({ OPENAI_API_KEY: "sk-1", ANTHROPIC_API_KEY: "sk-a" });
		m.stamps.set("/home/ann/.zshrc", "1");
		const watch = watching();
		watch.follow(new Set(["OPENAI_API_KEY", "ANTHROPIC_API_KEY"]));
		await drained();
		m.told.length = 0;
		assert.ok(m.folders.has("/home/ann"), "the file's folder is watched");
		m.answer = () => shell({ OPENAI_API_KEY: "sk-2", ANTHROPIC_API_KEY: "sk-a" });
		m.stamps.set("/home/ann/.zshrc", "2");
		m.folders.get("/home/ann")?.onEvent({ kind: "change", name: ".zshrc" });
		m.folders.get("/home/ann")?.onEvent({ kind: "change", name: ".zshrc" });
		assert.equal(pending(), 1, "events wait for the settle time, as one");
		assert.equal(m.timers[0]?.ms, SETTLE_MS);
		assert.equal(m.reads, 2, "nothing read before it");
		settle();
		await drained();
		assert.equal(m.reads, 3, "read again: the file changed");
		assert.deepEqual(m.told, [["OPENAI_API_KEY", "sk-2"]], "only what changed");
		watch.close();
	});

	it("reads again when a file changed while the shell ran: it may have read the file before", async () => {
		m.stamps.set("/home/ann/.zshrc", "1");
		const watch = watching();
		watch.follow(new Set(["OPENAI_API_KEY"]));
		await drained();
		const gate = Promise.withResolvers<void>();
		m.gate = gate.promise;
		watch.follow(new Set(["OPENAI_API_KEY", "GEMINI_API_KEY"]));
		await drained();
		m.stamps.set("/home/ann/.zshrc", "2");
		m.gate = undefined;
		gate.resolve();
		await drained();
		assert.equal(m.reads, 4, "the read under the change, then one more");
		watch.close();
	});

	it("verifies a read of files watched for the first time: an edit between the shell's read and the first stamp is read", async () => {
		m.stamps.set("/home/ann/.zshrc", "1");
		let reads = 0;
		// The shell reads the file as it was; the edit lands before the watch's first stamp of it.
		m.answer = () => shell({ OPENAI_API_KEY: reads++ === 0 ? "sk-old" : "sk-new" });
		const gate = Promise.withResolvers<void>();
		m.gate = gate.promise;
		const watch = watching();
		watch.follow(new Set(["OPENAI_API_KEY"]));
		await drained();
		m.stamps.set("/home/ann/.zshrc", "2");
		m.gate = undefined;
		gate.resolve();
		await drained();
		assert.equal(m.reads, 2, "the first read, then the one that verifies it");
		assert.deepEqual(m.told.at(-1), ["OPENAI_API_KEY", "sk-new"], "the edit's value, not the stamp's stale read");
		watch.close();
	});

	it("reads again for an edit during the verifying read: a newly dirty file is never taken for the startup's own write", async () => {
		m.stamps.set("/home/ann/.zshrc", "1");
		let reads = 0;
		m.answer = () => shell({ OPENAI_API_KEY: reads++ < 2 ? "sk-old" : "sk-new" });
		const watch = watching();
		const gate = Promise.withResolvers<void>();
		// The first read runs; the verifying one waits while the person edits the file.
		const first = m.deps.read;
		let count = 0;
		(m.deps as { read: typeof first }).read = async (names) => {
			if (++count === 2) await gate.promise;
			return first(names);
		};
		watch.follow(new Set(["OPENAI_API_KEY"]));
		await drained();
		m.stamps.set("/home/ann/.zshrc", "2");
		gate.resolve();
		await drained();
		assert.equal(m.reads, 3, "the edit during the verifying read reads again");
		assert.deepEqual(m.told.at(-1), ["OPENAI_API_KEY", "sk-new"]);
		watch.close();
	});

	it("reads again for a file changed while the shell ran, not when it changed during the last read too: a startup writing its own file settles", async () => {
		m.stamps.set("/home/ann/.config/fish/fish_variables", "0");
		const fish = () => shell({ OPENAI_API_KEY: "sk-1" }, ["/home/ann/.config/fish/fish_variables"]);
		m.answer = () => {
			// fish's `set -U` in config.fish rewrites fish_variables at every start.
			m.stamps.set("/home/ann/.config/fish/fish_variables", String(m.reads));
			return fish();
		};
		const watch = watching();
		watch.follow(new Set(["OPENAI_API_KEY"]));
		await drained();
		assert.equal(m.reads, 3, "the first read, the one verifying it, one for the write seen then: no more");
		watch.follow(new Set(["OPENAI_API_KEY", "GEMINI_API_KEY"]));
		await drained();
		assert.equal(m.reads, 4, "the startup's own write again: no more");
		m.folders.get("/home/ann/.config/fish")?.onEvent({ kind: "change", name: "fish_variables" });
		settle();
		await drained();
		assert.equal(m.reads, 4, "the startup's own write, stamped after the last read, reads nothing");
		m.stamps.set("/home/ann/.config/fish/fish_variables", "edited");
		m.folders.get("/home/ann/.config/fish")?.onEvent({ kind: "change", name: "fish_variables" });
		settle();
		await drained();
		assert.equal(m.reads, 5, "a later change reads again; its own write again reads nothing more");
		watch.close();
	});

	it("reads nothing when the file's content is unchanged, and ignores another file of the folder", async () => {
		m.stamps.set("/home/ann/.zshrc", "1");
		const watch = watching();
		watch.follow(new Set(["OPENAI_API_KEY"]));
		await drained();
		m.folders.get("/home/ann")?.onEvent({ kind: "change", name: ".bash_history" });
		assert.equal(pending(), 0, "another file's event sets no timer");
		m.folders.get("/home/ann")?.onEvent({ kind: "change", name: ".zshrc" });
		settle();
		await drained();
		assert.equal(m.reads, 2, "the same stamp: no read");
		watch.close();
	});

	it("takes a history file's events, written after every command, by their name alone: no stamp, timer or read", async () => {
		const watch = watching();
		watch.follow(new Set(["OPENAI_API_KEY"]));
		await drained();
		const stamped = m.stamped;
		for (let command = 0; command < 100; command++) {
			m.folders.get("/home/ann")?.onEvent({ kind: "change", name: ".zsh_history" });
		}
		await drained();
		assert.equal(pending(), 0, "no settle timer");
		assert.equal(m.stamped, stamped, "no stamp taken");
		assert.equal(m.reads, 2, "no read");
		watch.close();
	});

	it("watches each file itself where the platform asks: a change drops its watch, the comparison starts it again", async () => {
		m.fileWatches = true;
		m.stamps.set("/home/ann/.zshrc", "1");
		const watch = watching();
		watch.follow(new Set(["OPENAI_API_KEY"]));
		await drained();
		const first = m.files.get("/home/ann/.zshrc");
		assert.ok(first !== undefined && !first.closed, "the file watched itself");
		const folder = m.folders.get("/home/ann");
		m.stamps.set("/home/ann/.zshrc", "2");
		first.onChange();
		assert.equal(first.closed, true, "its watch dropped: an editor's rename leaves it on the old file");
		assert.equal(pending(), 1, "a change settles as a folder's does");
		settle();
		await drained();
		assert.equal(m.reads, 3, "read again");
		const second = m.files.get("/home/ann/.zshrc");
		assert.ok(second !== undefined && second !== first && !second.closed, "watched again");
		assert.equal(m.folders.get("/home/ann"), folder, "the folder's watch kept");
		watch.close();
		assert.equal(second.closed, true, "closed with the watch");
	});

	it("keeps a folder's watch when a read names more of its files", async () => {
		const watch = watching();
		watch.follow(new Set(["OPENAI_API_KEY"]));
		await drained();
		const first = m.folders.get("/home/ann");
		m.answer = () => shell({}, ["/home/ann/.zshrc", "/home/ann/.zprofile"]);
		watch.follow(new Set(["OPENAI_API_KEY", "GEMINI_API_KEY"]));
		await drained();
		assert.equal(first?.closed, false, "no watch started again for another file of the folder");
		m.stamps.set("/home/ann/.zprofile", "1");
		first?.onEvent({ kind: "change", name: ".zprofile" });
		assert.equal(pending(), 1, "the new file's events count");
		watch.close();
	});

	it("watches a linked dotfile's target folder too", async () => {
		m.links.set("/home/ann/.zshrc", "/home/ann/dotfiles/zshrc");
		m.stamps.set("/home/ann/dotfiles/zshrc", "1");
		const watch = watching();
		watch.follow(new Set(["OPENAI_API_KEY"]));
		await drained();
		assert.ok(m.folders.has("/home/ann") && m.folders.has("/home/ann/dotfiles"));
		m.stamps.set("/home/ann/dotfiles/zshrc", "2");
		m.folders.get("/home/ann/dotfiles")?.onEvent({ kind: "change", name: "zshrc" });
		settle();
		await drained();
		assert.equal(m.reads, 3, "the target's change reads again");
		watch.close();
	});

	it("watches a missing folder through its nearest existing parent, and the folder itself once it is made", async () => {
		m.answer = () => shell({}, ["/home/ann/.config/fish/config.fish"]);
		m.missing.add("/home/ann/.config/fish");
		m.missing.add("/home/ann/.config");
		const watch = watching();
		watch.follow(new Set(["OPENAI_API_KEY"]));
		await drained();
		assert.deepEqual(open(), ["/home/ann"], "the nearest parent there");
		m.folders.get("/home/ann")?.onEvent({ kind: "change", name: ".zsh_history" });
		assert.equal(pending(), 0, "another entry of the parent: nothing");
		m.missing.delete("/home/ann/.config");
		m.missing.delete("/home/ann/.config/fish");
		m.folders.get("/home/ann")?.onEvent({ kind: "change", name: ".config" });
		settle();
		await drained();
		assert.deepEqual(open(), ["/home/ann/.config/fish"], "the folder made is watched, the parent no more");
		assert.equal(m.reads, 2, "no file yet: nothing read");
		m.stamps.set("/home/ann/.config/fish/config.fish", "1");
		m.folders.get("/home/ann/.config/fish")?.onEvent({ kind: "change", name: "config.fish" });
		settle();
		await drained();
		assert.equal(m.reads, 3, "the new file reads again");
		watch.close();
	});

	it("traces again when a watched folder went, then watches its nearest existing parent", async () => {
		m.answer = () => shell({}, ["/home/ann/.config/fish/config.fish"], ["/home/ann/.config/fish/conf.d"]);
		const watch = watching();
		watch.follow(new Set(["OPENAI_API_KEY"]));
		await drained();
		assert.deepEqual(open().toSorted(), ["/home/ann/.config/fish", "/home/ann/.config/fish/conf.d"]);
		m.missing.add("/home/ann/.config/fish/conf.d");
		m.folders.get("/home/ann/.config/fish/conf.d")?.onEvent({ kind: "gone" });
		settle();
		await drained();
		assert.equal(m.reads, 3, "traced again, though no stamp changed");
		assert.deepEqual(open(), ["/home/ann/.config/fish"], "the parent watches for it");
		assert.deepEqual(m.stopped, [], "a folder gone is no failure");
		watch.close();
	});
});

describe("a folder's watch failing", () => {
	it("starts over once when a watch breaks: every watch closed, the shell read again and everything watched anew", async () => {
		m.answer = () => shell({ OPENAI_API_KEY: "sk-1" });
		const watch = watching();
		watch.follow(new Set(["OPENAI_API_KEY"]));
		await drained();
		const first = m.folders.get("/home/ann");
		first?.onEvent({ kind: "failed", code: "EMFILE" });
		await drained();
		assert.equal(first?.closed, true, "the broken watch closed");
		assert.equal(m.reads, 4, "traced again, and verified: every file is watched anew");
		assert.notEqual(m.folders.get("/home/ann"), first, "watched anew");
		assert.deepEqual(open(), ["/home/ann"]);
		assert.deepEqual(m.stopped, [], "still following");
		assert.deepEqual(m.log, []);
		watch.close();
	});

	it("stops after a second failure: told once with the folder and code, one log line with no value", async () => {
		m.answer = () => shell({ OPENAI_API_KEY: "sk-secret" });
		const watch = watching();
		watch.follow(new Set(["OPENAI_API_KEY"]));
		await drained();
		m.failing.set("/home/ann", "ENOSPC");
		m.folders.get("/home/ann")?.onEvent({ kind: "failed", code: "ENOSPC" });
		await drained();
		assert.equal(m.reads, 3, "started over once");
		assert.deepEqual(m.stopped, [{ kind: "folder", folder: "/home/ann", code: "ENOSPC" }]);
		assert.deepEqual(m.log, [
			"shell-env: the watch of /home/ann failed (ENOSPC); changes of the followed variables are not picked up until the shell environment plugin starts again (a reload or the server's start)",
		]);
		assert.equal(m.log.join("\n").includes("sk-"), false, "no value logged");
		assert.deepEqual(open(), [], "nothing watched");
		watch.follow(new Set(["OPENAI_API_KEY", "GEMINI_API_KEY"]));
		await drained();
		assert.equal(m.reads, 3, "nothing read after");
		assert.equal(m.stopped.length, 1, "told once");
		watch.close();
	});

	it("starts over once when a watch can't start, then stops", async () => {
		m.failing.set("/home/ann", "EACCES");
		const watch = watching();
		watch.follow(new Set(["OPENAI_API_KEY"]));
		await drained();
		assert.equal(m.reads, 2, "the first read, then the start over's");
		assert.deepEqual(m.stopped, [{ kind: "folder", folder: "/home/ann", code: "EACCES" }]);
		assert.equal(m.log.length, 1);
		watch.close();
	});

	it("starts over once when the first read fails, then stops", async () => {
		m.answer = () => new Error("OPENAI_API_KEY=sk-in-an-error");
		const watch = watching();
		watch.follow(new Set(["OPENAI_API_KEY"]));
		await drained();
		assert.equal(m.reads, 2);
		assert.deepEqual(m.stopped, [{ kind: "unread" }]);
		assert.deepEqual(m.log, [
			"shell-env: the login shell could not be read; changes of the followed variables are not picked up until the shell environment plugin starts again (a reload or the server's start)",
		]);
		watch.close();
	});

	it("keeps following when a later read fails while watched, said once with a fixed text", async () => {
		m.stamps.set("/home/ann/.zshrc", "1");
		const watch = watching();
		watch.follow(new Set(["OPENAI_API_KEY"]));
		await drained();
		m.answer = () => new Error("OPENAI_API_KEY=sk-in-an-error");
		watch.follow(new Set(["OPENAI_API_KEY", "GEMINI_API_KEY"]));
		await drained();
		watch.follow(new Set(["OPENAI_API_KEY", "GEMINI_API_KEY", "XAI_API_KEY"]));
		await drained();
		assert.deepEqual(m.log, ["shell-env: the login shell could not be read"], "once, a fixed text");
		assert.deepEqual(m.readsTold, ["unread"], "told once");
		assert.deepEqual(m.stopped, []);
		assert.deepEqual(open(), ["/home/ann"], "still watched: a change reads again");
		watch.close();
	});

	it("tells every value again at the read that succeeds after a failed one, then that it resumed", async () => {
		m.stamps.set("/home/ann/.zshrc", "1");
		m.answer = () => shell({ OPENAI_API_KEY: "sk-1" });
		const watch = watching();
		watch.follow(new Set(["OPENAI_API_KEY", "GEMINI_API_KEY"]));
		await drained();
		assert.deepEqual(m.told, [
			["OPENAI_API_KEY", "sk-1"],
			["GEMINI_API_KEY", undefined],
		]);
		m.answer = () => new Error("unreadable");
		watch.follow(new Set(["OPENAI_API_KEY", "GEMINI_API_KEY", "XAI_API_KEY"]));
		await drained();
		assert.deepEqual(m.readsTold, ["unread"]);
		m.answer = () => shell({ OPENAI_API_KEY: "sk-1" });
		m.stamps.set("/home/ann/.zshrc", "2");
		m.folders.get("/home/ann")?.onEvent({ kind: "change", name: ".zshrc" });
		settle();
		await drained();
		assert.deepEqual(
			m.told.slice(2),
			[
				["OPENAI_API_KEY", "sk-1"],
				["GEMINI_API_KEY", undefined],
				["XAI_API_KEY", undefined],
			],
			"every value again, an unchanged one too",
		);
		assert.deepEqual(m.readsTold, ["unread", "resumed"]);
		watch.close();
	});

	it("stops at once for a shell that is not read", async () => {
		m.answer = () => ({ kind: "skipped", shell: "nu" });
		const watch = watching();
		watch.follow(new Set(["OPENAI_API_KEY"]));
		await drained();
		assert.equal(m.reads, 1);
		assert.deepEqual(m.stopped, [{ kind: "skipped", shell: "nu" }]);
		assert.deepEqual(m.log, [
			"shell-env: the login shell nu is not read; changes of the followed variables are not picked up until the shell environment plugin starts again (a reload or the server's start)",
		]);
		watch.close();
	});
});

describe("Windows' registry", () => {
	it("starts its helper after the first read, and reads once at each line it prints", async () => {
		m.answer = () => registry({ OPENAI_API_KEY: "sk-1" });
		const watch = watching();
		watch.follow(new Set(["OPENAI_API_KEY"]));
		await drained();
		assert.equal(m.helpers.length, 1, "one helper");
		assert.equal(m.folders.size, 0, "no folder watched");
		m.answer = () => registry({ OPENAI_API_KEY: "sk-2" });
		m.helpers[0]?.handlers.line();
		await drained();
		assert.equal(m.reads, 2, "one read for the line");
		assert.deepEqual(m.told, [
			["OPENAI_API_KEY", "sk-1"],
			["OPENAI_API_KEY", "sk-2"],
		]);
		assert.equal(m.helpers.length, 1, "the same helper");
		assert.equal(pending(), 0, "no timer");
		watch.close();
		assert.equal(m.helpers[0]?.stopped, true, "stopped with the watch");
	});

	it("starts the helper again once when it ends, then stops: told and logged with its code", async () => {
		m.answer = () => registry({ OPENAI_API_KEY: "sk-1" });
		const watch = watching();
		watch.follow(new Set(["OPENAI_API_KEY"]));
		await drained();
		m.helpers[0]?.handlers.end("exit 1");
		await drained();
		assert.equal(m.reads, 2, "read again");
		assert.equal(m.helpers.length, 2, "a new helper");
		assert.deepEqual(m.stopped, []);
		m.helpers[1]?.handlers.end("ENOENT");
		await drained();
		assert.equal(m.helpers.length, 2, "no third");
		assert.deepEqual(m.stopped, [{ kind: "registry", code: "ENOENT" }]);
		assert.deepEqual(m.log, [
			"shell-env: the registry's watch failed (ENOENT); changes of the followed variables are not picked up until the shell environment plugin starts again (a reload or the server's start)",
		]);
		m.helpers[1]?.handlers.line();
		await drained();
		assert.equal(m.reads, 2, "an ended helper's line reads nothing");
		watch.close();
	});
});

describe("closing", () => {
	it("ends the folder watches and the timer, and tells nothing of a read under way", async () => {
		m.stamps.set("/home/ann/.zshrc", "1");
		const watch = watching();
		watch.follow(new Set(["OPENAI_API_KEY"]));
		await drained();
		m.folders.get("/home/ann")?.onEvent({ kind: "change", name: ".zshrc" });
		const gate = Promise.withResolvers<void>();
		m.gate = gate.promise;
		m.answer = () => shell({ OPENAI_API_KEY: "sk-late", GEMINI_API_KEY: "sk-g" });
		watch.follow(new Set(["OPENAI_API_KEY", "GEMINI_API_KEY"]));
		await drained();
		assert.equal(m.reads, 3, "a read under way");
		watch.close();
		assert.ok(
			m.made.every(({ closed }) => closed),
			"every folder watch closed",
		);
		assert.equal(pending(), 0, "no timer left");
		m.told.length = 0;
		gate.resolve();
		await drained();
		assert.deepEqual(m.told, [], "nothing told after the close");
		assert.deepEqual(m.stopped, [], "a close is no failure");
	});
});

describe("a folder's watch on this machine", () => {
	let root: string;

	beforeEach(async () => {
		root = await mkdtemp(join(tmpdir(), "pi-roam-shell-env-watch-"));
	});

	afterEach(() => rm(root, { recursive: true, force: true }));

	/** Watches `folder` with the machine's watch: its start, what it told, and a wait for an event. */
	const watched = (folder: string) => {
		const events: FolderEvent[] = [];
		let wake = () => {};
		const start = systemWatchDeps().watchFolder(folder, (event) => {
			events.push(event);
			wake();
		});
		const next = async (done: (event: FolderEvent) => boolean): Promise<FolderEvent> => {
			for (;;) {
				const found = events.find(done);
				if (found !== undefined) return found;
				await new Promise<void>((resolve) => {
					wake = resolve;
				});
			}
		};
		return { start, events, next };
	};

	/**
	 * Waits until the folder's watch tells a change of a probe file, written again at each poll: on macOS a folder's
	 * watch (FSEvents) starts after `fs.watch` returned and misses what changes before; on Linux the first write tells.
	 */
	const live = (folder: string, events: readonly FolderEvent[]) => {
		let writes = 0;
		return eventually(
			async () => {
				await writeFile(join(folder, ".probe"), String(writes++));
				return events.some((event) => event.kind === "change" && event.name === ".probe");
			},
			(seen) => seen,
		);
	};

	it("tells an entry made by its name", async () => {
		const { start, events, next } = watched(root);
		assert.equal(start.kind, "watching");
		await live(root, events);
		await writeFile(join(root, ".zshrc"), "export A=1\n");
		assert.deepEqual(await next((event) => event.kind === "change" && event.name === ".zshrc"), {
			kind: "change",
			name: ".zshrc",
		});
		if (start.kind === "watching") start.watch.close();
	});

	it(
		"watches a file itself on macOS, telling a change written right after its watch started",
		{ skip: process.platform !== "darwin" },
		async () => {
			const file = join(root, ".zshrc");
			await writeFile(file, "export A=1\n");
			const changed = Promise.withResolvers<void>();
			const watch = systemWatchDeps().watchFile(file, () => changed.resolve());
			assert.ok(watch !== undefined, "a regular file is watched itself");
			await writeFile(file, "export A=2\n");
			await changed.promise;
			watch.close();
		},
	);

	it(
		"tells a file's replacement by an editor's rename through its own watch on macOS",
		{ skip: process.platform !== "darwin" },
		async () => {
			const file = join(root, ".zshrc");
			await writeFile(file, "export A=1\n");
			const changed = Promise.withResolvers<void>();
			const watch = systemWatchDeps().watchFile(file, () => changed.resolve());
			assert.ok(watch !== undefined);
			await writeFile(join(root, ".zshrc.tmp"), "export A=2\n");
			await rename(join(root, ".zshrc.tmp"), file);
			await changed.promise;
			watch.close();
		},
	);

	it("watches no file itself elsewhere, nor a folder or a missing file anywhere: the folder's watch tells them", async () => {
		await writeFile(join(root, ".zshrc"), "export A=1\n");
		const watch = systemWatchDeps().watchFile(join(root, ".zshrc"), () => {});
		assert.equal(watch !== undefined, process.platform === "darwin");
		watch?.close();
		assert.equal(
			systemWatchDeps().watchFile(root, () => {}),
			undefined,
		);
		assert.equal(
			systemWatchDeps().watchFile(join(root, "none"), () => {}),
			undefined,
		);
	});

	it(
		"stamps a pipe as nothing, never reading it: a read of one with no writer never ends",
		{ skip: process.platform === "win32" },
		async () => {
			const pipe = join(root, "fd");
			execFileSync("mkfifo", [pipe]);
			assert.deepEqual(await systemWatchDeps().stamp(pipe), NO_STAMP);
			await writeFile(join(root, ".zshrc"), "export A=1\n");
			const file = await systemWatchDeps().stamp(join(root, ".zshrc"));
			assert.ok(file.kind === "file" && file.size === 11, "a regular file is read");
		},
	);

	it(
		"stamps a path that became a pipe after its check as nothing: only the opened file's kind counts",
		{ skip: process.platform === "win32" },
		async (t) => {
			const pipe = join(root, "fd");
			execFileSync("mkfifo", [pipe]);
			await writeFile(join(root, ".zshrc"), "export A=1\n");
			const regular = await fs.stat(join(root, ".zshrc"));
			// The check sees a regular file: the path is replaced by a pipe right after it.
			t.mock.method(fs, "stat", async () => regular);
			syncBuiltinESMExports();
			try {
				assert.deepEqual(await systemWatchDeps().stamp(pipe), NO_STAMP);
			} finally {
				t.mock.restoreAll();
				syncBuiltinESMExports();
			}
		},
	);

	it("stamps a folder by its entries' names alone, reading nothing below it", async () => {
		const folder = join(root, "conf.d");
		await mkdir(join(folder, "sub"), { recursive: true });
		await writeFile(join(folder, "keys.fish"), "set -gx A 1\n");
		const stamp = await systemWatchDeps().stamp(folder);
		assert.deepEqual(stamp, { kind: "folder", entries: ["keys.fish", "sub"] });
		await writeFile(join(folder, "keys.fish"), "set -gx A 2\n");
		await writeFile(join(folder, "sub", "deep.fish"), "set -gx A 3\n");
		assert.ok(sameStamp(await systemWatchDeps().stamp(folder), stamp), "a snippet's content is its own file's stamp");
	});

	it("tells its folder made again at its path as gone: the watch is on the old one", async () => {
		const folder = join(root, "conf.d");
		await mkdir(folder);
		const { start, events, next } = watched(folder);
		assert.equal(start.kind, "watching");
		await live(folder, events);
		// Removed and made again in one turn: the watch's check finds a folder at the path, another one.
		rmSync(folder, { recursive: true });
		mkdirSync(folder);
		assert.deepEqual(await next((event) => event.kind !== "change"), { kind: "gone" });
	});

	it("hashes a file in chunks, none over 64 KiB: a large file never holds the event loop for its whole hash", async (t) => {
		const file = join(root, ".zshrc");
		const content = Buffer.alloc(3 * 1024 * 1024 + 5, 7);
		await writeFile(file, content);
		const create = crypto.createHash;
		let largest = 0;
		t.mock.method(crypto, "createHash", (algorithm: string) => {
			const hash = create(algorithm);
			const update = hash.update.bind(hash);
			hash.update = ((data: Buffer) => {
				largest = Math.max(largest, data.length);
				return update(data);
			}) as typeof hash.update;
			return hash;
		});
		syncBuiltinESMExports();
		try {
			const stamp = await systemWatchDeps().stamp(file);
			assert.ok(
				stamp.kind === "file" && stamp.hash === create("sha256").update(content).digest("hex"),
				"the whole hash",
			);
			assert.ok(largest > 0 && largest <= 64 * 1024, `chunks of at most 64 KiB, not ${largest}`);
		} finally {
			t.mock.restoreAll();
			syncBuiltinESMExports();
		}
	});

	it("compares stamps field by field, a folder's entries one by one: no names joined into one text", () => {
		assert.ok(sameStamp({ kind: "folder", entries: ["a", "b"] }, { kind: "folder", entries: ["a", "b"] }));
		assert.equal(sameStamp({ kind: "folder", entries: ["a\nb"] }, { kind: "folder", entries: ["a", "b"] }), false);
		const file = { kind: "file", size: 1, mtimeMs: 2, hash: "h" } as const;
		assert.equal(sameStamp(file, { ...file, mtimeMs: 3 }), false);
		assert.ok(sameStamp(NO_STAMP, { kind: "none" }) && !sameStamp(NO_STAMP, undefined));
	});

	/** Stands in for `fs.watch` during case `t`: each watch made, its listener and its emitter; none watches anything. */
	const fakeWatches = (t: TestContext) => {
		const made: {
			readonly listener: (event: string, name: string | null) => void;
			readonly emitter: EventEmitter;
		}[] = [];
		t.mock.method(
			fsSync,
			"watch",
			(_path: string, _options: unknown, listener: (e: string, n: string | null) => void) => {
				const emitter = Object.assign(new EventEmitter(), { close: () => {} });
				made.push({ listener, emitter });
				return emitter;
			},
		);
		syncBuiltinESMExports();
		t.after(() => {
			t.mock.restoreAll();
			syncBuiltinESMExports();
		});
		return made;
	};

	it("tells a folder its check can't stat (EACCES) as failed, never as a change", async (t) => {
		const folder = join(root, "conf.d");
		await mkdir(folder);
		const made = fakeWatches(t);
		const events: FolderEvent[] = [];
		const told = Promise.withResolvers<void>();
		const start = systemWatchDeps().watchFolder(folder, (event) => {
			events.push(event);
			told.resolve();
		});
		assert.equal(start.kind, "watching");
		t.mock.method(fs, "stat", async () => {
			throw Object.assign(new Error("EACCES: permission denied"), { code: "EACCES" });
		});
		syncBuiltinESMExports();
		// An event naming the folder itself that isn't its removal (a change of its own attributes) checks it.
		made[0]?.listener("change", "conf.d");
		await told.promise;
		assert.deepEqual(events, [{ kind: "failed", code: "EACCES" }]);
	});

	// ERNDL-1770: ext4 gives a folder made again at once the removed one's inode number, so the check took it for the
	// same folder and the watch stayed on the old one (in a batch of 8, 6 runs hung in "tells its folder made again").
	it(
		"tells its own rename on Linux as gone, also when the folder at its path has the same inode",
		{ skip: process.platform !== "linux" },
		async (t) => {
			const folder = join(root, "conf.d");
			await mkdir(folder);
			const made = fakeWatches(t);
			const events: FolderEvent[] = [];
			const told = Promise.withResolvers<void>();
			const start = systemWatchDeps().watchFolder(folder, (event) => {
				events.push(event);
				told.resolve();
			});
			assert.equal(start.kind, "watching");
			made[0]?.listener("rename", "conf.d");
			await told.promise;
			assert.deepEqual(events, [{ kind: "gone" }], "its own rename is its removal or move");
		},
	);

	it(
		"tells a file's watch ending on an error to its owner, which watches it again",
		{ skip: process.platform !== "darwin" },
		async (t) => {
			const file = join(root, ".zshrc");
			await writeFile(file, "export A=1\n");
			const made = fakeWatches(t);
			const told = Promise.withResolvers<void>();
			const watch = systemWatchDeps().watchFile(file, () => told.resolve());
			assert.ok(watch !== undefined);
			made[0]?.emitter.emit("error", Object.assign(new Error("gone"), { code: "ENOENT" }));
			await told.promise;
		},
	);

	it("says a missing folder is missing", () => {
		assert.deepEqual(watched(join(root, "none")).start, { kind: "missing" });
	});

	it("tells its folder removed as gone, no failure", async () => {
		const folder = join(root, "conf.d");
		await mkdir(folder);
		const { start, events, next } = watched(folder);
		assert.equal(start.kind, "watching");
		await live(folder, events);
		await rm(folder, { recursive: true });
		assert.deepEqual(await next((event) => event.kind !== "change"), { kind: "gone" });
	});
});
