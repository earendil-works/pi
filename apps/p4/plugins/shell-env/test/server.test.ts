// The shell environment on the server (`server.ts`): `ShellEnv` on a test host, its shell and watch stand-ins the
// test's, and followers a test plugin contributes, each naming its variables live. A read answers the values of the
// names set; a follower is told each of its variables at the first read and at a change, never another follower's; a
// follower starting on a variable already read is told at once; the watch follows the union of the followers' names,
// starts with the first and ends with the last, and with a reload; a follower whose plugin is gone is followed no more;
// one replaced by its plugin's reload is told every value again; a variable nobody follows is forgotten, so following
// it again waits for a fresh read; a read that failed while watched tells each follower its variables are not
// followed, a follower following meanwhile too (never a value read before), and the next good read tells every value
// again, then that they are followed; a watch that stopped tells each follower its variables are not followed, a
// follower following later or replaced by a reload too (never a value read before), and none starts again until a
// reload of the shell environment plugin, after which each is told it is followed. On this
// machine: a change to `/bin/sh`'s startup file reaches the follower through the real watch.

import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, contribute, defineFacet } from "@earendil-works/p4/v1";
import { type World, world } from "../../../test/things/world.ts";
import { eventually } from "../../../test/until.ts";
import { ShellEnv, ShellVariableFollowers } from "../contract.server.ts";
import { NO_STAMP, systemWatchDeps, type WatchDeps } from "../env-watch.ts";
import { type RunShell, runShell, type ShellRead, type ShellSetup } from "../login-shell-env.ts";
import type { RegistryHandlers } from "../registry-watch.ts";
import { serveShellEnv } from "../server.ts";
import { runCommand } from "./shell-command.ts";

/** The plugin's name, and the followers', as the world loads them (and reloads them). */
const NAME = "pi.shell-env";
const FOLLOWERS = "test-followers";

/** What the stand-in shell holds now. */
let held: Record<string, string>;
/** Whether the stand-in watch's reads fail now. */
let failing: boolean;
/** The stand-in watch's registry helpers, its watches made and closed (a helper stopped). */
let helpers: RegistryHandlers[];
let made: number;
let closed: number;
/** What each follower was told, in order. */
let told: [string, string, string | undefined][];
/** What each follower was told is not followed, in order. */
let notFollowed: [string, readonly string[]][];
/** A follower's next telling, when a case waits for one. */
let waiting: PromiseWithResolvers<void> | undefined;
let w: World | undefined;

beforeEach(() => {
	held = {};
	failing = false;
	helpers = [];
	made = 0;
	closed = 0;
	told = [];
	notFollowed = [];
	waiting = undefined;
	follow = new Map();
	followed = new Map();
	starts = 0;
});

afterEach(async () => {
	await w?.close(context);
	w = undefined;
});

/** A shell holding `held`, running the read's command. */
const run: RunShell = async (_file, args) => {
	await runCommand(args.at(-1) ?? "", held);
	return { code: 0, stdout: Buffer.from(""), stderr: Buffer.from("") };
};

const SETUP: ShellSetup = { platform: "darwin", shell: "/bin/zsh", home: "/Users/ann", env: {}, run };

/** A watch reading `held` as Windows' registry would: read again at each line of its helper (`helpers`). */
function standInDeps(): WatchDeps {
	made++;
	return {
		read: async (names): Promise<ShellRead> => {
			if (failing) throw new Error("unreadable");
			return { kind: "registry", values: new Map(Object.entries(held).filter(([name]) => names.has(name))) };
		},
		watchFolder: () => ({ kind: "watching", watch: { close: () => {} } }),
		watchFile: () => undefined,
		watchRegistry: (handlers) => {
			helpers.push(handlers);
			return {
				stop: () => {
					closed++;
				},
			};
		},
		stamp: async () => NO_STAMP,
		target: async (path) => path,
		timers: { setTimeout: () => undefined, clearTimeout: () => {} },
		log: () => {},
	};
}

