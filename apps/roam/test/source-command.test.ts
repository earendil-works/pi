// `pi-roam plugin install|remove|update|retry|check-updates|sources` (`src/source-command.ts`) over a stand-in Pi
// socket: an install asks with its preview first and installs the looked-up ticket on a yes; `--yes` installs the
// source at once, a relative folder from the working folder; without a terminal and without `--yes` it is refused; a
// stopped Pi says how else to add a source; a change exits 1 when its answer failed; the rows print the answer's lines,
// or its rows as JSON.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { JsonValue } from "@earendil-works/pi-roam/v1";
import type { Reply, ServerAnswer, ServerRequest } from "../src/local-socket.ts";
import {
	installCommand,
	removeCommand,
	retryCommand,
	rowsCommand,
	type SourcePi,
	updateCommand,
} from "../src/source-command.ts";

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
	replaces: null,
	with: [],
	offered: [],
	warnings: [],
};

const INSTALLED = { kind: "installed", lines: ["installed npm:@acme/polls 1.2.0"], failed: false };

describe("pi-roam plugin install", () => {
	it("asks with the preview, then installs the looked-up ticket", async () => {
		const { pi, asked, questions } = standIn({ "plugin-preview": PREVIEW, "plugin-install": INSTALLED });
		const run = await installCommand("npm:@acme/polls", false, pi);
		assert.deepEqual(run, { output: "installed npm:@acme/polls 1.2.0\n", code: 0 });
		assert.deepEqual(questions, ["Install? [y/N] "]);
		assert.deepEqual(
			asked.map((request) => (request.kind === "command" ? [request.name, request.args] : [])),
			[
				["plugin-preview", { source: "npm:@acme/polls", base: "/home/ana/code" }],
				["plugin-install", { kind: "ticket", ticket: "t1", turnOn: [] }],
			],
		);
	});

	it("shows what comes with it under it, installed or updated, before its one question", async (t) => {
		const written: string[] = [];
		t.mock.method(process.stdout, "write", (text: string) => written.push(text) > 0);
		const votes = {
			...PREVIEW.plugins[0],
			name: "acme.votes",
			title: "Votes",
			description: "",
			version: "2.0.0",
			requires: [],
		};
		const brought = { source: "npm:votes", label: "npm:votes", pinned: false, warnings: ["votes declares no range"] };
		const { pi, asked } = standIn({
			"plugin-preview": {
				...PREVIEW,
				offered: ["acme.marks"],
				plugins: [
					{
						...PREVIEW.plugins[0]!,
						requires: [
							{ name: "acme.votes", state: "added" },
							{ name: "acme.marks", state: "updated" },
						],
					},
				],
				with: [
					{
						...brought,
						artifact: { kind: "npm", name: "votes", version: "2.0.0" },
						replaces: null,
						plugins: [votes],
					},
					{
						...brought,
						label: "npm:marks",
						artifact: { kind: "npm", name: "marks", version: "1.1.0" },
						replaces: { kind: "npm", name: "marks", version: "1.0.0" },
						plugins: [{ ...votes, name: "acme.marks", title: "Marks", version: "1.1.0" }],
						warnings: [],
					},
				],
			},
			"plugin-install": INSTALLED,
		});
		await installCommand("npm:@acme/polls", false, pi);
		t.mock.restoreAll();
		assert.equal(
			written.join(""),
			[
				"Polls (acme.polls) 1.2.0, from npm:@acme/polls",
				"  Collaborative polls.",
				"  requires acme.votes (comes with it)",
				"  requires acme.marks (updated with it, stays off)",
				"comes with it, version 2.0.0:",
				"  Votes (acme.votes) 2.0.0, from npm:votes",
				"comes with it, updated from 1.0.0 to 1.1.0:",
				"  Marks (acme.marks) 1.1.0, from npm:marks",
				"warning: votes declares no range",
				"The server code of all of them runs on this computer with access to all of this Pi's data.",
				"",
			].join("\n"),
		);
		assert.equal(asked.length, 2);
	});

	it("says to restart a Pi that still runs older code", async () => {
		const { pi } = standIn({ "plugin-look-up": PREVIEW });
		const { output, code } = await installCommand("npm:@acme/polls", false, pi);
		assert.equal(code, 1);
		assert.match(output, /runs older code \(pi-roam restart\)/);
	});

	it("installs nothing on a no, exiting 1, and drops the looked-up ticket", async () => {
		const { pi, asked } = standIn({ "plugin-preview": PREVIEW, "plugin-cancel": {} }, { confirm: async () => false });
		assert.deepEqual(await installCommand("npm:@acme/polls", false, pi), { output: "not installed\n", code: 1 });
		assert.deepEqual(
			asked.map((request) => (request.kind === "command" ? request.name : request.kind)),
			["plugin-preview", "plugin-cancel"],
		);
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
			output: "pi-roam: not interactive: add --yes\n",
			code: 1,
		});
		assert.deepEqual(quiet.asked, []);
		const stopped = standIn({}, { dataDir: undefined });
		assert.deepEqual(await installCommand("npm:@acme/polls", true, stopped.pi), {
			output: "pi-roam: not running: start it, or list the source in pi.json's plugins.sources\n",
			code: 1,
		});
	});
});

