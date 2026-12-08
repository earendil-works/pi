// Reading a machine's logins (`sources.ts`) through a real `NodeExecutionEnv`, with a stand-in login shell (`$SHELL`:
// a script that sets the variables a profile would and runs what it is asked) and a temporary home: the environment's
// key as pi takes it, named by its variable; pi 1.0's API keys, never its subscriptions, `$PI_CODING_AGENT_DIR` before
// `~/.pi/agent`; an entry naming only environment variables, a missing file, a malformed one and a shell that fails
// giving nothing; never a key only the server's own process has; no proxy's bearer token taken for Anthropic's key. A
// Windows machine (a stand-in: PowerShell runs on Windows only) is asked through PowerShell, its paths its own.

import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BUILT_IN_PROVIDERS, BACKGROUND_CONTEXT as context, providerTypeOf } from "@earendil-works/p4/v1";
import { type ExecutionEnv, NodeExecutionEnv } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { readMachine } from "../sources.ts";

const MACHINE = ids.thing("this-device");
const PROVIDERS = BUILT_IN_PROVIDERS.filter(({ providerType }) =>
	["anthropic", "openai", "google"].includes(providerType),
).map(providerTypeOf);

let dir: string;
let home: string;
let shell: string | undefined;

beforeEach(async () => {
	dir = await mkdtemp(join(tmpdir(), "p4-login-import-"));
	home = join(dir, "home");
	await mkdir(join(home, ".pi", "agent"), { recursive: true });
	shell = process.env.SHELL;
});

afterEach(async () => {
	if (shell === undefined) delete process.env.SHELL;
	else process.env.SHELL = shell;
	await rm(dir, { recursive: true, force: true });
});

/**
 * Makes `$SHELL` a stand-in login shell running the script it is given with only `variables` (and `HOME`, `PATH`) in
 * its environment: the test runner's own (a developer's exported keys) never reaches it.
 */
async function loginShell(
	variables: Record<string, string>,
	body = 'exec env -i $VARS /bin/sh -c "$4"',
): Promise<void> {
	const vars = Object.entries({ HOME: home, PATH: "/usr/bin:/bin", ...variables })
		.map(([name, value]) => `${name}='${value}'`)
		.join(" ");
	const path = join(dir, "shell");
	// Called as `<shell> -l -i -c <script>`: the script is the fourth argument.
	await writeFile(path, `#!/bin/sh\n${body.replace("$VARS", vars)}\n`);
	await chmod(path, 0o755);
	process.env.SHELL = path;
}

/** Writes pi 1.0's `auth.json` under `agentDir` (default: the home's `~/.pi/agent`). */
async function authJson(entries: object, agentDir = join(home, ".pi", "agent")): Promise<void> {
	await mkdir(agentDir, { recursive: true });
	await writeFile(join(agentDir, "auth.json"), JSON.stringify(entries));
}

const read = () => readMachine(new NodeExecutionEnv({ cwd: dir }), "posix", MACHINE, PROVIDERS, context);

describe("a machine's environment", () => {
	it("gives each provider's key as pi takes it, named by its variable", async () => {
		await loginShell({ ANTHROPIC_API_KEY: "sk-ant-env-1234", UNRELATED_TOKEN: "nope" });
		const found = await read();
		assert.deepEqual(
			found,
			[
				{
					providerType: "anthropic",
					source: { kind: "env", machine: MACHINE, variable: "ANTHROPIC_API_KEY" },
					key: "sk-ant-env-1234",
				},
			],
			"the login shell's key, and nothing for variables of no provider",
		);
	});

	it("never takes a key, nor a variable, from the server's own environment", async () => {
		// The server's process has an OpenAI key and an Anthropic variable pi reads before ANTHROPIC_API_KEY; the shell
		// has only ANTHROPIC_API_KEY.
		await loginShell({ ANTHROPIC_API_KEY: "sk-ant-shell-1234" });
		const before = { openai: process.env.OPENAI_API_KEY, oauth: process.env.ANTHROPIC_OAUTH_TOKEN };
		process.env.OPENAI_API_KEY = "sk-server-own";
		process.env.ANTHROPIC_OAUTH_TOKEN = "server-own-token";
		try {
			assert.deepEqual(
				await read(),
				[
					{
						providerType: "anthropic",
						source: { kind: "env", machine: MACHINE, variable: "ANTHROPIC_API_KEY" },
						key: "sk-ant-shell-1234",
					},
				],
				"the shell's own key and variable only, nothing of the server's process",
			);
		} finally {
			for (const [name, value] of [
				["OPENAI_API_KEY", before.openai],
				["ANTHROPIC_OAUTH_TOKEN", before.oauth],
			] as const) {
				if (value === undefined) delete process.env[name];
				else process.env[name] = value;
			}
		}
	});

	it("takes no proxy's bearer token for Anthropic's API key, as pi does", async () => {
		await loginShell({ ANTHROPIC_AUTH_TOKEN: "proxy-bearer" });
		assert.deepEqual(await read(), [], "ANTHROPIC_AUTH_TOKEN alone gives no Anthropic key");
	});

	it("gives nothing when the login shell fails", async () => {
		await loginShell({ ANTHROPIC_API_KEY: "sk-ant-env-1234" }, "exit 1");
		assert.deepEqual(await read(), [], "a shell that fails gives no candidates");
	});
});

