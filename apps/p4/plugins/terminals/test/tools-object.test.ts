// `TerminalTools { session }` (`tools-object.ts`, `output-wait.ts`), on p4's real server through this machine's pi-env
// daemon, held as the session's own worker. Pins: only the session's own worker is admitted; a terminal opens with its
// command typed once the prompt is out, read from its start; a keyed write is done once, also when its caller gave up
// halfway (a worker's restart), and a rerun reads again; a read or a send reads from a given offset (`cursor`'s); a call names a terminal by window or by id; reads answer the output since the last read, after a wait for quiet, a match (case ignored when asked), the
// program's end, or a timeout (no error); tmux keys reach the program in its modes (C-c stops a job); a new terminal
// opens only on a machine one of the session's conversations works on, with Work there; the agents' running terminals
// are bounded. Its declaration changes only with its version.
//
// One server for the file's cases: each case works in a session, project and folder of its own (its terminals, keys,
// roles and bound are the session's), and none changes what they share (Pi, This device, the server's plugins).

import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until, withAbortSignal } from "@earendil-works/p4/v1";
import { MachineV1 } from "@earendil-works/p4/v1/environments";
import { ids, refused, type TestServer, thingsStore, within } from "@earendil-works/p4/v1/testing";
import { BY } from "../../../test/things/kind-server.ts";
import { eventually } from "../../../test/until.ts";
import { TerminalTools } from "../own.ts";
import {
	asAgents,
	closeServer,
	keptIn,
	leave,
	onProfiles,
	profileOf,
	sessionOn,
	terminalsServer,
	type World,
} from "./server-world.ts";

let server: TestServer;
let w: World;

before(async () => {
	server = await terminalsServer();
});

after(async () => {
	if (server !== undefined) await closeServer(server);
});

beforeEach(async () => {
	w = await sessionOn(server);
});

afterEach(() => leave(w));

/** Window 1 as the model names it. */
const W1 = { kind: "window", window: 1 } as const;

/** A short wait for quiet output. */
const QUIET = { until: "quiet", quietMs: 300, timeoutMs: 20_000 } as const;

/** Waits until the plain output matches `pattern`. */
const match = (pattern: string, ignoreCase = false) =>
	({ until: "match", pattern, ignoreCase, timeoutMs: 60_000 }) as const;

/** Opens window 1 at the session's location as the agents, under key `key`. */
function open(key = "open-1", command?: string) {
	return asAgents(w, (tools, ctx) =>
		tools.open(
			{
				key,
				location: { machine: w.device, folder: ids.folder(w.dir) },
				...(command === undefined ? {} : { command }),
				wait: command === undefined ? QUIET : match("ready-\\d"),
			},
			ctx,
		),
	);
}

describe("admission", () => {
	it("admits the session's own worker only", async () => {
		await refused(
			w.server.host.root(async (ctx) => void (await ctx.get(TerminalTools, { session: w.session })), context, {
				principal: w.owner,
			}),
		);
		await refused(
			w.server.host.root(async (ctx) => void (await ctx.get(TerminalTools, { session: w.session })), context, {
				principal: { kind: "worker", session: ids.session("another") },
			}),
		);
	});
});

