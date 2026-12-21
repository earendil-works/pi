// The agents' terminal tools (`worker.ts`, `tools.ts`), run by a real session's agents on a faux model (`testHarness`)
// against a real server, the session working in This device's home (`testHarness`'s `location`; the terminals run
// through this machine's pi-env daemon, testing.md "Commands"). A script opens a terminal with a command and waits for
// its output to match, reads, interrupts with C-c and types on; a new terminal starts in `cwd` relative to the
// conversation's folder; a full-screen program's screen comes as the read's `screen` and as a capture; list shows the
// session's windows and close ends one; an open cut off by a worker's restart runs again on the next worker, which
// reads the terminal opened once again (its key is the call's task id); with This device hidden in the
// session the agents hold no Work on it and open is refused, saying the machine is not available; a `match` that is no
// JavaScript regular expression is refused before anything opens.
// The commands print their markers through the shell (`re''ady`), so the typed command line's echo never matches.
//
// One server: each case has its own session, worker, switches and windows. Only the cwd case makes folders.
// Kept terminals outlive each worker; final teardown checks that none outlive the test.

import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { awaitWithContext, BACKGROUND_CONTEXT as context, until, uuidv7 } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import {
	ids,
	owner as machineOwner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { Shows } from "@earendil-works/pi-roam/v1/worker/harness";
import { onlyBuiltIns } from "../../../test/support.ts";
import { liveHost, RunningTerminalsRegistry } from "../host.ts";
import { TerminalTools, type ToolRead } from "../own.ts";
import { closeTerminalTest, keptOf } from "./kept-terminals.ts";

/** The terminals plugin's folder: its worker facet is the session's. */
const TERMINALS = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;
let h: TestHarness;
let location: Location;
let close: (() => Promise<void>) | undefined;

before(async () => {
	const leaveOut = onlyBuiltIns(
		"terminals",
		// Terminals and sessions require files (sessions contributes to its `PlaceFolders`).
		"files",
		"sessions",
		// Its server seeds code mode and keeps the terminal tools' switches.
		"harness",
		"environments",
		// The faux model needs the providers plugin and the registries its server facet uses.
		"providers",
		"auth",
		"backup",
		"radius",
		"ports",
		"mcp",
		"secrets",
		"shell-env",
		"sign-in",
	);
	t = await testServer({ plugins: [TEST_MODEL_PROVIDER], bases: "installed", leaveOut }, context);
	close = () => t.close(context);
	const { pi } = await thingsStore(t.host, context);
	close = async () => {
		await closeTerminalTest(pi, t);
		assert.deepEqual(await keptOf(pi), [], "test teardown closes all remaining windows");
	};
	const one = await t.host.get(OneThing, { kind: ThisDevice.name }, context);
	// `OneThing` answers any kind's id: this one is This device's.
	const machine = ids.thing(await until(one.thing, (id) => id !== "", within("This device", context)), ThisDevice);
	location = { machine, folder: ids.folder(t.home) };
});

after(() => close?.());

beforeEach(async () => {
	h = await testHarness(t, { plugins: [TERMINALS], location }, context);
});

afterEach(() => h?.close(context));

/** The model's turn running `code` as a script, then its answer. */
function respondWith(code: string): void {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("ok")]),
	]);
}

/** What the last script returned (parsed), or its error's line as `{ error }`. */
function scriptResult(): unknown {
	const { isError, text } = h
		.results()
		.filter(({ tool }) => tool === "codemode")
		.at(-1)!;
	if (isError) return { error: text.slice(text.indexOf("Error:"), text.indexOf("\n", text.indexOf("Error:"))) };
	return JSON.parse(text.slice(text.indexOf("{")));
}

/** Runs `code` as a script of the agents' next turn: its value parsed, or its error's line. */
async function script(code: string): Promise<unknown> {
	respondWith(code);
	assert.equal((await h.ask("go", context)).status, "done");
	return scriptResult();
}

/** The session's windows as the server lists them to its worker. */
async function windows() {
	return h.host.root(
		async (ctx) => (await (await ctx.get(TerminalTools, { session: h.session })).list({}, ctx)).windows,
		context,
	);
}

