// The shell environment on the server (`server.ts`): `ShellEnv` on a test host, its shell and watch stand-ins the
// test's, and followers a test plugin contributes. A read answers the values of the names set; a follower is told each
// of its variables at the first read and at a change, never another follower's; a follower starting on a variable
// already read is told at once; the watch starts with the first variable followed and ends with the last, and with a
// reload; a watch that stopped tells each follower its variables are not followed, and a follower following later too,
// and none starts again until a reload. On this machine: a change to `/bin/sh`'s startup file reaches the follower
// through the real watch.

import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet } from "@earendil-works/p4/v1";
import { type World, world } from "../../../test/things/world.ts";
import { eventually } from "../../../test/until.ts";
import { ShellEnv, ShellVariableFollowers } from "../contract.server.ts";
import { systemWatchDeps, type WatchDeps } from "../env-watch.ts";
import { type RunShell, runShell, type ShellRead, type ShellSetup } from "../login-shell-env.ts";
import type { RegistryHandlers } from "../registry-watch.ts";
import { serveShellEnv } from "../server.ts";

/** The plugin's name, as the world loads it (and reloads it). */
const NAME = "pi.shell-env";

/** What the stand-in shell holds now. */
let held: Record<string, string>;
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
	helpers = [];
	made = 0;
	closed = 0;
	told = [];
	notFollowed = [];
	waiting = undefined;
});

afterEach(async () => {
	await w?.close(context);
	w = undefined;
});

/** A shell that prints the marker then `held` as `env -0`. */
const run: RunShell = async (_file, args) => {
	const marker = /'(__pi_env_[^']+__)'/.exec(args.at(-1) ?? "")?.[1] ?? "";
	const env = Object.entries(held)
		.map(([name, value]) => `${name}=${value}\0`)
		.join("");
	return { code: 0, stdout: Buffer.from(`${marker}${env}`), stderr: Buffer.from(""), trace: Buffer.from("") };
};

const SETUP: ShellSetup = { platform: "darwin", shell: "/bin/zsh", home: "/Users/ann", env: {}, run };

/** A watch reading `held` as Windows' registry would: read again at each line of its helper (`helpers`). */
function standInDeps(): WatchDeps {
	made++;
	return {
		read: async (names): Promise<ShellRead> => ({
			kind: "registry",
			values: new Map(Object.entries(held).filter(([name]) => names.has(name))),
		}),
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
		stamp: async () => "",
		target: async (path) => path,
		timers: { setTimeout: () => undefined, clearTimeout: () => {} },
		log: () => {},
	};
}

/** Followers `followers`, each recording what it is told. */
const followersPlugin = (followers: readonly string[]) => ({
	name: "test-followers",
	facet: defineFacet((_host, self) => {
		self.contribute(
			ShellVariableFollowers,
			followers.map((follower) => ({
				follower,
				changed: async (name: string, value: string | undefined) => {
					told.push([follower, name, value]);
					waiting?.resolve();
				},
				notFollowed: async (names: readonly string[]) => {
					notFollowed.push([follower, names]);
					waiting?.resolve();
				},
			})),
		);
	}),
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

describe("following", () => {
	it("tells a follower its variables at the first read and at a change, never another follower's", async () => {
		held = { OPENAI_API_KEY: "sk-1", GEMINI_API_KEY: "g-1" };
		const shell = await (await shellWorld(() => SETUP, standInDeps)).host.get(ShellEnv, {}, context);
		await shell.follow({ follower: "test.a", names: ["OPENAI_API_KEY"] }, context);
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
		const shell = await (await shellWorld(() => SETUP, standInDeps)).host.get(ShellEnv, {}, context);
		await shell.follow({ follower: "test.a", names: ["OPENAI_API_KEY"] }, context);
		await toldCount(1);
		await shell.follow({ follower: "test.b", names: ["OPENAI_API_KEY"] }, context);
		await toldCount(2);
		assert.deepEqual(told.at(-1), ["test.b", "OPENAI_API_KEY", "sk-1"]);
	});

	it("watches from the first variable followed to the last, and ends the watch with a reload", async () => {
		const world = await shellWorld(() => SETUP, standInDeps);
		const shell = await world.host.get(ShellEnv, {}, context);
		await shell.follow({ follower: "test.a", names: ["OPENAI_API_KEY"] }, context);
		await shell.follow({ follower: "test.b", names: ["OPENAI_API_KEY", "GEMINI_API_KEY"] }, context);
		assert.equal(made, 1, "one watch for every follower");
		await helperCount(1);
		await shell.follow({ follower: "test.a", names: [] }, context);
		assert.equal(closed, 0, "another follower still follows");
		await shell.follow({ follower: "test.b", names: [] }, context);
		assert.equal(closed, 1, "the last variable unfollowed ends the watch");
		await shell.follow({ follower: "test.a", names: ["OPENAI_API_KEY"] }, context);
		assert.equal(made, 2);
		await helperCount(2);
		await world.reload(NAME, context);
		assert.equal(closed, 2, "a reload ends it");
	});
});

describe("a watch that stopped", () => {
	it("tells each follower its variables are not followed, a follower following later too, until a reload", async () => {
		const world = await shellWorld(() => SETUP, standInDeps);
		const shell = await world.host.get(ShellEnv, {}, context);
		await shell.follow({ follower: "test.a", names: ["OPENAI_API_KEY"] }, context);
		await helperCount(1);
		helpers[0]?.end("exit 1");
		await helperCount(2);
		helpers[1]?.end("exit 1");
		await toldUntil(() => notFollowed.length >= 1);
		assert.deepEqual(notFollowed, [["test.a", ["OPENAI_API_KEY"]]]);
		await shell.follow({ follower: "test.b", names: ["GEMINI_API_KEY"] }, context);
		await toldUntil(() => notFollowed.length >= 2);
		assert.deepEqual(notFollowed[1], ["test.b", ["GEMINI_API_KEY"]]);
		assert.equal(made, 1, "no watch starts again");
		await world.reload(NAME, context);
		const again = await world.host.get(ShellEnv, {}, context);
		await again.follow({ follower: "test.a", names: ["OPENAI_API_KEY"] }, context);
		assert.equal(made, 2, "a reload tries again");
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
		const shell = await (await shellWorld(setup, () => systemWatchDeps(setup()))).host.get(ShellEnv, {}, context);
		await shell.follow({ follower: "test.a", names: ["OPENAI_API_KEY"] }, context);
		await toldCount(1);
		assert.deepEqual(told, [["test.a", "OPENAI_API_KEY", "sk-first"]]);
		await writeFile(profile, "export OPENAI_API_KEY=sk-second\n");
		await toldCount(2);
		assert.deepEqual(told.at(-1), ["test.a", "OPENAI_API_KEY", "sk-second"]);
	});
});
