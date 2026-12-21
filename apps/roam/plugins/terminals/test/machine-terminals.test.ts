// `MachineTerminals { workspace, machine }` (`machine-terminals.ts`), on Pi Roam's real server through this machine's
// pi-env daemon. Pins: the machine rule admits (a person without Use on the machine, Read alone included, is denied,
// and loses the hold once Use is withdrawn); a live session's terminal is listed as the session's (live), with its
// number; a kept terminal no row holds is listed as lost, with what its tag says, and a kill ends it on the machine; a
// kill of a session's terminal ends it as its close does (its row removed).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	isChordError,
	type PiRoamPrincipal,
	type Reference,
	until,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { openTerminal } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections } from "@earendil-works/pi-roam/v1/server/environments";
import { ids, person, refused, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { daemonConnection } from "../../../test/kept-terminals.ts";
import { BY, type Person } from "../../../test/things/kind-server.ts";
import { eventually } from "../../../test/until.ts";
import { type MachineTerminalRow, MachineTerminals } from "../own.ts";
import { keptOf, scopeOf } from "./kept-terminals.ts";
import { as, done, here, type World, world } from "./server-world.ts";

let w: World;

beforeEach(async () => {
	w = await world();
});

afterEach(() => done(w));

/** Runs `fn` with `MachineTerminals` of This device, reached from Pi, held as `who`. */
function onDevice<T>(
	who: PiRoamPrincipal,
	fn: (terminals: Reference<typeof MachineTerminals>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
): Promise<T> {
	return w.server.host.root(
		async (ctx) => fn(await ctx.get(MachineTerminals, { workspace: w.pi, machine: w.device }), ctx),
		context,
		{ principal: who },
	);
}

/** Gives `who` a row on This device in Pi: Editor (Use) or Participant (Read alone: they may only watch there). */
async function onDeviceRole(who: Person, role: "editor" | "participant"): Promise<void> {
	await w.server.host.root(async (ctx) => {
		const party = { kind: "person", person: who.person } as const;
		await (await thingsStore(w.server.host, ctx)).setRole(
			{ workspace: w.pi, thing: w.device, party, role, source: BY, by: BY },
			ctx,
		);
	}, context);
}

/** What reading the list throws once its read failed; `undefined` while it has rows or hasn't been read yet. */
function failureOf(terminals: Reference<typeof MachineTerminals>): unknown {
	try {
		void terminals.terminals.value;
		return undefined;
	} catch (error) {
		return isChordError(error) && error.code === "not_ready" ? undefined : error;
	}
}

/** The listed rows once `done` holds for them. */
function listedWhen(
	terminals: Reference<typeof MachineTerminals>,
	done: (rows: readonly MachineTerminalRow[]) => boolean,
	ctx: Ctx,
): Promise<readonly MachineTerminalRow[]> {
	return until(
		terminals.terminals,
		(list) => list !== undefined && done(list.rows),
		within("the listed terminals", ctx),
	).then((list) => list.rows);
}

describe("the machine rule", () => {
	it("denies a person with Read alone on the machine, and ends the hold once Use is withdrawn", async () => {
		const ann = await person(w.server, { name: "Ann", in: [w.pi] }, context);
		await onDeviceRole(ann, "participant");
		await refused(
			onDevice(ann, async () => {}),
			"forbidden",
		);
		await onDeviceRole(ann, "editor");
		await onDevice(ann, async (terminals, ctx) => {
			await listedWhen(terminals, () => true, ctx);
			await onDeviceRole(ann, "participant");
			await until(terminals.state, (state) => state.kind === "failed", within("denied", ctx));
		});
	});
});

describe("the list", () => {
	it("lists a live session's terminal as the session's, numbered and named", async () => {
		await as(w, w.owner, (terminals, ctx) =>
			terminals.open({ at: here(w), name: "server", size: { cols: 80, rows: 24 } }, ctx),
		);
		const [row] = await onDevice(w.owner, (terminals, ctx) =>
			listedWhen(terminals, (rows) => rows.length === 1, ctx),
		);
		assert.deepEqual(
			{ number: row?.number, name: row?.name, folder: row?.folder, exitCode: row?.exitCode, owner: row?.owner },
			{
				number: 1,
				name: "server",
				folder: w.dir,
				exitCode: null,
				owner: { kind: "session", session: w.session, live: true },
			},
		);
	});

	it("lists a kept terminal no row holds as lost, and a kill ends it on the machine", async () => {
		await daemonConnection(async (connection) => {
			const tag = {
				owner: { kind: "session", session: ids.session("gone") },
				terminal: "orphan",
				number: 3,
				name: "old",
				folder: "/old",
			};
			const orphan = await openTerminal(connection, {
				cwd: w.dir,
				argv: ["/bin/sh"],
				cols: 80,
				rows: 24,
				keep: { scope: scopeOf(w.pi), tag },
				onData: () => {},
			});
			orphan.detach();
			await onDevice(w.owner, async (terminals, ctx) => {
				const [row] = await listedWhen(terminals, (rows) => rows.length === 1, ctx);
				assert.deepEqual(
					{ kept: row?.kept, number: row?.number, name: row?.name, folder: row?.folder, owner: row?.owner },
					{ kept: orphan.kept, number: 3, name: "old", folder: "/old", owner: { kind: "lost" } },
				);
				await terminals.kill({ kept: orphan.kept as string }, ctx);
				await listedWhen(terminals, (rows) => rows.length === 0, ctx);
			});
			assert.deepEqual(await keptOf(w.pi), []);
		});
	});

	it("kills a session's terminal as its close does: its row goes too", async () => {
		await as(w, w.owner, (terminals, ctx) => terminals.open({ at: here(w), size: { cols: 80, rows: 24 } }, ctx));
		await onDevice(w.owner, async (terminals, ctx) => {
			const [row] = await listedWhen(terminals, (rows) => rows.length === 1, ctx);
			await terminals.kill({ kept: row!.kept }, ctx);
			await listedWhen(terminals, (rows) => rows.length === 0, ctx);
		});
		await as(w, w.owner, (terminals, ctx) =>
			until(terminals.terminals, (list) => list?.rows.length === 0, within("the row gone", ctx)),
		);
	});

	// Page audit (round 2): a kill with no live host or no reach returned as done, and the machine's refusal of a lost
	// terminal's kill went nowhere.
	it("refuses a kill the machine refuses, the terminal still listed", async (t) => {
		await as(w, w.owner, (terminals, ctx) => terminals.open({ at: here(w), size: { cols: 80, rows: 24 } }, ctx));
		const keep = (await w.server.host.registry(MachineConnections, context)).value;
		const machine = await keep.reach(w.device, ThisDevice.name, context);
		assert.ok(machine?.terminals);
		const close = t.mock.method(machine.terminals, "close", async () => {
			throw Object.assign(new Error("refused"), { code: "EIO" });
		});
		await onDevice(w.owner, async (terminals, ctx) => {
			const [row] = await listedWhen(terminals, (rows) => rows.length === 1, ctx);
			await refused(terminals.kill({ kept: row!.kept }, ctx), "unavailable", "killRefused");
			assert.equal((await listedWhen(terminals, () => true, ctx)).length, 1);
		});
		close.mock.restore();
	});

	// Page audit (round 2): a read that failed kept the first, empty list: Settings said no terminal runs there.
	it("fails the list with the machine's words when it can't be read, never an empty one", async (t) => {
		const keep = (await w.server.host.registry(MachineConnections, context)).value;
		const machine = await keep.reach(w.device, ThisDevice.name, context);
		assert.ok(machine?.terminals);
		const list = t.mock.method(machine.terminals, "list", async () => {
			throw Object.assign(new Error("refused"), { code: "EIO" });
		});
		await onDevice(w.owner, async (terminals, ctx) => {
			// A watch waits through a failure before the first value (Chord, ERNDL-1797) and keeps the list followed;
			// meanwhile no rows come (never an empty list) and a read throws the machine's failure.
			const waiting = withCancel(ctx);
			const watched = terminals.terminals.watch(waiting.context).then(
				() => "opened",
				() => "ended",
			);
			const failure = await eventually(
				() => failureOf(terminals),
				(error) => error !== undefined,
			);
			assert.ok(
				failure instanceof Error && failure.message === "refused",
				`the machine's words: ${String(failure)}`,
			);
			waiting.cancel(new Error("seen"));
			assert.equal(await watched, "ended", "no rows came");
		});
		list.mock.restore();
		// The source's failure is the server's to report, once per episode: the one error this case expects.
		const errors = w.server.errors as unknown[];
		const at = w.server.errors.findIndex(
			(error) =>
				error.kind === "host" &&
				error.error.kind === "follow_failed" &&
				error.error.object.startsWith("pi.terminals.kept-rows"),
		);
		assert.ok(at >= 0, "the failed read reported");
		// The server's error log is the test's to read; this case takes out the one it caused.
		errors.splice(at, 1);
	});
});