/** The names each follower follows, set by the case (the latest facet's, after a reload of the followers). */
let follow: Map<string, (names: readonly string[]) => void>;
/** What each follower follows, kept across a reload of the followers' plugin; and how many entries were made. */
let followed: Map<string, readonly string[]>;
let starts: number;

/** Followers `followers`, each following the names the case sets (`follow`), recording what it is told. */
const followersPlugin = (followers: readonly string[]) => ({
	name: FOLLOWERS,
	facet: defineFacet((host) =>
		contribute(host, "test-followers.entries", (self) => {
			self.contribute(
				ShellVariableFollowers,
				followers.map((follower) => {
					// What it followed before a reload of its plugin, as a plugin's live names are again at its start.
					const names = self.writable<readonly string[]>(followed.get(follower) ?? []);
					follow.set(follower, (now) => {
						followed.set(follower, now);
						names.set(now);
					});
					starts++;
					return {
						follower,
						names,
						changed: async (name: string, value: string | undefined) => {
							told.push([follower, name, value]);
							waiting?.resolve();
						},
						notFollowed: async (names: readonly string[]) => {
							notFollowed.push([follower, names]);
							waiting?.resolve();
						},
					};
				}),
			);
			return {};
		}),
	),
});

/** A world with `ShellEnv` on `setup` and `deps`, and the followers `test.a` and `test.b`. */
async function shellWorld(setup: () => ShellSetup, deps: () => WatchDeps): Promise<World> {
	w = await world(context, [
		{ name: NAME, facet: defineFacet((host) => serveShellEnv(host, setup, deps)) },
		followersPlugin(["test.a", "test.b"]),
	]);
	return w;
}

/** Waits until a follower was told `count` values in all. */
async function toldCount(count: number): Promise<void> {
	await toldUntil(() => told.length >= count);
}

/** Waits until what the followers were told passes `done`. */
async function toldUntil(done: () => boolean): Promise<void> {
	while (!done()) {
		waiting = Promise.withResolvers<void>();
		await waiting.promise;
	}
}

/** Waits until the stand-in watch started `count` helpers in all. */
async function helperCount(count: number): Promise<void> {
	await eventually(
		async () => helpers.length,
		(now) => now >= count,
	);
}

describe("reading", () => {
	it("answers the values of the names set, from the shell", async () => {
		held = { OPENAI_API_KEY: "sk-1", OTHER: "x" };
		const shell = await (await shellWorld(() => SETUP, standInDeps)).host.get(ShellEnv, {}, context);
		assert.deepEqual(await shell.read({ names: ["OPENAI_API_KEY", "GEMINI_API_KEY"] }, context), {
			OPENAI_API_KEY: "sk-1",
		});
		assert.equal(made, 0, "a read follows nothing");
	});
});

/** Follower `follower` follows `names` now. */
const following = (follower: string, names: readonly string[]) => follow.get(follower)?.(names);

/** What the followers were told is not followed, leaving out the "none" each hears as it starts. */
const notFollowedSome = () => notFollowed.filter(([, names]) => names.length > 0);

/** Waits until `probe` passes. */
const until = (probe: () => boolean) =>
	eventually(
		async () => probe(),
		(done) => done,
	);

