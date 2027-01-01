// The terminals host (`host.ts`, `running.ts`), on Pi Roam's real server with This device in the mode the process's
// `PI_ROAM_LOCAL_PI_ENV` picks (both run it), through this machine's pi-env daemon. Pins: a terminal opens at the
// session's location as a kept terminal of the Pi's scope, numbered in the session, its screen published; its output
// reaches an attaching page as a snapshot, then live; a restart of the server keeps the program running and shows the
// same screen, reattached from the start; a program that ended while the server was away keeps its exit code, one whose
// kept terminal is gone ends with none; an ended program keeps its screen (its last title) until its row goes; a close
// whose kill the machine refuses is refused, the program and its row kept; an archived session's terminals are killed
// and their rows deleted; a Windows machine's terminal opens through its daemon as any other; a terminal opened at a
// typed folder works and is stored at the folder as the machine spells it, a missing one or a file refused in words.
//
// One server for the cases that change nothing the others share: each works in a session, project and folder of its
// own (its rows, screens and kept terminals the session's). A case that changes what they share (This device's host,
// mocked or made Windows; a restart; a reload) has a server of its own.

import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { attachTerminal, closeTerminal, type TerminalOptions } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections } from "@earendil-works/pi-roam/v1/server/environments";
import { refused, type TestServer, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { daemonConnection } from "../../../test/kept-terminals.ts";
import { eventually } from "../../../test/until.ts";
import type { TerminalId } from "../contract.ts";
import type { TerminalRow } from "../own.ts";
import { TerminalsStore } from "../store.ts";
import { keptOf, scopeOf } from "./kept-terminals.ts";
import {
	as,
	attachTo,
	closeServer,
	done,
	here,
	keptIn,
	leave,
	reloadPlugin,
	sessionOn,
	signedIn,
	terminalsServer,
	type World,
	world,
} from "./server-world.ts";

let w: World;

/** The file's one server, for the cases that change nothing the others share. */
let shared: TestServer | undefined;

before(async () => {
	shared = await terminalsServer();
});

after(async () => {
	if (shared !== undefined) await closeServer(shared);
});

/** Each case of the `describe` a session and folder of its own on the file's server. */
function onSharedServer(): void {
	beforeEach(async () => {
		assert.ok(shared !== undefined, "the file's server");
		w = await sessionOn(shared);
	});
	afterEach(() => leave(w));
}

/**
 * Each case of the `describe` a server of its own (with `copy`, on a copy of the built-in plugins): a case that changes
 * what the file's cases share.
 */
function onOwnServer(options: { readonly copy?: boolean } = {}): void {
	beforeEach(async () => {
		w = await world(options);
	});
	afterEach(() => done(w));
}

/** Opens a terminal in `w`'s session as the owner. */
async function open(): Promise<TerminalId> {
	return (await as(w, w.owner, (terminals, ctx) => terminals.open({ at: here(w), size: { cols: 80, rows: 24 } }, ctx)))
		.terminal;
}

/** The session's rows once `done` holds for them, read as the owner. */
function rowsWhen(done: (rows: readonly TerminalRow[]) => boolean, what: string): Promise<readonly TerminalRow[]> {
	return as(w, w.owner, async (terminals, ctx) => {
		const list = await until(
			terminals.terminals,
			(value) => value !== undefined && done(value.rows),
			within(what, ctx),
		);
		return list.rows;
	});
}

/** Attaches to `terminal` as the owner's browser, through the single-use address `Terminals.attach` answers. */
async function attach(terminal: TerminalId) {
	const owner = await signedIn(w, w.owner);
	const { url } = await as(w, owner, (terminals, ctx) => terminals.attach({ terminal }, ctx));
	return attachTo(w, url);
}

/** Types `line` and Enter into `terminal` through a page's socket, and waits until the page shows `shown`. */
async function typed(terminal: TerminalId, line: string, shown: string): Promise<void> {
	const page = await attach(terminal);
	try {
		page.socket.send(new TextEncoder().encode(`${line}\r`));
		await eventually(
			() => page.text(),
			(text) => text.includes(shown),
		);
	} finally {
		page.socket.close();
	}
}

describe("opening", () => {
	describe("on the file's server", () => {
		onSharedServer();

		it("starts a kept terminal of the Pi's scope at the session's location, numbered, its screen shown", async () => {
			const terminal = await open();
			const [kept] = await keptIn(w);
			assert.deepEqual(kept?.tag, {
				owner: { kind: "session", session: w.session },
				terminal,
				number: 1,
				name: "",
				folder: w.dir,
			});
			const [row] = await rowsWhen((rows) => rows.length === 1, "the row");
			assert.equal(row?.number, 1);
			assert.deepEqual(row?.location, { machine: w.device, folder: w.dir });
			assert.deepEqual(row?.run, { kind: "running" });
			await as(w, w.owner, (terminals, ctx) =>
				until(terminals.screens, (screens) => screens?.rows[0]?.terminal === terminal, within("its screen", ctx)),
			);
			assert.equal((await open()) === terminal, false);
			const numbers = (await rowsWhen((rows) => rows.length === 2, "two rows")).map(({ number }) => number);
			assert.deepEqual(numbers, [1, 2]);
		});

		it("opens at the folder as the machine spells it: a typed spelling is placed before its row is written", async () => {
			await mkdir(join(w.dir, "src"));
			const at = { machine: w.device, folder: `${w.dir}/./src/` };
			await as(w, w.owner, (terminals, ctx) => terminals.open({ at, size: { cols: 80, rows: 24 } }, ctx));
			const [row] = await rowsWhen((rows) => rows.length === 1, "the row");
			assert.deepEqual(row?.location, { machine: w.device, folder: join(w.dir, "src") });
			// Placed through the machine the host reached for its terminals, refused in the terminals' own words.
			const openAt = (folder: string) =>
				as(w, w.owner, (terminals, ctx) =>
					terminals.open({ at: { machine: w.device, folder }, size: { cols: 80, rows: 24 } }, ctx),
				);
			await refused(openAt(join(w.dir, "missing")), "invalid", "folderMissing");
			await writeFile(join(w.dir, "a.txt"), "");
			await refused(openAt(join(w.dir, "a.txt")), "invalid", "notAFolder");
		});
	});

	describe("with This device's host changed, on a server of its own", () => {
		onOwnServer();

		it("opens a terminal on a Windows machine through its daemon, as on any other", async (t) => {
			const keep = (await w.server.host.registry(MachineConnections, context)).value;
			const machine = await keep.reach(w.device, ThisDevice.name, context);
			assert.ok(machine?.terminals);
			// This device as a Windows machine's host, for this case: the keeper hands the same host to the terminals plugin.
			const host: { platform: string } = machine;
			host.platform = "windows";
			t.after(() => {
				host.platform = "posix";
			});
			const opened = t.mock.method(machine.terminals, "open");
			await open();
			assert.equal(opened.mock.callCount(), 1);
		});

		it("closes a kept program that arrives after its row was closed", async (t) => {
			const keep = (await w.server.host.registry(MachineConnections, context)).value;
			const machine = await keep.reach(w.device, ThisDevice.name, context);
			assert.ok(machine?.terminals);
			const start = machine.terminals.open;
			t.mock.method(machine.terminals, "open", async (options: TerminalOptions) => {
				const remote = await start(options);
				const [row] = await rowsWhen((rows) => rows.length === 1, "opening");
				await as(w, w.owner, (terminals, ctx) => terminals.close({ terminal: row!.terminal, force: true }, ctx));
				return remote;
			});
			await assert.rejects(open(), /has no terminal/);
			assert.deepEqual(await keptOf(w.pi), []);
		});
	});
});

describe("a page attaching", () => {
	onSharedServer();

	it("gets the screen as a snapshot, then live output, and types into the program", async () => {
		const terminal = await open();
		await typed(terminal, "echo one-$((40+2))", "one-42");
		const page = await attach(terminal);
		try {
			await eventually(
				() => page.text(),
				(text) => text.includes("one-42"),
			);
			assert.deepEqual(page.messages[0], { type: "snapshot", cols: 80, rows: 24 });
			page.socket.send(new TextEncoder().encode("echo two-$((40+3))\r"));
			await eventually(
				() => page.text(),
				(text) => text.includes("two-43"),
			);
		} finally {
			page.socket.close();
		}
	});
});

describe("a restart of the server", () => {
	onOwnServer();

	it("keeps the program running: the same screen, reattached from the start", async () => {
		const terminal = await open();
		await typed(terminal, "MARK=kept-$((1+1)); echo $MARK", "kept-2");
		const [before] = await keptOf(w.pi);
		w.server = await w.server.restart(context);
		const [after] = await keptOf(w.pi);
		assert.ok(before?.pid, "the program ran before the restart");
		assert.equal(after?.pid, before.pid, "the same program");
		await rowsWhen((rows) => rows[0]?.run.kind === "running", "the row");
		// Refused ("the terminals restart; try again") until the new host has reattached its programs, as after a reload.
		const page = await eventually(() => attach(terminal));
		try {
			await eventually(
				() => page.text(),
				(text) => text.includes("kept-2"),
			);
			page.socket.send(new TextEncoder().encode("echo still-$MARK\r"));
			await eventually(
				() => page.text(),
				(text) => text.includes("still-kept-2"),
			);
		} finally {
			page.socket.close();
		}
	});

	it("marks a program that ended meanwhile ended, with its exit code", async () => {
		const terminal = await open();
		const [kept] = await keptOf(w.pi);
		await w.server.stop(context);
		await daemonConnection(async (connection) => {
			const remote = await attachTerminal(connection, { scope: scopeOf(w.pi), id: kept!.id, onData: () => {} });
			remote.write("exit 3\r");
			assert.equal(await remote.exited, 3);
		});
		w.server = await w.server.restart(context);
		const [row] = await rowsWhen((rows) => rows[0]?.run.kind === "ended", "ended");
		assert.equal(row?.terminal, terminal);
		assert.equal(row?.run.kind === "ended" ? row.run.exitCode : undefined, 3);
	});

	it("marks a terminal whose kept terminal is gone ended, with no exit code", async () => {
		await open();
		const [kept] = await keptOf(w.pi);
		await w.server.stop(context);
		await daemonConnection((connection) => closeTerminal(connection, scopeOf(w.pi), kept!.id));
		w.server = await w.server.restart(context);
		const [row] = await rowsWhen((rows) => rows[0]?.run.kind === "ended", "ended");
		assert.equal(row?.run.kind === "ended" ? row.run.exitCode : undefined, null);
	});
});

describe("an ended program", () => {
	onSharedServer();

	// Page audit (round 2): the host dropped an ended terminal's screen, so each page kept titles itself and two
	// devices (or a reload) named it differently.
	it("keeps its screen, with the title it had last, until its row goes", async () => {
		const terminal = await open();
		await typed(terminal, "printf '\\033]0;kept-title\\007'", "$ ");
		await as(w, w.owner, (terminals, ctx) =>
			until(
				terminals.screens,
				(screens) => screens?.rows.some((each) => each.title === "kept-title") === true,
				within("the title", ctx),
			),
		);
		const page = await attach(terminal);
		page.socket.send(new TextEncoder().encode("exit 0\r"));
		await rowsWhen((rows) => rows[0]?.run.kind === "ended", "ended");
		page.socket.close();
		const screens = await as(w, w.owner, async (terminals, ctx) => {
			const list = await until(terminals.screens, (value) => value !== undefined, within("the screens", ctx));
			return list.rows;
		});
		assert.deepEqual(
			screens.map(({ terminal: id, title }) => ({ id, title })),
			[{ id: terminal, title: "kept-title" }],
		);
	});
});

describe("closing", () => {
	onOwnServer();

	// Page audit (round 2): a close whose kill the machine refused was only logged, and the row went: Kill said done
	// while the program ran on.
	it("refuses a close whose kill the machine refuses, keeping the program and its row", async (t) => {
		const terminal = await open();
		const keep = (await w.server.host.registry(MachineConnections, context)).value;
		const machine = await keep.reach(w.device, ThisDevice.name, context);
		assert.ok(machine?.terminals);
		const close = t.mock.method(machine.terminals, "close", async () => {
			throw Object.assign(new Error("refused"), { code: "EIO" });
		});
		await as(w, w.owner, (terminals, ctx) =>
			refused(terminals.close({ terminal, force: true }, ctx), "unavailable", "killRefused"),
		);
		assert.equal((await rowsWhen(() => true, "the rows")).length, 1, "the row stays");
		assert.equal((await keptOf(w.pi)).length, 1, "the program runs on");
		close.mock.restore();
		await as(w, w.owner, (terminals, ctx) => terminals.close({ terminal, force: true }, ctx));
		await rowsWhen((rows) => rows.length === 0, "the row gone");
	});
});

describe("a reload of the plugin", () => {
	onOwnServer({ copy: true });

	it("keeps the program running and the screen: the new host reattaches it", async () => {
		const terminal = await open();
		await typed(terminal, "MARK=reloaded-$((2+2)); echo $MARK", "reloaded-4");
		const [before] = await keptOf(w.pi);
		const applied = await reloadPlugin(w);
		const [server] = applied.steps.find(({ name }) => name === "server")?.hosts ?? [];
		assert.ok(server?.kind === "reloaded" && server.report.plugins.changed.includes("terminals"), "reloaded");
		assert.deepEqual(server.report.failed, []);
		const [after] = await keptOf(w.pi);
		assert.ok(before?.pid, "the program ran before the reload");
		assert.equal(after?.pid, before.pid, "the same program");
		const page = await eventually(() => attach(terminal));
		try {
			await eventually(
				() => page.text(),
				(text) => text.includes("reloaded-4"),
			);
			page.socket.send(new TextEncoder().encode("echo again-$MARK\r"));
			await eventually(
				() => page.text(),
				(text) => text.includes("again-reloaded-4"),
			);
		} finally {
			page.socket.close();
		}
	});
});

describe("archiving the session", () => {
	onSharedServer();

	it("kills its programs, forgets ended ones and deletes their rows", async () => {
		await open();
		const ended = await open();
		const page = await attach(ended);
		page.socket.send(new TextEncoder().encode("exit 0\r"));
		await page.closed;
		await rowsWhen((rows) => rows.some((row) => row.terminal === ended && row.run.kind === "ended"), "ended");
		assert.equal((await keptIn(w)).length, 2);
		await w.server.host.root(async (ctx) => {
			const things = await thingsStore(w.server.host, ctx);
			await things.setArchived({ parent: w.project, workspace: w.session, archived: true }, ctx);
		}, context);
		await eventually(
			() => keptIn(w),
			(kept) => kept.length === 0,
		);
		// The rows go once every kill is answered: a moment after the machine has none of the terminals any more.
		await eventually(
			() =>
				w.server.host.root(
					async (ctx) =>
						(await ctx.get(TerminalsStore, {})).stored.ofSession.page({ session: w.session }, 10, ctx),
					context,
				),
			(left) => left.items.length === 0,
		);
	});
});
