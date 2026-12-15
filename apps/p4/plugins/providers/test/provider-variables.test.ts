// The providers plugin following the variables its logins come from (`provider-variables.ts`), on its server with a stand-in
// API key provider and a stand-in shell environment plugin (`shell-stand-in.ts`): it follows exactly the variables of
// committed logins (from the commit, whoever made it; one a removal or a sign-in again leaves behind stops); a new
// value reaches every login following its variable and no other, and a login made later with a stale key; a variable
// followed again never gets a value read before; it follows again when the shell environment plugin reloads, and a
// reload of this plugin loses no value; a value that failed for a login is tried again after each wait while it is the
// latest (`handKey`, its waits stand-ins); a variable no longer set changes nothing, said once with no value; variables
// whose watch failed are not followed until a new shell environment object follows them.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { BACKGROUND_CONTEXT as context, type Reference, until } from "@earendil-works/p4/v1";
import { flowOf } from "@earendil-works/p4/v1/auth";
import { eventually } from "../../../test/until.ts";
import type { ProviderId } from "../contract.ts";
import { ModelProviderStore } from "../own.server.ts";
import { handKey, VARIABLES_FOLLOWER } from "../provider-variables.ts";
import { envWorld, Kind, TEST_ENV } from "./env-world.ts";
import { holdProviderSignIn, type ProvidersServer } from "./server-world.ts";
import { type ShellStandIn, shellStandIn } from "./shell-stand-in.ts";

let s: ProvidersServer;
let store: Reference<typeof ModelProviderStore>;
let shell: ShellStandIn;
/** A login of `key`, following `variable` (none: used as stored); its model provider. */
let login: (key: string, variable?: string) => Promise<ProviderId>;
let logged: string[];
let errors: string[];

beforeEach(async () => {
	logged = [];
	errors = [];
	mock.method(console, "info", (line: string) => logged.push(line));
	mock.method(console, "error", (line: string) => errors.push(line));
	shell = shellStandIn();
	shell.held.set("A_KEY", "sk-a");
	shell.held.set("B_KEY", "sk-b");
	const world = await envWorld([shell.plugin]);
	s = world.s;
	login = world.login;
	store = await s.host.get(ModelProviderStore, {}, context);
});

afterEach(async () => {
	await s.close();
	mock.restoreAll();
});

/** The API key model provider `provider` authorizes with now. */
const keyOf = async (provider: ProviderId) => (await store.authorize({ provider }, context)).auth.apiKey;

/** Waits until the providers plugin follows exactly `names` in the login shell (none: it follows nothing). */
const following = (names: readonly string[]) =>
	eventually(
		async () => shell.followed.get(VARIABLES_FOLLOWER) ?? [],
		(now) => now.length === names.length && names.every((name) => now.includes(name)),
	);

describe("the variables followed", () => {
	it("are exactly those of committed logins, from the commit on, whoever made them", async () => {
		await login("sk-a", "A_KEY");
		await following(["A_KEY"]);
		await login("typed");
		await login("sk-b", "B_KEY");
		await following(["A_KEY", "B_KEY"]);
	});

	it("lose a variable once its last login is removed or signed in again with a typed key", async () => {
		const a = await login("sk-a", "A_KEY");
		const b = await login("sk-b", "B_KEY");
		await following(["A_KEY", "B_KEY"]);
		await store.remove({ provider: a }, context);
		await following(["B_KEY"]);
		const again = await holdProviderSignIn(
			s.host,
			{ provider: b, providerType: TEST_ENV, flow: flowOf(Kind), credential: { type: "api_key", key: "typed" } },
			context,
		);
		await store.replace(again, context);
		await following([]);
	});

	it("are followed again when the shell environment plugin reloads: its new object follows nothing", async () => {
		const provider = await login("sk-a", "A_KEY");
		await following(["A_KEY"]);
		await s.w.reload("pi.shell-env", context);
		await following(["A_KEY"]);
		await shell.set("A_KEY", "sk-a-2");
		assert.equal(await keyOf(provider), "sk-a-2", "its changes reach the login again");
	});
});