describe("following", () => {
	it("tells a follower its variables at the first read and at a change, never another follower's", async () => {
		held = { OPENAI_API_KEY: "sk-1", GEMINI_API_KEY: "g-1" };
		await (await shellWorld(() => SETUP, standInDeps)).host.get(ShellEnv, {}, context);
		following("test.a", ["OPENAI_API_KEY"]);
		await toldCount(1);
		assert.deepEqual(told, [["test.a", "OPENAI_API_KEY", "sk-1"]]);
		held = { OPENAI_API_KEY: "sk-2", GEMINI_API_KEY: "g-2" };
		await helperCount(1);
		for (const helper of helpers) helper.line();
		await toldCount(2);
		assert.deepEqual(told.at(-1), ["test.a", "OPENAI_API_KEY", "sk-2"], "the change, to its follower only");
	});

	it("tells a follower starting on a variable already read at once", async () => {
		held = { OPENAI_API_KEY: "sk-1" };
		await (await shellWorld(() => SETUP, standInDeps)).host.get(ShellEnv, {}, context);
		following("test.a", ["OPENAI_API_KEY"]);
		await toldCount(1);
		following("test.b", ["OPENAI_API_KEY"]);
		await toldCount(2);
		assert.deepEqual(told.at(-1), ["test.b", "OPENAI_API_KEY", "sk-1"]);
	});

	it("watches the union of the followers' names, from the first to the last, and ends the watch with a reload", async () => {
		const world = await shellWorld(() => SETUP, standInDeps);
		await world.host.get(ShellEnv, {}, context);
		following("test.a", ["OPENAI_API_KEY"]);
		following("test.b", ["OPENAI_API_KEY", "GEMINI_API_KEY"]);
		await helperCount(1);
		assert.equal(made, 1, "one watch for every follower");
		following("test.a", []);
		await until(() => notFollowed.length >= 2);
		assert.equal(closed, 0, "another follower still follows");
		following("test.b", []);
		await until(() => closed === 1);
		following("test.a", ["OPENAI_API_KEY"]);
		await helperCount(2);
		assert.equal(made, 2);
		await world.reload(NAME, context);
		assert.equal(closed, 2, "a reload ends it");
	});

	it("stops watching a follower's names once its plugin is gone, as when it follows none", async () => {
		const world = await shellWorld(() => SETUP, standInDeps);
		await world.host.get(ShellEnv, {}, context);
		following("test.a", ["OPENAI_API_KEY"]);
		await helperCount(1);
		await world.reload(
			FOLLOWERS,
			context,
			defineFacet(() => {}),
		);
		await until(() => closed === 1);
	});

	it("tells a follower replaced by its plugin's reload every value again, and the one it replaced nothing", async () => {
		held = { OPENAI_API_KEY: "sk-1" };
		const world = await shellWorld(() => SETUP, standInDeps);
		await world.host.get(ShellEnv, {}, context);
		following("test.a", ["OPENAI_API_KEY"]);
		await toldCount(1);
		const before = starts;
		await world.reload(FOLLOWERS, context);
		await until(() => starts > before);
		// The new entry follows the same name: no new name for the watch, yet it hears the value already read.
		await toldCount(2);
		assert.deepEqual(told.at(-1), ["test.a", "OPENAI_API_KEY", "sk-1"]);
		assert.equal(made, 1, "the watch went on");
	});

	it("forgets a variable no follower follows: following it again waits for a fresh read, never its old value", async () => {
		held = { OPENAI_API_KEY: "sk-1" };
		await (await shellWorld(() => SETUP, standInDeps)).host.get(ShellEnv, {}, context);
		following("test.a", ["OPENAI_API_KEY", "GEMINI_API_KEY"]);
		await toldCount(2);
		following("test.a", ["GEMINI_API_KEY"]);
		held = { OPENAI_API_KEY: "sk-2" };
		following("test.b", ["OPENAI_API_KEY"]);
		await toldUntil(() => told.some(([follower]) => follower === "test.b"));
		assert.deepEqual(
			told.filter(([follower]) => follower === "test.b"),
			[["test.b", "OPENAI_API_KEY", "sk-2"]],
			"the fresh read's value, never the forgotten one",
		);
	});
});

describe("a read that failed while watched", () => {
	it("tells each follower its variables are not followed, a follower following meanwhile no older value, and every value at the next good read", async () => {
		held = { OPENAI_API_KEY: "sk-1" };
		await (await shellWorld(() => SETUP, standInDeps)).host.get(ShellEnv, {}, context);
		following("test.a", ["OPENAI_API_KEY"]);
		await toldCount(1);
		failing = true;
		helpers[0]?.line();
		await toldUntil(() => notFollowedSome().length >= 1);
		assert.deepEqual(notFollowedSome(), [["test.a", ["OPENAI_API_KEY"]]]);
		following("test.b", ["OPENAI_API_KEY"]);
		await toldUntil(() => notFollowedSome().length >= 2);
		assert.deepEqual(
			notFollowedSome()[1],
			["test.b", ["OPENAI_API_KEY"]],
			"not followed, never the value read before",
		);
		assert.deepEqual(told, [["test.a", "OPENAI_API_KEY", "sk-1"]]);
		const before = notFollowed.length;
		failing = false;
		helpers[0]?.line();
		await toldCount(3);
		assert.deepEqual(told.slice(1).toSorted(), [
			["test.a", "OPENAI_API_KEY", "sk-1"],
			["test.b", "OPENAI_API_KEY", "sk-1"],
		]);
		await until(() => notFollowed.length >= before + 2);
		assert.deepEqual(
			notFollowed.slice(before).toSorted(),
			[
				["test.a", []],
				["test.b", []],
			],
			"then followed again",
		);
	});
});

