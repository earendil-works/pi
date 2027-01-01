// A session working on a Radius machine, its work asked for under contexts that carry no worker's host (the AGENTS.md
// loads', the mcp.json servers', a mention's call), each answered with the machine's environment all the same: the
// machine's AGENTS.md file reaches the first request, a new worker's first too, and no request after an edit goes out
// without it; a file mentioned there is read; the machine's `mcp.json` servers give their tools. Against the stand-in
// Radius (`radius.ts`); skipped where no pi-env daemon for this machine is found.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, epochNow, epochPlus, type FolderPath } from "@earendil-works/pi-roam/v1";
import type { MentionTypeName } from "@earendil-works/pi-roam/v1/mentions";
import { Things } from "@earendil-works/pi-roam/v1/server";
import {
	ids,
	ROOT_CONVERSATION,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { Expansion } from "@earendil-works/pi-roam/v1/worker/mentions";
import { signInRadius } from "../../../test/radius-stand-in.ts";
import { eventually } from "../../../test/until.ts";
import type { RadiusMachineId } from "../contract.ts";
import { DAEMON_SKIP, type StandInRadius, startRadius } from "./radius.ts";
import { machinesIn, syncNow } from "./radius-world.ts";

const plugin = (name: string) => fileURLToPath(new URL(`../../${name}/`, import.meta.url));
const PROGRAM = fileURLToPath(new URL("../../mcp/test/stdio-server.ts", import.meta.url));

let radius: StandInRadius;
let dir: string;
let location: { machine: RadiusMachineId; folder: FolderPath };
/** `HOME` before the file's own. */
const home = process.env.HOME;
let t: TestServer;
let h: TestHarness;
const logged: string[] = [];
const consoleError = console.error;

before(async () => {
	if (DAEMON_SKIP !== false) return;
	console.error = (...args: unknown[]) => {
		logged.push(args.map((arg) => (arg instanceof Error ? arg.stack : String(arg))).join(" "));
	};
	radius = await startRadius();
	dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-worker-host-")));
	process.env.HOME = join(dir, "home");
	await mkdir(join(dir, "home/.config/pi"), { recursive: true });
	await mkdir(join(dir, "work"));
	await mkdir(join(dir, "pids"));
	await writeFile(join(dir, "work/AGENTS.md"), "RULE ONE");
	await writeFile(
		join(dir, "home/.config/pi/mcp.json"),
		JSON.stringify({
			mcpServers: { fake: { command: process.execPath, args: [PROGRAM, "--pids", join(dir, "pids")] } },
		}),
	);
	process.env.PI_ROAM_RADIUS_GATEWAY = radius.gateway;
	t = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
	await signInRadius(t.host, context);
	const server = radius.add("Build box");
	await syncNow(t.host);
	const pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const box = (await eventually(
		async () => (await machinesIn(t.host, pi)).find((one) => one.server === server),
		(one) => one !== undefined,
	))!.thing;
	location = { machine: box, folder: ids.folder(join(dir, "work")) };
	h = await testHarness(
		t,
		{ plugins: ["radius", "environments", "prompt", "mcp", "mentions", "files", "providers"].map(plugin), location },
		context,
	);
});

after(async () => {
	console.error = consoleError;
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
		await radius?.close();
		delete process.env.PI_ROAM_RADIUS_GATEWAY;
		if (home === undefined) delete process.env.HOME;
		else process.env.HOME = home;
		if (dir !== undefined) await rm(dir, { recursive: true, force: true });
	}
});

/** Sends an input answered at once; the AGENTS.md rule its request had. */
async function rule(): Promise<string | undefined> {
	h.respond([fauxAssistantMessage([fauxText("ok")])]);
	assert.equal((await h.ask("go", context)).status, "done");
	return [...h.sections()].find(([key]) => key.endsWith("/work/AGENTS.md"))?.[1].match(/RULE \w+/)?.[0];
}

const refused = () => logged.filter((line) => line.includes("carries no worker host")).length;

describe("a session on a Radius machine", { skip: DAEMON_SKIP }, () => {
	it("has the machine's AGENTS.md in its first request, after an edit and in a new worker's first", async () => {
		assert.equal(await rule(), "RULE ONE");
		await writeFile(join(dir, "work/AGENTS.md"), "RULE TWO");
		// No request in between may go out without the file: the watcher's report reads it again.
		await eventually(
			async () => {
				const now = await rule();
				assert.notEqual(now, undefined, "a request without the machine's AGENTS.md");
				return now;
			},
			(now) => now === "RULE TWO",
		);
		await h.restart(context);
		assert.equal(await rule(), "RULE TWO");
		assert.deepEqual(h.errors, []);
		assert.equal(refused(), 0);
	});

	it("reads a file mentioned on the machine", async () => {
		const path = join(dir, "work/notes.md");
		await writeFile(path, "a note on the machine");
		const subject = { machine: location.machine, path };
		const text = "@notes.md";
		const expanded = await h.host.root(async (ctx) => {
			const conversation = ROOT_CONVERSATION;
			const mentions = [
				{ type: "pi.files.file" as MentionTypeName, subject, label: "notes.md", at: 0, end: text.length },
			];
			const deadline = epochPlus(epochNow(), 10_000);
			return (await ctx.get(Expansion, {})).expand({ conversation, text, mentions, deadline }, ctx);
		}, context);
		assert.match(JSON.stringify(expanded), /a note on the machine/);
	});

	it("gives the tools of the machine's mcp.json servers", async () => {
		const code = `return { result: await tools.mcp__fake__echo({ text: "hi" }) };`;
		await eventually(
			async () => {
				h.respond([
					fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
					fauxAssistantMessage([fauxText("ok")]),
				]);
				await h.ask("go", context);
				return h.results().at(-1)!;
			},
			({ isError }) => !isError,
		);
	});
});