describe("a new value", () => {
	it("reaches every login following its variable and no other", async () => {
		const first = await login("sk-a", "A_KEY");
		const second = await login("sk-a", "A_KEY");
		const other = await login("sk-b", "B_KEY");
		const typed = await login("typed");
		await following(["A_KEY", "B_KEY"]);
		await shell.set("A_KEY", "sk-a-2");
		assert.deepEqual(
			[await keyOf(first), await keyOf(second), await keyOf(other), await keyOf(typed)],
			["sk-a-2", "sk-a-2", "sk-b", "typed"],
		);
	});

	it("reaches a login made later with a stale key: the rows following a variable gained one", async () => {
		const first = await login("sk-a", "A_KEY");
		await following(["A_KEY"]);
		await shell.set("A_KEY", "sk-a-2");
		assert.equal(await keyOf(first), "sk-a-2");
		// Imported from a card that read the old value before the edit.
		const second = await login("sk-a", "A_KEY");
		await eventually(
			() => keyOf(second),
			(key) => key === "sk-a-2",
		);
	});

	it("is never replayed into a login of a variable followed again: following it again waits for a fresh read", async () => {
		const first = await login("sk-a", "A_KEY");
		await following(["A_KEY"]);
		await shell.set("A_KEY", "sk-a-2");
		await store.remove({ provider: first }, context);
		await following([]);
		// Unset meanwhile, while nobody follows it: the fresh read says so, and the new login keeps its own key.
		shell.held.delete("A_KEY");
		const second = await login("sk-own", "A_KEY");
		await following(["A_KEY"]);
		assert.equal(await keyOf(second), "sk-own");
	});

	it("comes again to the follower that replaced this one: a reload of the providers plugin loses no value", async () => {
		const provider = await login("sk-a", "A_KEY");
		await following(["A_KEY"]);
		// Changed while the old follower goes: the new one hears the value as it subscribes.
		shell.held.set("A_KEY", "sk-a-2");
		await s.w.reload("pi.providers", context);
		store = await s.host.get(ModelProviderStore, {}, context);
		await eventually(
			() => keyOf(provider),
			(key) => key === "sk-a-2",
		);
	});

	it("of a variable no longer set changes nothing, said once with no value", async () => {
		const provider = await login("sk-a", "A_KEY");
		await following(["A_KEY"]);
		await shell.set("A_KEY", undefined);
		await shell.set("A_KEY", undefined);
		assert.equal(await keyOf(provider), "sk-a");
		assert.equal(logged.filter((line) => line.includes("A_KEY is not set")).length, 1, "said once");
		assert.equal(logged.join("\n").includes("sk-"), false, "no value logged");
	});
});

describe("a value that failed for a login", () => {
	it("is tried again after each wait while it is the latest, and no more once a try took", async () => {
		const outcomes = [true, true, false];
		const waited: number[] = [];
		const took = await handKey(
			async () => ({ failed: outcomes.shift() ?? false }),
			() => true,
			[10, 20, 30],
			async (ms) => {
				waited.push(ms);
			},
		);
		assert.equal(took, true);
		assert.deepEqual(waited, [10, 20], "two waits: the third try took");
	});

	it("is tried no more once it is not the latest, nor after the last wait", async () => {
		let attempts = 0;
		let latest = true;
		const tookNot = await handKey(
			async () => {
				attempts++;
				return { failed: true };
			},
			() => latest,
			[10, 20],
			async () => {
				latest = false;
			},
		);
		assert.deepEqual([tookNot, attempts], [false, 1], "a newer value replaced it during the wait");
		attempts = 0;
		const never = await handKey(
			async () => {
				attempts++;
				return { failed: true };
			},
			() => true,
			[10, 20],
			async () => {},
		);
		assert.deepEqual([never, attempts], [false, 3], "the first try and one after each wait");
	});
});

describe("variables whose watch failed", () => {
	it("are not followed until a new shell environment object follows them", async () => {
		await login("sk-a", "A_KEY");
		await following(["A_KEY"]);
		await shell.stop();
		await until(store.notFollowed, (now) => now.includes("A_KEY"), context);
		await s.w.reload("pi.shell-env", context);
		await until(store.notFollowed, (now) => now.length === 0, context);
	});
});