describe("pi 1.0's auth.json", () => {
	it("gives its API keys, never its subscriptions nor an entry naming only environment variables", async () => {
		await loginShell({});
		await authJson({
			openai: { type: "api_key", key: "sk-openai-5678" },
			anthropic: { type: "oauth", access: "access", refresh: "refresh-9999", expires: 1 },
			google: { type: "api_key", env: { GEMINI_API_KEY: "GEMINI_API_KEY" } },
			unknown: { type: "api_key", key: "sk-other" },
		});
		const found = await read();
		assert.deepEqual(
			found.map(({ providerType, key }) => ({ providerType, key })),
			[{ providerType: "openai", key: "sk-openai-5678" }],
			"pi's API keys of known providers only: no subscription",
		);
	});

	it("is read from $PI_CODING_AGENT_DIR when it is set", async () => {
		const moved = join(dir, "elsewhere");
		await loginShell({ PI_CODING_AGENT_DIR: moved });
		await authJson({ openai: { type: "api_key", key: "sk-moved-0000" } }, moved);
		assert.deepEqual(
			(await read()).map(({ key }) => key),
			["sk-moved-0000"],
			"the agent directory the shell names",
		);
	});

	it("takes $PI_CODING_AGENT_DIR as pi does: a leading ~ is the home, an empty value the default", async () => {
		await loginShell({ PI_CODING_AGENT_DIR: "~/elsewhere" });
		await authJson({ openai: { type: "api_key", key: "sk-tilde-0000" } }, join(home, "elsewhere"));
		assert.deepEqual(
			(await read()).map(({ key }) => key),
			["sk-tilde-0000"],
			"~ expanded to the shell's $HOME",
		);
		await loginShell({ PI_CODING_AGENT_DIR: "" });
		await authJson({ openai: { type: "api_key", key: "sk-default-0000" } });
		assert.deepEqual(
			(await read()).map(({ key }) => key),
			["sk-default-0000"],
			"empty: ~/.pi/agent",
		);
	});

	it("gives nothing for a missing file or a malformed one", async () => {
		await loginShell({});
		assert.deepEqual(await read(), [], "no auth.json");
		await writeFile(join(home, ".pi", "agent", "auth.json"), "{ not json");
		assert.deepEqual(await read(), [], "a malformed auth.json");
	});
});

/**
 * A stand-in Windows machine: PowerShell prints `variables` as the script does, and `files` are its files by path; the
 * paths it was asked for are kept in `asked`.
 */
function windows(variables: Record<string, string>, files: Record<string, string>) {
	const asked: string[] = [];
	const stand = {
		exec: async (
			command: string | readonly string[],
			options: { onOutput?: (...args: never[]) => void } | undefined,
		) => {
			assert.equal(command[0], "powershell.exe", "Windows asks PowerShell");
			const pairs = Object.entries(variables).map(([name, value]) => `${name}=${value}\0`);
			const print = options?.onOutput as
				| ((text: string, ctx: unknown, info: { stream: string }) => void)
				| undefined;
			print?.(`banner\u001eP4ENV\u001e${pairs.join("")}\u001eP4END\u001e`, context, { stream: "stdout" });
			return { ok: true, value: { exitCode: 0 } };
		},
		readTextFile: async (path: string) => {
			asked.push(path);
			const text = files[path];
			return text === undefined ? { ok: false, error: new Error("missing") } : { ok: true, value: text };
		},
	};
	// A stand-in: `readMachine` uses `exec` and `readTextFile` only.
	return { env: stand as unknown as ExecutionEnv, asked };
}

describe("a Windows machine", () => {
	const AUTH = JSON.stringify({ openai: { type: "api_key", key: "sk-win-pi-0000" } });

	it("gives the environment's keys and pi's, at %USERPROFILE%\\.pi\\agent", async () => {
		const machine = windows(
			{ USERPROFILE: "C:\\Users\\anna", ANTHROPIC_API_KEY: "sk-ant-win-1234" },
			{ "C:\\Users\\anna\\.pi\\agent\\auth.json": AUTH },
		);
		const found = await readMachine(machine.env, "windows", MACHINE, PROVIDERS, context);
		assert.deepEqual(
			found.map(({ providerType, key }) => [providerType, key]),
			[
				["anthropic", "sk-ant-win-1234"],
				["openai", "sk-win-pi-0000"],
			],
			"the environment's key, then pi's",
		);
		assert.deepEqual(machine.asked, ["C:\\Users\\anna\\.pi\\agent\\auth.json"], "the Windows path");
	});

	it("takes $PI_CODING_AGENT_DIR with ~\\ under %USERPROFILE%", async () => {
		const machine = windows(
			{ USERPROFILE: "C:\\Users\\anna", PI_CODING_AGENT_DIR: "~\\work-pi" },
			{ "C:\\Users\\anna\\work-pi\\auth.json": AUTH },
		);
		const found = await readMachine(machine.env, "windows", MACHINE, PROVIDERS, context);
		assert.deepEqual(
			found.map(({ key }) => key),
			["sk-win-pi-0000"],
			"the directory its variables name",
		);
	});
});
