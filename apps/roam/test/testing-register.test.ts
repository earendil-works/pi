// `/v1/testing/register` (src/api/v1/testing-register.ts) on the Node this suite runs on (CI: the floor 26.15.1, the
// release pin too): child processes on a scratch project whose `node_modules` holds plugins shipped as source. An ESM
// `.ts` or `.mts` there loads with the hook and fails without it; a thrown error's stack and a refused `enum` name the
// source file and line; CommonJS TypeScript and files outside `node_modules` are left to Node. Which files the hook
// answered is seen by a probe hook registered after it (so it runs first and sees what the hook's `next` answered):
// the hook answers `module`, Node's own loader `module-typescript`.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

/** The hook's source in this checkout. */
const REGISTER = fileURLToPath(new URL("../src/api/v1/testing-register.ts", import.meta.url));

/** The scratch project: a plugin's repository with its dependencies installed. */
const FILES: Readonly<Record<string, string>> = {
	"package.json": '{ "name": "acme-votes", "type": "module" }\n',
	// Logs each TypeScript file of the project with its format as the loaders below the probe answered it.
	"probe.mjs": [
		'import { registerHooks } from "node:module";',
		'const root = new URL(".", import.meta.url).href;',
		"registerHooks({",
		"\tload: (url, context, next) => {",
		"\t\tconst loaded = next(url, context);",
		'\t\tif (url.startsWith(root) && /\\.[mc]?ts$/.test(url)) console.log("loaded " + url.slice(root.length) + " as " + loaded.format);',
		"\t\treturn loaded;",
		"\t},",
		"});",
		"",
	].join("\n"),
	"node_modules/@acme/polls/package.json": JSON.stringify({
		name: "@acme/polls",
		type: "module",
		exports: { "./contract": "./contract.ts", "./more": "./more.mts", "./fails": "./fails.ts" },
	}),
	"node_modules/@acme/polls/contract.ts": [
		'import { question } from "./question.ts";',
		"",
		"export type Poll = { readonly question: string };",
		"export const poll: Poll = { question: question() };",
		"",
	].join("\n"),
	"node_modules/@acme/polls/question.ts": 'export function question(): string {\n\treturn "Lunch?";\n}\n',
	"node_modules/@acme/polls/more.mts": "export const more: number = 2;\n",
	"node_modules/@acme/polls/fails.ts": [
		"type Why = string;",
		"export function fail(why: Why): never {",
		"\tthrow new Error(why);",
		"}",
		"",
	].join("\n"),
	"node_modules/@acme/enums/package.json": JSON.stringify({
		name: "@acme/enums",
		type: "module",
		exports: { ".": "./contract.ts" },
	}),
	"node_modules/@acme/enums/contract.ts": "export const one = 1;\nexport enum Color {\n\tRed,\n}\n",
	"node_modules/@acme/common/package.json": JSON.stringify({
		name: "@acme/common",
		type: "commonjs",
		exports: { ".": "./contract.ts", "./cts": "./other.cts" },
	}),
	"node_modules/@acme/common/contract.ts": "export const common: number = 3;\n",
	"node_modules/@acme/common/other.cts": "export const other: number = 4;\n",
	"test/votes.test.ts": [
		'import assert from "node:assert/strict";',
		'import { it } from "node:test";',
		'import { type Poll, poll } from "@acme/polls/contract";',
		'import { more } from "@acme/polls/more";',
		"",
		'it("reads another plugin\'s contract", () => {',
		"\tconst read: Poll = poll;",
		'\tassert.equal(read.question, "Lunch?");',
		"\tassert.equal(more, 2);",
		"});",
		"",
	].join("\n"),
	"fails.ts": 'import { fail } from "@acme/polls/fails";\n\nfail("broken poll");\n',
	"enums.ts": 'import { one } from "@acme/enums";\n\nconsole.log(one);\n',
	"common.ts": 'import { common } from "@acme/common";\n\nconsole.log(common);\n',
	"cts.ts": 'import { other } from "@acme/common/cts";\n\nconsole.log(other);\n',
	"local.ts": 'import { question } from "./local-question.ts";\n\nconsole.log(question());\n',
	"local-question.ts": 'export const question = (): string => "Local?";\n',
};