describe("opening", () => {
	it("types the command once the prompt is out and reads from the start", async () => {
		const read = await open("open-1", "echo ready-$((1+2))");
		assert.equal(read.window, 1);
		assert.equal(read.running, true);
		assert.equal(read.waited, "match");
		assert.match(read.output, /ready-3/);
		const { windows } = await asAgents(w, (tools, ctx) => tools.list({}, ctx));
		assert.deepEqual(
			windows.map(({ window, opener, location }) => ({ window, opener, location })),
			[{ window: 1, opener: "agent", location: { machine: w.device, folder: w.dir } }],
		);
	});

	it("opens the machine's shell for terminals, a login shell, not its shell for commands", async () => {
		const bash = await profileOf(w, "bash");
		const sh = await profileOf(w, "sh");
		assert.ok(bash !== undefined && sh !== undefined, "This device lists bash and sh");
		await onProfiles(w, w.owner, async (profiles, ctx) => {
			await profiles.choose({ use: "terminals", profile: bash.id }, ctx);
			await profiles.choose({ use: "commands", profile: sh.id }, ctx);
		});
		try {
			const read = await open("open-bash", "echo ready-1 $0");
			assert.match(read.output, /ready-1 -bash/);
		} finally {
			// One server for the file: the machine's shells go back to its daemon's defaults.
			await onProfiles(w, w.owner, async (profiles, ctx) => {
				const read = await until(profiles.listed, (value) => value !== undefined, within("the profiles", ctx));
				assert.ok(read.kind === "found", JSON.stringify(read));
				await profiles.choose({ use: "terminals", profile: read.profiles.interactive }, ctx);
				await profiles.choose({ use: "commands", profile: read.profiles.execution }, ctx);
			});
		}
	});

	it("opens once per key: a rerun reads the terminal the first opened", async () => {
		const first = await open("same");
		const again = await open("same");
		assert.equal(again.terminal, first.terminal);
		assert.equal((await keptIn(w)).length, 1);
	});

	it("finishes an open whose caller gave up, and a rerun with its key reads it", async () => {
		const gaveUp = new AbortController();
		const cut = asAgents(w, (tools, ctx) =>
			tools.open(
				{
					key: "cut",
					location: { machine: w.device, folder: ids.folder(w.dir) },
					command: "sleep 1000",
					wait: match("never-printed"),
				},
				withAbortSignal(gaveUp.signal, ctx),
			),
		);
		await eventually(
			() => keptIn(w),
			(kept) => kept.length === 1,
		);
		gaveUp.abort();
		await assert.rejects(cut);
		const again = await asAgents(w, (tools, ctx) =>
			tools.open(
				{
					key: "cut",
					location: { machine: w.device, folder: ids.folder(w.dir) },
					wait: { until: "quiet", quietMs: 300, timeoutMs: 20_000 },
				},
				ctx,
			),
		);
		assert.equal(again.window, 1);
		const { windows } = await asAgents(w, (tools, ctx) => tools.list({}, ctx));
		assert.deepEqual(
			windows.map(({ window, foreground }) => ({ window, foreground })),
			[{ window: 1, foreground: "sleep" }],
		);
	});

	it("refuses a machine no conversation of the session works on", async () => {
		const elsewhere = { machine: ids.thing("elsewhere", MachineV1), folder: ids.folder(w.dir) };
		await asAgents(w, (tools, ctx) =>
			refused(tools.open({ key: "k", location: elsewhere, wait: QUIET }, ctx), "invalid", "notWorkedOn"),
		);
	});

	it("refuses a machine the agents may not work on", async () => {
		await w.server.host.root(async (ctx) => {
			const things = await thingsStore(w.server.host, ctx);
			const party = { kind: "agent", session: w.session } as const;
			await things.setRole({ workspace: w.session, party, role: "none", source: BY, by: BY }, ctx);
		}, context);
		await refused(open("k"));
	});

	it("bounds the agents' running terminals", async () => {
		for (let at = 1; at <= 8; at++) await open(`open-${at}`);
		await refused(open("open-9"), "invalid", "tooManyTerminals");
	});
});

describe("sending", () => {
	it("types once per key: a rerun reads again and types nothing", async () => {
		await open();
		const send = () =>
			asAgents(w, (tools, ctx) =>
				tools.send(
					{ key: "send-1", target: W1, keys: ["echo once-$((3+4))", "Enter"], wait: match("once-7") },
					ctx,
				),
			);
		const first = await send();
		assert.equal(first.waited, "match");
		assert.match((await send()).output, /once-7/, "the rerun reads from where the first's output began");
		await asAgents(w, (tools, ctx) => tools.read({ target: W1, wait: QUIET }, ctx));
		const { output } = await asAgents(w, (tools, ctx) => tools.capture({ target: W1, scrollback: 100 }, ctx));
		assert.equal(output.split("once-7").length - 1, 1, "the line ran once");
	});

	it("sends tmux keys in the terminal's modes: C-c stops a job", async () => {
		await open();
		await asAgents(w, (tools, ctx) => tools.send({ key: "s", target: W1, keys: ["sleep 600", "Enter"] }, ctx));
		await eventually(
			() => asAgents(w, (tools, ctx) => tools.list({}, ctx)),
			({ windows }) => windows[0]?.foreground === "sleep",
		);
		await asAgents(w, (tools, ctx) => tools.send({ key: "c", target: W1, keys: ["C-c"], wait: QUIET }, ctx));
		await eventually(
			() => asAgents(w, (tools, ctx) => tools.list({}, ctx)),
			({ windows }) => windows[0]?.foreground === undefined,
		);
	});

	it("refuses a key with a modifier no key has", async () => {
		await open();
		await asAgents(w, (tools, ctx) =>
			refused(tools.send({ key: "k", target: W1, keys: ["C-\u0001"] }, ctx), "invalid", "unknownKey"),
		);
	});
});