describe("pi-roam plugin remove, update, retry", () => {
	it("prints the change's lines and exits 1 when it failed; the source sent as written, with the working folder", async () => {
		const failedChange = { kind: "changed", lines: ["pending npm:@acme/polls: restart"], failed: true };
		const { pi, asked } = standIn({ "plugin-remove": failedChange, "plugin-retry": { lines: [], failed: false } });
		assert.deepEqual(await removeCommand("npm:@acme/polls", pi), {
			output: "pending npm:@acme/polls: restart\n",
			code: 1,
		});
		assert.deepEqual(await retryCommand("npm:@acme/polls", pi), { output: "", code: 0 });
		assert.deepEqual(
			asked.map((request) => (request.kind === "command" ? request.args : undefined)),
			[
				{ source: "npm:@acme/polls", base: "/home/ana/code", ask: true },
				{ source: "npm:@acme/polls", base: "/home/ana/code" },
			],
		);
	});

	it("asks before it removes what others need; a script's removal goes through, as it did", async () => {
		const source = { source: "npm:@acme/polls", base: "/home/ana/code" };
		for (const yes of [true, false]) {
			const { pi, asked } = standIn({}, { confirm: async () => yes });
			const answers = [
				{ kind: "asks", lines: ["acme.charts needs acme.polls"] },
				{ kind: "changed", lines: ["removed"], failed: false },
			];
			const ask: SourcePi["ask"] = async (_dataDir, request) => {
				asked.push(request);
				return { kind: "answered", answer: { kind: "answer", value: answers[asked.length - 1]! } };
			};
			const run = await removeCommand("npm:@acme/polls", { ...pi, ask });
			assert.equal(run.output, yes ? "removed\n" : "not removed\n");
			const sent = asked.map((request) => (request.kind === "command" ? request.args : undefined));
			assert.deepEqual(sent, yes ? [{ ...source, ask: true }, source] : [{ ...source, ask: true }]);
		}
		const script = standIn({ "plugin-remove": { lines: [], failed: false } }, { interactive: false });
		await removeCommand("npm:@acme/polls", script.pi);
		assert.deepEqual(script.asked[0]?.kind === "command" && script.asked[0].args, source);
	});

	it("updates in one go what needs no more, asks with the preview of one that does, and never without a terminal", async () => {
		const updated = { kind: "changed", lines: ["updated"], failed: false };
		const args = ({ asked }: ReturnType<typeof standIn>) =>
			asked.map((request) => (request.kind === "command" ? [request.name, request.args] : []));
		const plain = standIn({ "plugin-update": updated });
		assert.deepEqual(await updateCommand(undefined, false, plain.pi), { output: "updated\n", code: 0 });
		assert.deepEqual([args(plain), plain.questions], [[["plugin-update", { may: "ask" }]], []]);
		const source = { source: "npm:@acme/polls", base: "/home/ana/code" };
		const yes = standIn({ "plugin-update": updated });
		await updateCommand("npm:@acme/polls", true, yes.pi);
		const script = standIn({ "plugin-update": updated }, { interactive: false });
		await updateCommand("npm:@acme/polls", false, script.pi);
		assert.deepEqual(args(yes), [["plugin-update", { ...source, may: "yes" }]]);
		assert.deepEqual(args(script), [["plugin-update", source]]);
		const asks = {
			kind: "asks",
			why: "its update also installs acme.ink",
			preview: { ...PREVIEW, replaces: { ...PREVIEW.artifact, version: "1.0.0" } },
		};
		for (const [answer, output, then] of [
			[true, "installed npm:@acme/polls 1.2.0\n", ["plugin-install", { kind: "ticket", ticket: "t1", turnOn: [] }]],
			[false, "not updated\n", ["plugin-cancel", { ticket: "t1" }]],
		] as const) {
			const asking = standIn(
				{ "plugin-update": asks, "plugin-install": INSTALLED, "plugin-cancel": {} },
				{ confirm: async () => answer },
			);
			assert.equal((await updateCommand("npm:@acme/polls", false, asking.pi)).output, output);
			assert.deepEqual(args(asking)[1], then);
		}
	});
});

describe("pi-roam plugin check-updates and sources", () => {
	it("prints the answer's lines; the rows with --json", async () => {
		const sources = [{ source: "npm:@acme/polls" }];
		const answer = { v: 1, sources, lines: ["npm:@acme/polls  1.2.0  update available: 1.3.0"] };
		const { pi, asked } = standIn({ "plugin-check-updates": answer, "plugin-sources": answer });
		assert.deepEqual(await rowsCommand(true, false, pi), {
			output: "npm:@acme/polls  1.2.0  update available: 1.3.0\n",
			code: 0,
		});
		assert.deepEqual(JSON.parse((await rowsCommand(false, true, pi)).output), { v: 1, sources });
		assert.deepEqual(
			asked.map((request) => (request.kind === "command" ? request.name : "")),
			["plugin-check-updates", "plugin-sources"],
		);
	});
});
