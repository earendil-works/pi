// `p4 plugin install|remove|update|retry|check-updates|sources` (`src/source-command.ts`) over a stand-in Pi socket:
// an install asks with its preview first and installs the looked-up ticket on a yes; `--yes` installs the source at
// once, a relative folder from the working folder; without a terminal and without `--yes` it is refused; a stopped Pi
// says how else to add a source; a change exits 1 when its answer failed; the rows print each source's version and
// state, or the answer's JSON.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { JsonValue } from "@earendil-works/p4/v1";
import type { Reply, ServerAnswer, ServerRequest } from "../src/local-socket.ts";
import { changeCommand, installCommand, rowsCommand, type SourcePi } from "../src/source-command.ts";

/** A stand-in Pi answering each command by name; every request asked, and every question put. */
function standIn(answers: Readonly<Record<string, JsonValue>>, fields: Partial<SourcePi> = {}) {
	const asked: ServerRequest[] = [];
	const questions: string[] = [];
	const pi: SourcePi = {
		dataDir: "/data",
		ask: async (_dataDir, request): Promise<Reply<ServerAnswer>> => {
			asked.push(request);
			const name = request.kind === "command" ? request.name : "";
			const value = answers[name];
			return {
				kind: "answered",
				answer: value === undefined ? { kind: "unknown", name } : { kind: "answer", value },
			};
		},
		interactive: true,
		confirm: async (question) => {
			questions.push(question);
			return true;
		},
		cwd: "/home/ana/code",
		...fields,
	};
	return { pi, asked, questions };
}

const PREVIEW = {
	kind: "ready",
	ticket: "t1",
	source: "npm:@acme/polls",
	label: "npm:@acme/polls",
	artifact: { kind: "npm", name: "@acme/polls", version: "1.2.0" },
	pinned: false,
	plugins: [
		{
			name: "acme.polls",
			title: "Polls",
			description: "Collaborative polls.",
			version: "1.2.0",
			requires: [{ name: "pi.files", state: "on" }],
		},
	],
	offered: [],
	warnings: [],
};

const INSTALLED = { kind: "installed", lines: ["installed npm:@acme/polls 1.2.0"], failed: false };

describe("p4 plugin install", () => {
	it("asks with the preview, then installs the looked-up ticket", async () => {
		const { pi, asked, questions } = standIn({ "plugin-look-up": PREVIEW, "plugin-install": INSTALLED });
		const run = await installCommand("npm:@acme/polls", false, pi);
		assert.deepEqual(run, { output: "installed npm:@acme/polls 1.2.0\n", code: 0 });
		assert.deepEqual(questions, ["Install? [y/N] "]);
		assert.deepEqual(
			asked.map((request) => (request.kind === "command" ? [request.name, request.args] : [])),
			[
				["plugin-look-up", { source: "npm:@acme/polls", base: "/home/ana/code" }],
				["plugin-install", { kind: "ticket", ticket: "t1", turnOn: [] }],
			],
		);
	});

	it("installs nothing on a no, exiting 1", async () => {
		const { pi, asked } = standIn({ "plugin-look-up": PREVIEW }, { confirm: async () => false });
		assert.deepEqual(await installCommand("npm:@acme/polls", false, pi), { output: "not installed\n", code: 1 });
		assert.equal(asked.length, 1);
	});

	it("installs at once with --yes, a relative folder from the working folder", async () => {
		const { pi, asked, questions } = standIn({ "plugin-install": INSTALLED });
		assert.equal((await installCommand("./mine", true, pi)).code, 0);
		assert.deepEqual(questions, []);
		assert.deepEqual(asked, [
			{
				kind: "command",
				name: "plugin-install",
				args: { kind: "source", source: "./mine", base: "/home/ana/code", turnOn: [] },
			},
		]);
	});

	it("is refused without a terminal and without --yes, and on a stopped Pi", async () => {
		const quiet = standIn({}, { interactive: false });
		assert.deepEqual(await installCommand("npm:@acme/polls", false, quiet.pi), {
			output: "p4: not interactive: add --yes\n",
			code: 1,
		});
		assert.deepEqual(quiet.asked, []);
		const stopped = standIn({}, { dataDir: undefined });
		assert.deepEqual(await installCommand("npm:@acme/polls", true, stopped.pi), {
			output: "p4: not running: start it, or list the source in pi.json's plugins.sources\n",
			code: 1,
		});
	});
});

describe("p4 plugin remove, update, retry", () => {
	it("prints the change's lines and exits 1 when it failed", async () => {
		const failedChange = { kind: "changed", lines: ["pending npm:@acme/polls: restart"], failed: true };
		const { pi, asked } = standIn({ "plugin-remove": failedChange, "plugin-update": { lines: [], failed: false } });
		assert.deepEqual(await changeCommand("plugin-remove", "npm:@acme/polls", pi), {
			output: "pending npm:@acme/polls: restart\n",
			code: 1,
		});
		assert.deepEqual(await changeCommand("plugin-update", undefined, pi), { output: "", code: 0 });
		assert.deepEqual(
			asked.map((request) => (request.kind === "command" ? request.args : undefined)),
			[{ source: "npm:@acme/polls" }, {}],
		);
	});
});

describe("p4 plugin check-updates and sources", () => {
	const rows: JsonValue = {
		v: 1,
		sources: [
			{
				source: "npm:@acme/polls",
				label: "npm:@acme/polls",
				pinned: false,
				running: { kind: "npm", name: "@acme/polls", version: "1.2.0" },
				state: { kind: "ready" },
				update: {
					checkedAt: 1,
					result: {
						kind: "available",
						to: { kind: "npm", name: "@acme/polls", version: "1.3.0" },
						blocked: null,
					},
				},
			},
			{
				source: "git:github.com/acme/tools",
				label: "git:github.com/acme/tools",
				pinned: false,
				running: null,
				state: { kind: "failed", why: "offline", at: 1 },
				update: null,
			},
		],
	};

	it("prints each source's version and state; the answer whole with --json", async () => {
		const { pi } = standIn({ "plugin-check-updates": rows, "plugin-sources": rows });
		const run = await rowsCommand(true, false, pi);
		assert.deepEqual(run.output.split("\n"), [
			"npm:@acme/polls            1.2.0         update available: 1.3.0",
			"git:github.com/acme/tools  —             couldn't install: offline (p4 plugin retry git:github.com/acme/tools)",
			"",
		]);
		assert.deepEqual(JSON.parse((await rowsCommand(false, true, pi)).output), rows);
	});
});
