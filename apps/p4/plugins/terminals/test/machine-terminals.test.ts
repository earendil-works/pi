// `MachineTerminals { workspace, machine }` (`machine-terminals.ts`), on p4's real server through this machine's pi-env
// daemon. Pins: the machine rule admits (a person without Use on the machine is denied, and loses the hold once Use is
// withdrawn); a live session's terminal is listed as the session's, with its number and the session's name; a kept
// terminal no row holds is listed as lost, with what its tag says, and a kill ends it on the machine; a kill of a
// session's terminal ends it as its close does (its row removed).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type P4Principal,
	type Reference,
	until,
} from "@earendil-works/p4/v1";
import { Connection, openTerminal, piEnvDaemons } from "@earendil-works/p4/v1/server";
import { ids, person } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../../../src/things/contract.server.ts";
import { BY, type Person, refused } from "../../../test/things/kind-server.ts";
import { within } from "../../../test/until.ts";
import { type MachineTerminalRow, MachineTerminals } from "../contract.ts";
import { as, done, keptOf, scopeOf, type World, world } from "./server-world.ts";

let w: World;

beforeEach(async () => {
	w = await world();
});

afterEach(() => done(w));

/** Runs `fn` with `MachineTerminals` of This device, reached from Pi, held as `who`. */
function onDevice<T>(
	who: P4Principal,
	fn: (terminals: Reference<typeof MachineTerminals>, ctx: Ctx<P4Principal>) => Promise<T>,
): Promise<T> {
	return w.server.host.root(
		async (ctx) => fn(await ctx.get(MachineTerminals, { workspace: w.pi, machine: w.device }), ctx),
		context,
		{ principal: who },
	);
}

/** Gives `who` a row on This device in Pi: Participant (Use) or Viewer (no Use). */
async function onDeviceRole(who: Person, role: "participant" | "viewer"): Promise<void> {
	await w.server.host.root(async (ctx) => {
		const party = { kind: "person", person: who.person } as const;
		await (await ctx.get(ThingsStore, {})).setRole(
			{ workspace: w.pi, thing: w.device, party, role, source: BY, by: BY },
			ctx,
		);
	}, context);
}

/** The listed rows once `done` holds for them. */
function listedWhen(
	terminals: Reference<typeof MachineTerminals>,
	done: (rows: readonly MachineTerminalRow[]) => boolean,
	ctx: Ctx,
): Promise<readonly MachineTerminalRow[]> {
	return until(terminals.terminals, (rows) => rows !== undefined && done(rows), within("the listed terminals", ctx));
}

describe("the machine rule", () => {
	it("denies a person without Use on the machine, and ends the hold once Use is withdrawn", async () => {
		const ann = await person(w.server, { name: "Ann", in: [w.pi] }, context);
		await onDeviceRole(ann, "viewer");
		await refused(
			onDevice(ann, async () => {}),
			"forbidden",
		);
		await onDeviceRole(ann, "participant");
		await onDevice(ann, async (terminals, ctx) => {
			await listedWhen(terminals, () => true, ctx);
			await onDeviceRole(ann, "viewer");
			await until(terminals.state, (state) => state.kind === "failed", within("denied", ctx));
		});
	});
});

describe("the list", () => {
	it("lists a live session's terminal as the session's, numbered and named", async () => {
		await as(w, w.owner, (terminals, ctx) => terminals.open({ name: "server", size: { cols: 80, rows: 24 } }, ctx));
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
				owner: { kind: "session", session: w.session, name: "Deploy fix", live: true },
			},
		);
	});

	it("lists a kept terminal no row holds as lost, and a kill ends it on the machine", async () => {
		const connection = new Connection({ command: [piEnvDaemons().local as string] });
		try {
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
		} finally {
			connection.close();
		}
	});

	it("kills a session's terminal as its close does: its row goes too", async () => {
		await as(w, w.owner, (terminals, ctx) => terminals.open({ size: { cols: 80, rows: 24 } }, ctx));
		await onDevice(w.owner, async (terminals, ctx) => {
			const [row] = await listedWhen(terminals, (rows) => rows.length === 1, ctx);
			await terminals.kill({ kept: row!.kept }, ctx);
			await listedWhen(terminals, (rows) => rows.length === 0, ctx);
		});
		await as(w, w.owner, (terminals, ctx) =>
			until(terminals.terminals, (list) => list?.rows.length === 0, within("the row gone", ctx)),
		);
	});
});
