// The base's files (`src/files.ts`): which Pi a command line names and where it keeps its files by kind (each
// platform's folders, checked against the fixture shared with pi-env; `--dir` in one directory), the port a Pi takes at its first
// start, its directories and stores made private (also when they existed looser), what is refused as a Pi's directory
// (its parent included), whether a data directory is inside the Windows profile (warned about outside it), a config
// people edit, and data staged to replace a Pi's (taken at a start once complete, unmarked durably).
// `HOME` and the `XDG_*` variables are this file's own: the test runner gives every file a process.

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import {
	chmod,
	chown,
	type FileHandle,
	mkdir,
	mkdtemp,
	open,
	readdir,
	readFile,
	realpath,
	rename,
	rm,
	stat,
	symlink,
	writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import { completeStaged, stagedDir, unmarkStaged } from "@earendil-works/pi-roam/v1/server";
import { userPrivateGroup } from "../src/config/places.ts";
import {
	DEFAULT_PORT,
	dirsOf,
	existingDataDir,
	insideFolder,
	isPiName,
	keepPickedPort,
	openDataDir,
	openPiDirs,
	openPrivateStore,
	type PiDirs,
	pickedPort,
	piDirsOn,
	pis,
	pisDirsOn,
	takeStaged,
	undeclaredPort,
	writePrivate,
	XDG_VARIABLES,
} from "../src/files.ts";
import { MAX_SOCKET_PATH_BYTES } from "../src/local-socket.ts";
import { piDirsIn, pisDirsIn, temporaryHome, withoutXdg, written } from "./support.ts";

/** The user's private group here, if its primary group is one (`userPrivateGroup`). */
const PRIVATE_GROUP = await userPrivateGroup();

/** A folder of another user's (neither root's nor this user's) under `/var/lib`, if there is one. */
const OTHERS_FOLDER = await othersFolder("/var/lib");

async function othersFolder(parent: string): Promise<string | undefined> {
	for (const name of await readdir(parent).catch(() => [])) {
		const stats = await stat(join(parent, name)).catch(() => undefined);
		if (stats?.isDirectory() === true && stats.uid !== 0 && stats.uid !== process.getuid?.())
			return join(parent, name);
	}
	return undefined;
}

/** A group of the user's besides its primary one, if any: one others are in too. */
const SHARED_GROUP = process.getgroups?.().find((group) => group !== process.getgid?.());

let home: string;

before(async () => {
	home = await temporaryHome("pi-roam-files-");
	process.env.HOME = home;
	withoutXdg(process.env);
});

after(async () => {
	await rm(home, { recursive: true, force: true });
});

/** The permission bits of `path`. */
async function modeOf(path: string): Promise<number> {
	return (await stat(path)).mode & 0o777;
}

/** The XDG variables each set to a folder of their own under `root`. */
function xdgUnder(root: string): NodeJS.ProcessEnv {
	return Object.fromEntries(Object.values(XDG_VARIABLES).map((name) => [name, join(root, name.toLowerCase())]));
}

/** A case of the shared fixture (pi-env's `docs/platform-paths.json`): a platform, a home, an environment. */
type PathsCase = {
	readonly name: string;
	readonly platform: NodeJS.Platform;
	readonly home: string;
	readonly env: NodeJS.ProcessEnv;
	readonly pi: string;
	readonly expect: { readonly pis: string; readonly pi: PiDirs };
};

/** Where every Pi tool keeps its files, per platform: the cases Pi Roam and pi-env are both checked against. */
const PLATFORM_PATHS = JSON.parse(
	readFileSync(
		join(fileURLToPath(import.meta.resolve("@earendil-works/pi-env")), "..", "..", "docs", "platform-paths.json"),
		"utf8",
	),
) as { readonly cases: readonly PathsCase[] };

describe("a Pi's directories in the shared layout", () => {
	for (const { name, platform, env, home, pi, expect } of PLATFORM_PATHS.cases) {
		it(name, () => {
			assert.deepEqual(piDirsOn(platform, env, home, pi), expect.pi, name);
			assert.equal(pisDirsOn(platform, env, home).data, expect.pis, name);
		});
	}
});

/**
 * What an open of a Pi's directories refuses, each set up on the Pi `name`'s directories `dirs`: the error it names,
 * and what must be left as it was.
 */
const REFUSED: readonly {
	readonly what: string;
	readonly skip?: string | false;
	setUp(dirs: PiDirs): Promise<void>;
	readonly error: RegExp;
	left?(dirs: PiDirs): Promise<void>;
}[] = [
	{
		what: "a config others may write to",
		setUp: async (dirs) => {
			await mkdir(dirs.config, { recursive: true });
			await chmod(dirs.config, 0o777);
		},
		error: /holds what Pi Roam reads and runs: owned by uid \d+, mode 777: others may write it; chmod o-w it/,
		left: async (dirs) => assert.equal(await modeOf(dirs.config), 0o777, "the refused config is left as it was"),
	},
	{
		what: "a plugin root others may write to",
		setUp: async (dirs) => {
			await mkdir(join(dirs.config, "plugins"), { recursive: true });
			await chmod(join(dirs.config, "plugins"), 0o777);
		},
		error: /plugins holds what Pi Roam reads and runs: .*mode 777: others may write it/,
	},
	// Astra, review of the config paths: a refused family folder had the Pi's own config made and made private below it.
	{
		what: "a family folder others may write to, before anything is made or changed below it",
		setUp: async (dirs) => {
			await mkdir(dirname(dirs.plugins[1]!), { recursive: true });
			await chmod(dirname(dirs.plugins[1]!), 0o777);
		},
		error: /holds what Pi Roam reads and runs: owned by uid \d+, mode 777: others may write it; chmod o-w it/,
		left: async (dirs) =>
			assert.equal(existsSync(dirs.data), false, "nothing is made when the family folder is refused"),
	},
	{
		what: "the family folder's plugin root others may write to",
		setUp: async (dirs) => {
			const root = dirs.plugins[1]!;
			await mkdir(root, { recursive: true });
			await chmod(root, 0o777);
		},
		error: /plugins holds what Pi Roam reads and runs: .*mode 777: others may write it/,
	},
	// Astra, review of the platform paths: a plugin root linked to another user's folder passed.
	{
		what: "a plugin root of another user's (root's is fine: a folder Nix made)",
		skip: OTHERS_FOLDER === undefined && "no folder of another user's here",
		setUp: async (dirs) => {
			await mkdir(dirs.config, { recursive: true });
			await symlink(OTHERS_FOLDER!, join(dirs.config, "plugins"));
		},
		error: /holds what Pi Roam reads and runs: owned by uid \d+, mode \d+: not owned by uid/,
	},
	// Astra, review of the platform paths: a cache that was a link to another folder of the owner's, which others may
	// write to, had that folder emptied.
	{
		what: "a linked cache",
		setUp: async (dirs) => {
			const sibling = join(dirname(dirs.cache), "sibling");
			await written(join(sibling, "mine"), "mine");
			await chmod(sibling, 0o777);
			await symlink(sibling, dirs.cache);
		},
		error: /is a link to .*sibling, which others may write to/,
		left: async (dirs) =>
			assert.equal(
				await readFile(join(dirname(dirs.cache), "sibling", "mine"), "utf8"),
				"mine",
				"a linked cache's target is left as it was",
			),
	},
	// The config is the person's own: a parent others may change is the config reader's refusal (its walk judges it).
	...(["state", "cache"] as const).map((kind) => ({
		what: `the ${kind} directory in a parent other users may change`,
		setUp: async (dirs: PiDirs) => {
			await mkdir(dirname(dirs[kind]), { recursive: true });
			await chmod(dirname(dirs[kind]), 0o777);
		},
		error: /which other users may change/,
	})),
];

describe("a Pi's directories", () => {
	it("are the default Pi's and a named one's under this process's home", () => {
		assert.deepEqual(dirsOf({}), piDirsIn(home));
		assert.deepEqual(dirsOf({ pi: "work" }), piDirsIn(home, "work"));
	});

	it("are one directory with --dir: its config, plugins, data and log there, its cache in cache/", () => {
		const one = (dir: string) => ({
			config: dir,
			plugins: [join(dir, "plugins")],
			data: dir,
			state: dir,
			cache: join(dir, "cache"),
		});
		assert.deepEqual(dirsOf({ dir: "/somewhere/else" }), one("/somewhere/else"));
		assert.deepEqual(dirsOf({ dir: "relative" }), one(join(process.cwd(), "relative")));
	});

	it("follow this process's XDG variables where its platform reads them", () => {
		const env = xdgUnder(home);
		Object.assign(process.env, env);
		try {
			assert.deepEqual(dirsOf({}), piDirsOn(process.platform, env, home, "default"));
			const moved = dirsOf({}).data === join(env.XDG_DATA_HOME!, "pi", "pis", "default");
			assert.equal(moved, process.platform !== "darwin", "XDG_DATA_HOME moves the data except on macOS");
		} finally {
			withoutXdg(process.env);
		}
	});

	it("are made private at every open, each a real path, also when one existed looser; the config is left alone", async () => {
		const loose = dirsOf({ pi: "loose" });
		await mkdir(loose.config, { recursive: true, mode: 0o755 });
		await chmod(loose.config, 0o755);
		const opened = await openPiDirs(loose, loose.plugins);
		assert.deepEqual(opened, loose);
		for (const dir of [opened.data, opened.state, opened.cache]) assert.equal(await modeOf(dir), 0o700, dir);
		assert.equal(await modeOf(opened.config), 0o755, "Pi Roam never changes the config folder's mode");
	});

	it("never make the config folder: an absent one is fine", async () => {
		const dirs = dirsOf({ pi: "unmade" });
		const opened = await openPiDirs(dirs, dirs.plugins);
		assert.equal(opened.config, dirs.config, "the config stays the logical path");
		assert.equal(existsSync(dirs.config), false, "the config folder is not made");
	});

	it("take a config folder that is a link, as a logical path", async () => {
		const dirs = dirsOf({ pi: "linked" });
		const target = join(dirname(dirs.config), "elsewhere");
		await mkdir(target, { recursive: true, mode: 0o755 });
		await symlink(target, dirs.config);
		const opened = await openPiDirs(dirs, dirs.plugins);
		assert.equal(opened.config, dirs.config, "not made real");
	});

	// Review of the platform paths: with --dir the cache is <dir>/cache, a name the owner may use; all of it was removed.
	it("remove Pi Roam's own entries of a cache others may write to, and nothing else", async () => {
		const dirs = dirsOf({ pi: "cached" });
		for (const entry of ["workers", "v8"]) await written(join(dirs.cache, entry, "planted"), "planted");
		await written(join(dirs.cache, "mine"), "mine");
		await chmod(dirs.cache, 0o777);
		const opened = await openPiDirs(dirs, dirs.plugins);
		assert.deepEqual(await readdir(opened.cache), ["mine"], "only the code Pi Roam runs from there is removed");
		assert.equal(await modeOf(opened.cache), 0o700);
	});

	// Review of the platform paths: a umask of 002 (Ubuntu, Fedora) makes a cloned plugin root 0775, which was refused.
	it(
		"take a config and plugin root the user's private group may write to, left as they are",
		{ skip: PRIVATE_GROUP === undefined && "the user's primary group is not a group of its own here" },
		async () => {
			const dirs = dirsOf({ pi: "grouped" });
			await written(join(dirs.config, "plugins", "mine", "plugin.ts"), "");
			await written(join(dirs.cache, "workers", "kept"), "kept");
			for (const dir of [dirs.config, join(dirs.config, "plugins"), dirs.cache]) await chmod(dir, 0o775);
			const opened = await openPiDirs(dirs, dirs.plugins);
			assert.equal(await modeOf(opened.config), 0o775, "the config is left as it is");
			assert.equal(await modeOf(opened.cache), 0o700);
			assert.deepEqual(await readdir(join(opened.cache, "workers")), ["kept"], "a group's cache is kept");
		},
	);

	it(
		"refuse a config another group of the user's may write to",
		{ skip: SHARED_GROUP === undefined && "the user is in no group but its own" },
		async (t) => {
			const own = await temporaryHome("pi-roam-shared-group-");
			t.after(() => rm(own, { recursive: true, force: true }));
			const dirs = piDirsIn(own, "shared");
			await mkdir(dirs.config, { recursive: true });
			await chown(dirs.config, process.getuid!(), SHARED_GROUP!);
			await chmod(dirs.config, 0o775);
			await assert.rejects(
				openPiDirs(dirs, dirs.plugins),
				/holds what Pi Roam reads and runs: .*group \d+ may write it; chmod g-w it/,
				"a config another group may write is refused",
			);
		},
	);

	for (const [i, { what, skip, setUp, error, left }] of REFUSED.entries()) {
		it(`refuse ${what}`, { skip }, async (t) => {
			// A home of the case's own: a refused kind's parent made loose must not reach another case.
			const own = await temporaryHome(`pi-roam-refused-${i}-`);
			t.after(() => rm(own, { recursive: true, force: true }));
			const dirs = piDirsIn(own, "refused");
			await setUp(dirs);
			await assert.rejects(openPiDirs(dirs, dirs.plugins), error, `${what} is refused`);
			await left?.(dirs);
		});
	}

	it("check only the data directory's path for its sockets", async () => {
		const long = join(home, "l".repeat(MAX_SOCKET_PATH_BYTES));
		await openPiDirs({ ...dirsOf({ pi: "long" }), config: long, state: long, cache: long }, []);
	});
});

describe("a Pi", () => {
	it("is named by lower case letters, digits, - and _, at most 32, and never by a path", () => {
		for (const name of ["a", "work", "pi-2", "my_pi", "0", "a".repeat(32)]) assert.ok(isPiName(name), name);
		for (const name of ["", "A", "a b", "../x", "a/b", ".", "-a", "_a", "a".repeat(33), "ä"]) {
			assert.ok(!isPiName(name), name);
		}
	});

	it("are listed by name: the directories of the Pis' data folder that can name one, with their directories", async () => {
		const root = pisDirsIn(home).data;
		// The file vault's key folders live beside the data directories, named after them: never a Pi.
		for (const name of ["work", "b", "Not A Name", ".b.secrets-key-0"]) {
			await mkdir(join(root, name), { recursive: true });
		}
		await writeFile(join(root, "file"), "");
		const listed = (await pis()).filter(({ name }) => name === "b" || name === "work" || !isPiName(name));
		assert.deepEqual(listed, [
			{ name: "b", dirs: dirsOf({ pi: "b" }) },
			{ name: "work", dirs: dirsOf({ pi: "work" }) },
		]);
	});

	it("takes 8799 at its first start when it is the default one, else a free one, then keeps it in its data", async () => {
		const defaultDirs = await openPiDirs(dirsOf({}), []);
		const work = await openPiDirs(dirsOf({ pi: "work" }), []);
		assert.equal(DEFAULT_PORT, 8799);
		assert.deepEqual(await undeclaredPort(defaultDirs.data), { port: 8799, picked: false });
		assert.deepEqual(await undeclaredPort(work.data), { port: 0, picked: false });
		await keepPickedPort(work.data, 41_000);
		assert.deepEqual(JSON.parse(await readFile(join(work.data, "port.json"), "utf8")), { port: 41_000 });
		assert.equal(await pickedPort(work.data), 41_000);
		assert.deepEqual(await undeclaredPort(work.data), { port: 41_000, picked: true });
		assert.equal(existsSync(join(work.config, "pi.json")), false, "nothing is written into the config");
	});

	// Opus (N1) and Fable (S10), review round 2: with `HOME` reached through a link, the default Pi was not known
	// and took a free port at its first start, kept for ever.
	it("is the default one by its real path, also when HOME is a link", async () => {
		const linked = join(await realpath(await mkdtemp(join(tmpdir(), "pi-roam-link-"))), "home");
		await symlink(home, linked);
		process.env.HOME = linked;
		try {
			const dirs = await openPiDirs(dirsOf({}), []);
			assert.equal(dirs.data, piDirsIn(home).data);
			assert.deepEqual(await undeclaredPort(dirs.data), { port: DEFAULT_PORT, picked: false });
		} finally {
			process.env.HOME = home;
		}
	});

	it("refuses a picked port that is no port number", async () => {
		const dataDir = join(home, "picked");
		await mkdir(dataDir);
		for (const port of ["0", "65536", "1.5", '"80"', "null"]) {
			await writeFile(join(dataDir, "port.json"), `{ "port": ${port} }`);
			await assert.rejects(
				pickedPort(dataDir),
				/"port" must be a port number/,
				`a picked port of ${port} is refused`,
			);
		}
		await rm(join(dataDir, "port.json"));
		assert.equal(await pickedPort(dataDir), undefined);
	});
});

describe("a data directory", () => {
	// Opus (B1, M8) and Fable (B1), review round 2: nothing failed when the data directory was not made private, the
	// premise of the command's socket (D1).
	it("is made private at every open, also when it existed looser", async () => {
		const path = join(home, "loose");
		await mkdir(path, { mode: 0o755 });
		await chmod(path, 0o755);
		assert.equal(await openDataDir(path), path);
		assert.equal(await modeOf(path), 0o700);
		const fresh = await openDataDir(join(home, "fresh", "pi"));
		assert.equal(await modeOf(fresh), 0o700);
	});

	// Opus, review round 2 (B1, M10).
	it("refuses the home directory, a file system's root and another user's directory, also through a link", async () => {
		await assert.rejects(openDataDir(home), /must be a directory of Pi Roam's own/);
		await assert.rejects(openDataDir("/"), /must be a directory of Pi Roam's own/);
		const link = join(home, "home-link");
		await symlink(home, link);
		await assert.rejects(openDataDir(link), /must be a directory of Pi Roam's own/);
		if (process.getuid?.() !== 0) await assert.rejects(openDataDir("/usr"), /belongs to another user/);
	});

	// Sol, Astra, Opus and Fable, review round 2. Bound through a short link where there is a folder for one
	// (`test/local-socket.test.ts`).
	it(
		"refuses a path too long for its sockets where no short link can be made, naming the limit",
		{ skip: process.platform === "darwin" && "macOS binds any data directory's sockets through a short link" },
		async (t) => {
			const runtime = process.env.XDG_RUNTIME_DIR;
			delete process.env.XDG_RUNTIME_DIR;
			t.after(() => {
				if (runtime !== undefined) process.env.XDG_RUNTIME_DIR = runtime;
			});
			// `/supervisor.sock`, the longest socket, is 16 bytes: this directory's is one byte too long.
			const deep = join(home, "d".repeat(MAX_SOCKET_PATH_BYTES - home.length - 16));
			await assert.rejects(
				openDataDir(deep),
				new RegExp(`longer than the ${MAX_SOCKET_PATH_BYTES} this system allows`),
			);
		},
	);

	// Opus, review round 3 (N5): a `--dir` in a directory others may write to could be renamed away after the checks
	// and replaced by one of another user's, where the sockets would then be made.
	it("refuses a directory whose parent other users may change, unless its sticky bit is set", async () => {
		const parent = join(home, "shared");
		await mkdir(parent);
		await chmod(parent, 0o777);
		await assert.rejects(openDataDir(join(parent, "pi")), /which other users may change/);
		await chmod(parent, 0o1777);
		assert.equal(await openDataDir(join(parent, "pi")), join(parent, "pi"));
	});

	// Opus (N10) and Astra (S6), review round 2: `stop` and `status` asked the sockets of a directory they had not
	// checked, and signalled the pids its answers named.
	it("is inside the Windows profile only below it, whatever the letters' case", () => {
		const profile = "C:\\Users\\ann";
		assert.equal(insideFolder("C:\\Users\\ann\\AppData\\Local\\Pi\\pis\\default", profile), true);
		assert.equal(insideFolder("c:\\users\\ANN\\pi", profile), true, "Windows names files whatever their case");
		assert.equal(insideFolder(profile, profile), false, "the profile itself");
		assert.equal(insideFolder("C:\\Users\\anna\\pi", profile), false, "a sibling sharing its prefix");
		assert.equal(insideFolder("D:\\pi", profile), false, "another drive");
		assert.equal(insideFolder("C:\\Users\\ann\\..\\bob\\pi", profile), false, "out through ..");
	});

	it("is checked as an open checks it before a command asks its sockets; one that is not there is none", async () => {
		assert.equal(await existingDataDir(join(home, "missing")), undefined);
		const path = await openDataDir(join(home, "asked"));
		assert.equal(await existingDataDir(path), path);
		await chmod(path, 0o755);
		await assert.rejects(existingDataDir(path), /is not private \(mode 755/);
		await assert.rejects(existingDataDir(home), /must be a directory of Pi Roam's own/);
		if (process.getuid?.() !== 0) await assert.rejects(existingDataDir("/usr"), /belongs to another user/);
	});
});

describe("a store and a private file", () => {
	// Opus, review round 2 (B1, M9): nothing failed when a store was created readable by others.
	it("are private: a new store and its journal files 0600, an existing looser one made 0600", async () => {
		const dataDir = await openDataDir(join(home, "stores"));
		const file = join(dataDir, "store.sqlite");
		const store = await openPrivateStore(file, context);
		await store.close(context);
		assert.equal(await modeOf(file), 0o600);
		await chmod(file, 0o644);
		await writeFile(`${file}-wal`, "");
		await chmod(`${file}-wal`, 0o644);
		const again = await openPrivateStore(file, context);
		assert.deepEqual([await modeOf(file), await modeOf(`${file}-wal`)], [0o600, 0o600]);
		await again.close(context);
	});

	it("is written in one step with mode 0600, replacing what was there", async () => {
		const path = join(await openDataDir(join(home, "written")), "secret");
		await writeFile(path, "old", { mode: 0o644 });
		await writePrivate(path, "new");
		assert.deepEqual([await readFile(path, "utf8"), await modeOf(path)], ["new", 0o600]);
	});

	it("syncs the file, then its directory, so the new name survives a power loss (#12683)", async () => {
		const dir = await openDataDir(join(home, "synced"));
		const probe = await open(dir, "r");
		const prototype = Object.getPrototypeOf(probe) as FileHandle;
		await probe.close();
		const original = prototype.sync;
		const path = join(dir, "secret");
		await writeFile(path, "old");
		const kinds: string[] = [];
		prototype.sync = async function (this: FileHandle) {
			const directory = (await this.stat()).isDirectory();
			// The directory is synced once the rename put the new content in place.
			kinds.push(directory ? `directory: ${await readFile(path, "utf8")}` : "file");
			return Reflect.apply(original, this, []);
		};
		try {
			await writePrivate(path, "new");
		} finally {
			prototype.sync = original;
		}
		assert.deepEqual(kinds, ["file", "directory: new"]);
	});
});

describe("data staged to replace a Pi's", () => {
	it("is dropped at the next start while not marked complete, the data directory as it was", async () => {
		const dataDir = await piWithStore("cut-off");
		await stage(dataDir);
		await takeStaged(dataDir);
		const store = await serverStoreOf(dataDir);
		assert.equal(store, "fresh", "staging cut off takes nothing");
		assert.equal(existsSync(stagedDir(dataDir)), false, "staging cut off is dropped");
	});

	it("replaces the data directory's entries of its names once complete, the rest kept", async () => {
		const dataDir = await piWithStore("complete");
		await stage(dataDir);
		await completeStaged(dataDir);
		await takeStaged(dataDir);
		const store = await serverStoreOf(dataDir);
		assert.equal(store, "restored", "complete staging replaces the server store");
		assert.ok(existsSync(join(dataDir, "workers", "s1", "store.sqlite")), "complete staging brings the sessions");
		assert.equal(await readFile(join(dataDir, "pi.json"), "utf8"), "kept", "what is not staged stays");
		assert.equal(existsSync(stagedDir(dataDir)), false, "taken staging is gone");
	});

	it("finishes a swap a crash cut off: an entry moved already stays, the rest is taken", async () => {
		const dataDir = await piWithStore("crashed");
		await stage(dataDir);
		await completeStaged(dataDir);
		// The crash came after `server/` was taken: it is the restored one, and no longer staged.
		await rm(join(dataDir, "server"), { recursive: true });
		await rename(join(stagedDir(dataDir), "server"), join(dataDir, "server"));
		await takeStaged(dataDir);
		const store = await serverStoreOf(dataDir);
		assert.equal(store, "restored", "the entry moved before the crash stays");
		assert.ok(existsSync(join(dataDir, "workers", "s1", "store.sqlite")), "a swap cut off is finished");
		assert.equal(existsSync(stagedDir(dataDir)), false, "the finished swap's staging is gone");
	});

	it("is unmarked durably: the staging folder is flushed once its mark is gone, and a second unmark does nothing", async (t) => {
		// Astra's probe (Q6 r2): the mark's removal wasn't flushed, so a power loss could bring it back.
		const dataDir = await piWithStore("unmarked");
		await stage(dataDir);
		await completeStaged(dataDir);
		const staged = stagedDir(dataDir);
		const probe = await open(staged, "r");
		// Every file handle's class: the one `open` makes.
		const prototype = Object.getPrototypeOf(probe) as FileHandle;
		const { ino } = await probe.stat();
		await probe.close();
		const sync = prototype.sync;
		let flushed = false;
		t.mock.method(prototype, "sync", async function (this: FileHandle) {
			if ((await this.stat()).ino === ino && !existsSync(join(staged, ".complete"))) flushed = true;
			return sync.call(this);
		});
		await unmarkStaged(dataDir);
		assert.equal(existsSync(join(staged, ".complete")), false, "unmarked");
		assert.ok(flushed, "the staging folder flushed after the mark went");
		await unmarkStaged(dataDir);
		await takeStaged(dataDir);
		assert.equal(await serverStoreOf(dataDir), "fresh", "an unmarked staging is dropped at the next start");
	});

	it("takes nothing when nothing is staged", async () => {
		const dataDir = await piWithStore("nothing");
		await takeStaged(dataDir);
		const store = await serverStoreOf(dataDir);
		assert.equal(store, "fresh", "nothing staged changes nothing");
	});
});

/** A data directory `name` in the home with a server store (`fresh`), a config (`kept`) and nothing staged. */
async function piWithStore(name: string): Promise<string> {
	const dataDir = join(home, name);
	await mkdir(join(dataDir, "server"), { recursive: true });
	await writeFile(join(dataDir, "server", "store.sqlite"), "fresh");
	await writeFile(join(dataDir, "pi.json"), "kept");
	return dataDir;
}

/** Stages a restored Pi in `dataDir`, unmarked: a server store (`restored`) and one session's. */
async function stage(dataDir: string): Promise<void> {
	await mkdir(join(stagedDir(dataDir), "server"), { recursive: true });
	await writeFile(join(stagedDir(dataDir), "server", "store.sqlite"), "restored");
	await mkdir(join(stagedDir(dataDir), "workers", "s1"), { recursive: true });
	await writeFile(join(stagedDir(dataDir), "workers", "s1", "store.sqlite"), "session");
}

/** What the server store of `dataDir` holds; `missing` when there is none (a swap that took it away). */
function serverStoreOf(dataDir: string): Promise<string> {
	return readFile(join(dataDir, "server", "store.sqlite"), "utf8").catch(() => "missing");
}