/** A child Node's exit code and output. */
type Ran = { readonly code: number; readonly stdout: string; readonly stderr: string };

/** Runs `node <args>` in `cwd` with the hook first (unless `hook` is false), the probe after it, a hard timeout. */
function node(cwd: string, args: readonly string[], hook = true): Promise<Ran> {
	const hooks = [...(hook ? ["--import", REGISTER] : []), "--import", "./probe.mjs"];
	return new Promise((done) => {
		execFile(
			process.execPath,
			["--disable-warning=ExperimentalWarning", ...hooks, ...args],
			{ cwd, timeout: 60_000, env: { ...process.env, NODE_TEST_CONTEXT: undefined, NODE_OPTIONS: undefined } },
			(error, stdout, stderr) => {
				const code = error === null ? 0 : typeof error.code === "number" ? error.code : -1;
				done({ code, stdout, stderr });
			},
		);
	});
}

/** The scratch project, written fresh; removed after the test. */
async function project(t: { after: (fn: () => Promise<void>) => void }): Promise<string> {
	const root = await mkdtemp(join(tmpdir(), "pi-roam-register-"));
	t.after(() => rm(root, { recursive: true, force: true }));
	for (const [path, text] of Object.entries(FILES)) {
		await mkdir(dirname(join(root, path)), { recursive: true });
		await writeFile(join(root, path), text);
	}
	return root;
}

describe("/v1/testing/register", () => {
	it("a test imports another plugin's ESM contract from node_modules: .ts with its own .ts import, and .mts", async (t) => {
		const root = await project(t);
		const ran = await node(root, ["--test", "--test-reporter=tap", "test/votes.test.ts"]);
		assert.equal(ran.code, 0, ran.stdout + ran.stderr);
		assert.match(ran.stdout, /# pass 1/);
		for (const file of ["contract.ts", "question.ts", "more.mts"])
			assert.match(
				ran.stdout,
				new RegExp(`loaded node_modules/@acme/polls/${file.replace(".", "\\.")} as module\\b`),
				file,
			);
		const without = await node(root, ["--test", "test/votes.test.ts"], false);
		assert.notEqual(without.code, 0);
		assert.match(without.stdout + without.stderr, /ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING/);
	});

	it("a thrown error's stack names the source file and line; a refused enum names its file and line", async (t) => {
		const root = await project(t);
		const thrown = await node(root, ["fails.ts"]);
		assert.notEqual(thrown.code, 0);
		assert.match(thrown.stderr, /broken poll/);
		assert.match(thrown.stderr, /node_modules\/@acme\/polls\/fails\.ts:3:/);
		const refused = await node(root, ["enums.ts"]);
		assert.notEqual(refused.code, 0);
		assert.match(refused.stderr, /ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX/);
		assert.match(refused.stderr, /node_modules\/@acme\/enums\/contract\.ts:2/);
	});

	it("CommonJS TypeScript goes to Node untouched: a .ts of a type: commonjs package and a .cts fail as Node fails them", async (t) => {
		const root = await project(t);
		for (const script of ["common.ts", "cts.ts"]) {
			const ran = await node(root, [script]);
			assert.notEqual(ran.code, 0, script);
			assert.match(ran.stderr, /ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING/, script);
			assert.doesNotMatch(ran.stdout, /node_modules\/\S+ as module\b/, script);
		}
	});

	it("a .ts outside node_modules goes to Node untouched", async (t) => {
		const root = await project(t);
		const ran = await node(root, ["local.ts"]);
		assert.equal(ran.code, 0, ran.stderr);
		assert.equal(
			ran.stdout,
			"loaded local.ts as module-typescript\nloaded local-question.ts as module-typescript\nLocal?\n",
		);
	});
});
