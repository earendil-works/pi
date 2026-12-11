// Following the variables of the logins made from them (`env-follow.ts`), the login shell and the providers plugin's
// `EnvLogins` stand-ins (`shell-stand-in.ts`; the logins' variables and the new keys they took, the test's): from its
// start it follows every variable a login follows; a refresh follows those of logins made since and hands each
// followed variable's last value again; a new value goes to `EnvLogins.keyChanged`; a variable no longer set changes
// nothing and is said once, no value in the log; variables the shell no longer follows go to `EnvLogins.notFollowed`,
// again at each refresh; a reload follows again.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet } from "@earendil-works/p4/v1";
import { EnvLogins } from "@earendil-works/p4/v1/server/providers";
import { type World, world } from "../../../test/things/world.ts";
import { eventually } from "../../../test/until.ts";
import { ENV_FOLLOWER, EnvFollow } from "../own.server.ts";
import loginImportServer from "../server.ts";
import { type ShellStandIn, shellStandIn } from "./shell-stand-in.ts";

/** The plugin's name, as the world loads it (and reloads it). */
const NAME = "pi.login-import";

let w: World;
let shell: ShellStandIn;
/** The variables the stand-in's logins follow, and each new key `keyChanged` was handed. */
let variables: string[];
let handed: { variable: string; key: string }[];
/** What `EnvLogins.notFollowed` was handed, each time. */
let notFollowed: (readonly string[])[];
let logged: string[];

/** The providers plugin's `EnvLogins`, a stand-in over `variables` and `handed`. */
const envLogins = {
	name: "test-env-logins",
	facet: defineFacet((host) => {
		host.serve(EnvLogins, () => ({
			variables: async () => [...variables],
			keyChanged: async (args) => {
				handed.push(args);
				return true;
			},
			notFollowed: async ({ variables }) => {
				notFollowed.push(variables);
				return null;
			},
		}));
	}),
};

beforeEach(async () => {
	shell = shellStandIn();
	shell.held.set("OPENAI_API_KEY", "sk-1");
	variables = ["OPENAI_API_KEY"];
	handed = [];
	notFollowed = [];
	logged = [];
	mock.method(console, "info", (line: string) => logged.push(line));
	w = await world(context, [shell.plugin, envLogins, { name: NAME, facet: loginImportServer }]);
});

afterEach(async () => {
	mock.restoreAll();
	await w.close(context);
});

/** Waits until the login import follows `names` in the login shell. */
const following = (names: readonly string[]) =>
	eventually(
		async () => shell.followed.get(ENV_FOLLOWER),
		(now) => now !== undefined && names.every((name) => now.includes(name)) && now.length === names.length,
	);

describe("following the logins' variables", () => {
	it("follows every variable a login follows from its start", async () => {
		await following(["OPENAI_API_KEY"]);
	});

	it("follows the variables of logins made since at a refresh, handing each one's last value again", async () => {
		await following(["OPENAI_API_KEY"]);
		await shell.set("OPENAI_API_KEY", "sk-2");
		variables = ["OPENAI_API_KEY", "GEMINI_API_KEY"];
		const before = handed.length;
		await (await w.host.get(EnvFollow, {}, context)).refresh({}, context);
		await following(["OPENAI_API_KEY", "GEMINI_API_KEY"]);
		assert.deepEqual(handed.slice(before), [{ variable: "OPENAI_API_KEY", key: "sk-2" }], "the last value again");
	});

	it("hands a new value to the logins following the variable", async () => {
		await following(["OPENAI_API_KEY"]);
		await shell.set("OPENAI_API_KEY", "sk-2");
		assert.deepEqual(handed.at(-1), { variable: "OPENAI_API_KEY", key: "sk-2" });
	});

	it("changes nothing for a variable no longer set, saying so once, never a value", async () => {
		await following(["OPENAI_API_KEY"]);
		const before = handed.length;
		await shell.set("OPENAI_API_KEY", undefined);
		await shell.set("OPENAI_API_KEY", undefined);
		assert.equal(handed.length, before, "no key handed");
		assert.equal(logged.filter((line) => line.includes("OPENAI_API_KEY is not set")).length, 1, "said once");
		assert.equal(logged.join("\n").includes("sk-"), false, "no value logged");
	});

	it("hands the variables the shell no longer follows to the logins, again at each refresh", async () => {
		await following(["OPENAI_API_KEY"]);
		await shell.stop();
		assert.deepEqual(notFollowed, [["OPENAI_API_KEY"]]);
		await (await w.host.get(EnvFollow, {}, context)).refresh({}, context);
		assert.deepEqual(notFollowed.at(-1), ["OPENAI_API_KEY"], "again: the logins' plugin keeps it in memory only");
	});

	it("follows again after a reload", async () => {
		await following(["OPENAI_API_KEY"]);
		variables = ["OPENAI_API_KEY", "XAI_API_KEY"];
		await w.reload(NAME, context);
		await following(["OPENAI_API_KEY", "XAI_API_KEY"]);
	});
});