describe("a watch that stopped", () => {
	it("tells a follower replaced by its plugin's reload that its variables are not followed, never the values read before", async () => {
		held = { OPENAI_API_KEY: "sk-1" };
		const world = await shellWorld(() => SETUP, standInDeps);
		await world.host.get(ShellEnv, {}, context);
		following("test.a", ["OPENAI_API_KEY"]);
		await toldCount(1);
		helpers[0]?.end("exit 1");
		await helperCount(2);
		helpers[1]?.end("exit 1");
		await toldUntil(() => notFollowedSome().length >= 1);
		const before = starts;
		await world.reload(FOLLOWERS, context);
		await until(() => starts > before);
		await toldUntil(() => notFollowedSome().length >= 3);
		assert.ok(
			notFollowedSome()
				.slice(1)
				.every(([follower, names]) => follower === "test.a" && names.join() === "OPENAI_API_KEY"),
		);
		assert.equal(told.length, 1, "no value replayed");
	});

	it("tells each follower its variables are not followed, a follower following later too, until a reload", async () => {
		const world = await shellWorld(() => SETUP, standInDeps);
		await world.host.get(ShellEnv, {}, context);
		following("test.a", ["OPENAI_API_KEY"]);
		await helperCount(1);
		helpers[0]?.end("exit 1");
		await helperCount(2);
		helpers[1]?.end("exit 1");
		await toldUntil(() => notFollowedSome().length >= 1);
		assert.deepEqual(notFollowedSome(), [["test.a", ["OPENAI_API_KEY"]]]);
		following("test.b", ["GEMINI_API_KEY"]);
		await toldUntil(() => notFollowedSome().length >= 2);
		assert.deepEqual(notFollowedSome()[1], ["test.b", ["GEMINI_API_KEY"]]);
		assert.equal(made, 1, "no watch starts again");
		const before = notFollowed.length;
		await world.reload(NAME, context);
		await helperCount(3);
		assert.equal(made, 2, "a reload tries again");
		assert.ok(
			notFollowed.slice(before).some(([follower, names]) => follower === "test.a" && names.length === 0),
			"told it is followed again",
		);
	});
});

describe("on this machine", { skip: process.platform === "win32" }, () => {
	let home: string;

	beforeEach(async () => {
		home = await mkdtemp(join(tmpdir(), "p4-shell-env-server-"));
	});

	afterEach(async () => {
		await rm(home, { recursive: true, force: true });
	});

	it("tells a follower when /bin/sh's startup file changes the variable", async () => {
		const profile = join(home, ".profile");
		await writeFile(profile, "export OPENAI_API_KEY=sk-first\n");
		const setup = (): ShellSetup => ({
			platform: process.platform,
			shell: "/bin/sh",
			home,
			env: { PATH: process.env.PATH, HOME: home },
			run: runShell,
		});
		await (await shellWorld(setup, () => systemWatchDeps(setup()))).host.get(ShellEnv, {}, context);
		following("test.a", ["OPENAI_API_KEY"]);
		await toldCount(1);
		assert.deepEqual(told, [["test.a", "OPENAI_API_KEY", "sk-first"]]);
		await writeFile(profile, "export OPENAI_API_KEY=sk-second\n");
		await toldCount(2);
		assert.deepEqual(told.at(-1), ["test.a", "OPENAI_API_KEY", "sk-second"]);
	});
});