describe("the terminal tools", () => {
	it("open with a command and a match wait, read, interrupt with C-c and type on", async () => {
		const result = (await script(`
			const opened = await tools.pi__terminals__tools__open({ name: "dev", command: "echo re''ady; sleep 1000", match: "ready" });
			const idle = await tools.pi__terminals__tools__read({ window: opened.window });
			const stopped = await tools.pi__terminals__tools__send({ window: "dev", keys: ["C-c"] });
			const typed = await tools.pi__terminals__tools__send({ window: opened.window, keys: ["echo done-$((1+1))", "Enter"], match: "done-2" });
			return { opened, idle, stopped, typed };
		`)) as Record<"opened" | "idle" | "stopped" | "typed", ToolRead>;
		assert.equal(result.opened.window, 1);
		assert.equal(result.opened.waited, "match");
		assert.match(result.opened.output, /^ready$/m);
		assert.equal(result.opened.running, true);
		assert.equal(result.idle.waited, undefined, "a read waits for nothing by default");
		assert.equal(result.stopped.running, true, "C-c ends the job, not the shell");
		assert.equal(result.typed.waited, "match");
		assert.match(result.typed.output, /^done-2$/m);
		assert.deepEqual([h.errors, t.errors], [[], []]);
	});

	it("shows the terminal it opens to the pages viewing the session: its Terminals pane, at the terminal", async () => {
		// Held while the call runs, as a page showing the session holds `ShownThings`.
		await h.host.root(async (ctx) => {
			const heard = Promise.withResolvers<unknown>();
			await (await ctx.get(Shows, {})).shownPart.on(({ value }) => heard.resolve(value), ctx);
			const opened = (await script(`return await tools.pi__terminals__tools__open({ name: "shown" });`)) as ToolRead;
			assert.deepEqual(await awaitWithContext(heard.promise, within("the shown terminal", ctx)), {
				part: "pi.terminals.pane",
				value: opened.terminal,
			});
		}, context);
	});

	it("open in `cwd` relative to the conversation's folder", async () => {
		await mkdir(join(t.home, "web", "app"), { recursive: true });
		const opened = (await script(`
			return await tools.pi__terminals__tools__open({ cwd: "web/./app", command: "echo at-$(pwd)", match: "at-/" });
		`)) as ToolRead;
		assert.match(opened.output, new RegExp(`^at-${join(t.home, "web", "app")}$`, "m"));
	});

	it("answer a full-screen program's screen from a read and a capture", async () => {
		const result = (await script(`
			const opened = await tools.pi__terminals__tools__open({
				command: "printf '\\\\033[?1049h\\\\033[2J\\\\033[H%s%s' FULL- SCREEN; sleep 1000",
				match: "FULL-SCREEN",
			});
			const read = await tools.pi__terminals__tools__read({ window: opened.window });
			const capture = await tools.pi__terminals__tools__capture({ window: opened.window });
			return { read, capture };
		`)) as { read: ToolRead; capture: { output: string } };
		assert.equal(result.read.screen, true);
		assert.match(result.read.output, /^FULL-SCREEN/);
		assert.match(result.capture.output, /^FULL-SCREEN/);
	});

	it("list the session's windows, and close one", async () => {
		const result = (await script(`
			const one = await tools.pi__terminals__tools__open({ name: "one", wait: "none" });
			const two = await tools.pi__terminals__tools__open({ name: "two", wait: "none" });
			const before = await tools.pi__terminals__tools__list({});
			const closed = await tools.pi__terminals__tools__close({ window: "one" });
			const after = await tools.pi__terminals__tools__list({});
			const names = (list) => list.windows.map((w) => [w.window, w.name, w.opener]);
			return { closed, before: names(before), after: names(after), two: two.window };
		`)) as { closed: { window: number }; before: unknown[]; after: unknown[]; two: number };
		assert.deepEqual(result.before, [
			[1, "one", "agent"],
			[2, "two", "agent"],
		]);
		assert.equal(result.closed.window, 1);
		assert.deepEqual(result.after, [[2, "two", "agent"]]);
	});
});

describe("a replayed open", () => {
	it("opens one terminal when a restart cuts the call off and the next worker runs it again", async (test) => {
		// The host publishes the screen before the daemon answers the open, so the restart cuts the call off
		// before the match wait can even start. Only the replay needs to wait for a timeout.
		const registry = await t.host.registry(RunningTerminalsRegistry, context);
		const host = liveHost(await until(registry, (state) => state.kind === "live", within("terminal host", context)));
		const opening = Promise.withResolvers<void>();
		test.after(host.watchScreens(h.session, opening.resolve));
		respondWith(`
			const opened = await tools.pi__terminals__tools__open({ name: "once", command: "sleep 1000", match: "never-printed", timeout: 0.01 })
				.then(({ window, terminal, waited }) => ({ window, terminal, waited }), (error) => error.message);
			return { opened, list: (await tools.pi__terminals__tools__list({})).windows.map((w) => w.name) };
		`);
		const { person, name } = await machineOwner(t, context);
		const open = await h.harness(context);
		const author = { kind: "person", person, name } as const;
		const id = await open.submit(undefined, { text: "go", requestId: uuidv7(), author }, context);
		await opening.promise;
		const { row } = host.ofSession(h.session)[0]!;
		assert.equal(row.name, "once");
		assert.equal(row.kept, "", "the daemon has not answered the first open yet");
		await h.restart(context);
		const durable = (await h.harness(context)).durable;
		assert.equal((await (await durable.submission(id, context))!.wait(context)).status, "done");
		// The rerun reads the first terminal with its own wait, which times out: no error.
		assert.deepEqual(scriptResult(), {
			opened: { window: 1, terminal: row.terminal, waited: "timeout" },
			list: ["once"],
		});
	});
});

describe("refusals", () => {
	it("refuse open while the agents hold no Work on This device", async () => {
		const store = await thingsStore(t.host, context);
		await store.setSwitch(
			{ workspace: h.workspace, item: { kind: "thing", thing: location.machine }, shown: false },
			context,
		);
		const refused = (await script(`return await tools.pi__terminals__tools__open({ command: "echo hi" });`)) as {
			error: string;
		};
		assert.match(refused.error, /is not available to the caller here/);
		assert.deepEqual(await windows(), []);
	});

	it("refuse a match that is no JavaScript regular expression, opening nothing", async () => {
		const refused = await script(
			`return await tools.pi__terminals__tools__open({ command: "echo hi", match: "tick (6" });`,
		);
		assert.match(
			(refused as { error: string }).error,
			/^Error: terminals: `match` is no JavaScript regular expression \(.+\); the call did nothing$/,
		);
		assert.deepEqual(await windows(), []);
	});
});
