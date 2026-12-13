// The providers plugin following the variables its logins come from (`env-follow.ts`), on its server with a stand-in
// API key provider and a stand-in shell environment plugin (`shell-stand-in.ts`): it follows exactly the variables of
// committed logins (from the commit, whoever made it; one a removal or a sign-in again leaves behind stops); a new
// value reaches every login following its variable and no other; it follows again when the shell environment plugin
// reloads; a value that failed for a login (its vault key unreadable once) is tried again; a variable no longer set
// changes nothing, said once with no value; variables whose watch failed are not followed until a new shell
// environment object follows them.

import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type Provider,
	type Reference,
	until,
} from "@earendil-works/p4/v1";
import { flowOf } from "@earendil-works/p4/v1/auth";
import { fauxProvider } from "@earendil-works/p4/v1/worker";
import { eventually } from "../../../test/until.ts";
import { LoginSourceInfo, ModelProviderInput, ModelProviderV1, type ProviderId } from "../contract.ts";
import { ENV_FOLLOWER } from "../env-follow.ts";
import { serveBuiltInKind } from "../model-provider.ts";
import { ModelProviderStore } from "../own.server.ts";
import { providersPlugin } from "../plugin.ts";
import { own } from "./own-ids.ts";
import { holdProviderSignIn, type ProvidersServer, providersServer } from "./server-world.ts";
import { type ShellStandIn, shellStandIn } from "./shell-stand-in.ts";

const TEST_ENV = own.providerType("test-env");

const Kind = providersPlugin
	.thing("test-env", {
		implements: ModelProviderV1,
		version: 1,
		make: { atLeast: "editor", for: "people" },
		ticks: {},
		input: ModelProviderInput,
	})
	.evolve((e) => e.addState("source", LoginSourceInfo));

/** A provider signing in with an API key only. */
function apiKeyProvider(): Provider {
	const faux = fauxProvider({ provider: "test-env", models: [{ id: "small" }] });
	return {
		...faux.provider,
		auth: {
			apiKey: {
				name: "Test API key",
				login: async () => ({ type: "api_key", key: "typed" }),
				resolve: async ({ credential }) =>
					credential?.type === "api_key" ? { auth: { apiKey: credential.key } } : undefined,
			},
		},
	};
}

let s: ProvidersServer;
let store: Reference<typeof ModelProviderStore>;
let shell: ShellStandIn;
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
	const provider = apiKeyProvider();
	s = await providersServer(
		[{ flow: flowOf(Kind), provider }],
		[
			shell.plugin,
			{
				name: "test-env-kind",
				facet: defineFacet((host) =>
					serveBuiltInKind(host, Kind, {
						providerType: TEST_ENV,
						name: provider.name,
						load: async () => provider,
					}),
				),
			},
		],
	);
	store = await s.host.get(ModelProviderStore, {}, context);
});

afterEach(async () => {
	await s.close();
	mock.restoreAll();
});

/** A login of `key`, following `variable` (none: used as stored), made as server code makes one; its model provider. */
async function login(key: string, variable?: string): Promise<ProviderId> {
	const provider = await s.thing();
	const source = variable === undefined ? undefined : ({ kind: "env", variable } as const);
	const signIn = await holdProviderSignIn(
		s.host,
		{ provider, providerType: TEST_ENV, flow: flowOf(Kind), credential: { type: "api_key", key }, source },
		context,
	);
	await store.create(signIn, context);
	return provider;
}

/** The API key model provider `provider` authorizes with now. */
const keyOf = async (provider: ProviderId) => (await store.authorize({ provider }, context)).auth.apiKey;

/** Waits until the providers plugin follows exactly `names` in the login shell (none: it follows nothing). */
const following = (names: readonly string[]) =>
	eventually(
		async () => shell.followed.get(ENV_FOLLOWER) ?? [],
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

	it("that failed for a login is tried again: the vault's key unreadable once", async () => {
		const provider = await login("sk-a", "A_KEY");
		await following(["A_KEY"]);
		const open = fs.open;
		let refused = 0;
		mock.method(fs, "open", async (...args: Parameters<typeof open>) => {
			if (refused === 0 && String(args[0]).includes(".secrets-key-")) {
				refused++;
				throw Object.assign(new Error("EACCES: permission denied"), { code: "EACCES" });
			}
			return open(...args);
		});
		syncBuiltinESMExports();
		try {
			void shell.set("A_KEY", "sk-a-2");
			await eventually(
				async () => errors,
				(lines) => lines.some((line) => line.includes("its key from A_KEY was not replaced")),
			);
			await eventually(
				() => keyOf(provider),
				(key) => key === "sk-a-2",
			);
		} finally {
			mock.restoreAll();
			syncBuiltinESMExports();
		}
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