describe("reading", () => {
	it("answers the output since the last read only", async () => {
		await open();
		await asAgents(w, (tools, ctx) =>
			tools.send({ key: "a", target: W1, keys: ["echo first-$((1+1))", "Enter"], wait: match("first-2") }, ctx),
		);
		const second = await asAgents(w, (tools, ctx) =>
			tools.send({ key: "b", target: W1, keys: ["echo second-$((1+2))", "Enter"], wait: match("second-3") }, ctx),
		);
		assert.doesNotMatch(second.output, /first-2/);
		const quiet = await asAgents(w, (tools, ctx) => tools.read({ target: W1, wait: QUIET }, ctx));
		assert.doesNotMatch(quiet.output, /second-3/);
	});

	it("reads from a given offset (a rerun's memo), the cursor saying where the next read starts", async () => {
		await open();
		const before = await asAgents(w, (tools, ctx) => tools.cursor({ target: W1 }, ctx));
		const sent = await asAgents(w, (tools, ctx) =>
			tools.send({ key: "a", target: W1, keys: ["echo memo-$((5+5))", "Enter"], wait: match("memo-10") }, ctx),
		);
		const after = await asAgents(w, (tools, ctx) => tools.cursor({ target: W1 }, ctx));
		assert.equal(after.terminal, before.terminal);
		assert.ok(after.offset > before.offset, "the read moved the cursor");
		const again = await asAgents(w, (tools, ctx) =>
			tools.send({ key: "a", target: W1, keys: ["echo memo-$((5+5))", "Enter"], from: before.offset }, ctx),
		);
		assert.match(again.output, /memo-10/);
		assert.equal(sent.terminal, again.terminal);
		const reread = await asAgents(w, (tools, ctx) => tools.read({ target: W1, from: before.offset }, ctx));
		assert.match(reread.output, /memo-10/);
	});

	it("names a terminal by its id: a reused window number reaches the new terminal, the id the old one or none", async () => {
		const first = await open("first");
		await asAgents(w, (tools, ctx) => tools.close({ key: "close-first", target: W1 }, ctx));
		const second = await open("second");
		assert.equal(second.window, 1, "the number is reused");
		const byNumber = await asAgents(w, (tools, ctx) => tools.cursor({ target: W1 }, ctx));
		assert.equal(byNumber.terminal, second.terminal);
		const byId = { kind: "terminal", terminal: second.terminal } as const;
		assert.equal((await asAgents(w, (tools, ctx) => tools.read({ target: byId }, ctx))).terminal, second.terminal);
		const gone = { kind: "terminal", terminal: first.terminal } as const;
		await asAgents(w, (tools, ctx) => refused(tools.read({ target: gone }, ctx), "invalid", "noWindow"));
	});

	it("matches ignoring case when asked", async () => {
		await open();
		const read = await asAgents(w, (tools, ctx) =>
			tools.send({ key: "a", target: W1, keys: ["echo LOUD", "Enter"], wait: match("^loud$", true) }, ctx),
		);
		assert.equal(read.waited, "match");
	});

	it("waits for the program's end and answers its exit code", async () => {
		await open();
		const read = await asAgents(w, (tools, ctx) =>
			tools.send(
				{ key: "a", target: W1, keys: ["exit 5", "Enter"], wait: { until: "exit", timeoutMs: 60_000 } },
				ctx,
			),
		);
		assert.equal(read.waited, "exit");
		assert.equal(read.running, false);
		assert.equal(read.exitCode, 5);
	});

	it("answers what is there after a timeout, no error", async () => {
		await open();
		const read = await asAgents(w, (tools, ctx) =>
			tools.read({ target: W1, wait: { until: "match", pattern: "never", ignoreCase: false, timeoutMs: 200 } }, ctx),
		);
		assert.equal(read.waited, "timeout");
	});

	it("refuses a pattern that is no regular expression", async () => {
		await open();
		await asAgents(w, (tools, ctx) =>
			refused(
				tools.read({ target: W1, wait: { until: "match", pattern: "(", ignoreCase: false, timeoutMs: 100 } }, ctx),
				"invalid",
				"badPattern",
			),
		);
	});
});

describe("closing", () => {
	it("kills the program once per key", async () => {
		await open();
		const close = () => asAgents(w, (tools, ctx) => tools.close({ key: "close-1", target: W1 }, ctx));
		const first = await close();
		assert.equal(first.window, 1);
		assert.deepEqual(await close(), first);
		assert.deepEqual(await keptIn(w), []);
	});
});

describe("the declaration", () => {
	it("changes only with its version: 3 tells a machine that can't tell what is in front of a shell", () => {
		// Version 2 took `foregroundUnknown` without a bump: its fingerprint changed, its version not.
		const { name, version, fingerprint } = TerminalTools;
		assert.deepEqual([name, version, fingerprint], ["pi.terminals.terminal-tools", 3, "bca4cea3a5789df6"]);
	});
});
