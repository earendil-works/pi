// `Terminals { session }` (`terminals-object.ts`) and the attach socket (`attach.ts`), on p4's real server through
// this machine's pi-env daemon. Pins: admission is presence in the session (an outsider is denied); every call naming a
// machine checks the machine rule for the caller there (no Use: refused with the rule's message); the attach address
// signs in once, for its terminal only; opening at a place takes its folder or the machine's home, by the machine rule; Use withdrawn while attached closes the socket (`CLOSE_FORBIDDEN`); closing a
// terminal with a job in front of its shell answers busy until forced, then kills it and removes its row, and one on a
// machine that can't tell what is in front (Windows) answers busy with no program, telling the agents so; a rename
// shows in the list; a terminal opens in the shell picked (`profile`), a login shell, and without one in the machine's
// shell for terminals (`MachineProfiles`). Its declaration changes only with its version.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/p4/v1";
import { ThisDevice } from "@earendil-works/p4/v1/environments";
import type { RemoteTerminal, TerminalOptions } from "@earendil-works/p4/v1/server";
import { MachineConnections } from "@earendil-works/p4/v1/server/environments";
import { ids, person, refused, within } from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
import type { TerminalId } from "../contract.ts";
import { Terminals } from "../own.ts";
import { CLOSE_FORBIDDEN } from "../socket-protocol.ts";
import { keptOf } from "./kept-terminals.ts";
import {
	as,
	asAgents,
	attachTo,
	done,
	here,
	keptIn,
	onProfiles,
	profileOf,
	signedIn,
	someone,
	use,
	type World,
	world,
} from "./server-world.ts";

let w: World;

beforeEach(async () => {
	w = await world();
});

afterEach(() => done(w));

/** Opens a terminal in `w`'s session as the owner. */
async function open(): Promise<TerminalId> {
	return (await as(w, w.owner, (terminals, ctx) => terminals.open({ at: here(w), size: { cols: 80, rows: 24 } }, ctx)))
		.terminal;
}

/** The program `pid` runs as it was started, its `argv[0]` first (Linux only: `/proc`). */
async function argvOf(pid: number): Promise<string[]> {
	return (await readFile(`/proc/${pid}/cmdline`, "utf8")).split("\0").filter((part) => part !== "");
}

describe("admission", () => {
	it("denies a person not present in the session", async () => {
		const outsider = await person(w.server, { name: "Mia", in: [] }, context);
		await refused(as(w, outsider, async () => {}));
	});
});

describe("the machine rule", () => {
	it("refuses a person without Use on the machine every call naming it", async () => {
		const terminal = await open();
		const ann = await someone(w, "Ann");
		await use(w, ann, false);
		await as(w, ann, async (terminals, ctx) => {
			await until(terminals.terminals, (list) => list?.rows.length === 1, within("Ann sees the list", ctx));
			await refused(terminals.open({ at: here(w), size: { cols: 80, rows: 24 } }, ctx), "forbidden", "noUse");
			await refused(terminals.attach({ terminal }, ctx), "forbidden", "noUse");
			await refused(terminals.rename({ terminal, name: "mine" }, ctx), "forbidden", "noUse");
			await refused(terminals.close({ terminal, force: true }, ctx), "forbidden", "noUse");
		});
	});

	it("closes an attached socket once Use is withdrawn", async () => {
		const terminal = await open();
		const ann = await signedIn(w, await someone(w, "Ann"));
		await use(w, ann, true);
		const { url } = await as(w, ann, (terminals, ctx) => terminals.attach({ terminal }, ctx));
		const page = await attachTo(w, url);
		await eventually(
			() => page.messages.length,
			(count) => count > 0,
		);
		await use(w, ann, false);
		assert.equal(await page.closed, CLOSE_FORBIDDEN);
	});
});

describe("the attach address", () => {
	it("signs in once, for its terminal only", async () => {
		const terminal = await open();
		const owner = await signedIn(w, w.owner);
		const { url } = await as(w, owner, (terminals, ctx) => terminals.attach({ terminal }, ctx));
		const page = await attachTo(w, url);
		page.socket.close();
		await assert.rejects(attachTo(w, url), /401/);
		const other = await open();
		const { url: second } = await as(w, owner, (terminals, ctx) => terminals.attach({ terminal: other }, ctx));
		const elsewhere = second.replace(other, terminal);
		await assert.rejects(attachTo(w, elsewhere), /401/);
	});

	it("is refused to a caller not signed in through a browser's sign-in", async () => {
		const terminal = await open();
		await as(w, w.owner, (terminals, ctx) => refused(terminals.attach({ terminal }, ctx), "forbidden", "noSignIn"));
	});
});

describe("closing", () => {
	it("answers busy while a job runs in front of the shell, then kills it when forced", async () => {
		const terminal = await open();
		const owner = await signedIn(w, w.owner);
		const { url } = await as(w, owner, (terminals, ctx) => terminals.attach({ terminal }, ctx));
		const page = await attachTo(w, url);
		page.socket.send(new TextEncoder().encode("sleep 600\r"));
		await eventually(
			() => asAgents(w, (tools, ctx) => tools.list({}, ctx)),
			({ windows }) => windows[0]?.foreground === "sleep",
		);
		assert.deepEqual(await as(w, w.owner, (terminals, ctx) => terminals.close({ terminal }, ctx)), {
			kind: "busy",
			program: "sleep",
		});
		assert.deepEqual(await as(w, w.owner, (terminals, ctx) => terminals.close({ terminal, force: true }, ctx)), {
			kind: "closed",
		});
		await page.closed;
		assert.deepEqual(await keptOf(w.pi), []);
		await as(w, w.owner, (terminals, ctx) =>
			until(terminals.terminals, (list) => list?.rows.length === 0, within("the row gone", ctx)),
		);
	});

	it("answers busy with no program where the machine can't tell what is in front of the shell", async (t) => {
		const keep = (await w.server.host.registry(MachineConnections, context)).value;
		const machine = await keep.reach(w.device, ThisDevice.name, context);
		assert.ok(machine?.terminals);
		// The daemon as a Windows machine's answers, for this terminal: Windows has no process groups.
		const start = machine.terminals.open;
		t.mock.method(machine.terminals, "open", async (options: TerminalOptions) => {
			const remote: RemoteTerminal = await start(options);
			t.mock.method(remote, "foreground", async () => ({ kind: "unknown" }));
			return remote;
		});
		const terminal = await open();
		const { windows } = await asAgents(w, (tools, ctx) => tools.list({}, ctx));
		assert.deepEqual([windows[0]?.foreground, windows[0]?.foregroundUnknown], [undefined, true]);
		assert.deepEqual(await as(w, w.owner, (terminals, ctx) => terminals.close({ terminal }, ctx)), {
			kind: "busy",
			program: "",
		});
		assert.deepEqual(await as(w, w.owner, (terminals, ctx) => terminals.close({ terminal, force: true }, ctx)), {
			kind: "closed",
		});
	});

	it("closes a shell at its prompt at once", async () => {
		const terminal = await open();
		assert.deepEqual(await as(w, w.owner, (terminals, ctx) => terminals.close({ terminal }, ctx)), {
			kind: "closed",
		});
		assert.deepEqual(await keptOf(w.pi), []);
	});
});

describe("opening in a shell", () => {
	it(
		"opens the profile picked as a login shell, and without one the machine's shell for terminals",
		{ skip: process.platform !== "linux" && "reads /proc" },
		async () => {
			const bash = await profileOf(w, "bash");
			assert.ok(bash !== undefined, "This device lists bash");
			const size = { cols: 80, rows: 24 };
			const shells = async (count: number) => {
				const kept = await eventually(
					() => keptIn(w),
					(listed) => listed.length === count,
				);
				return Promise.all(kept.map(async ({ pid }) => (await argvOf(pid))[0]));
			};
			// The servers' daemon's default for terminals is `/bin/sh` (`SHELL`).
			await as(w, w.owner, (terminals, ctx) => terminals.open({ at: here(w), size }, ctx));
			assert.deepEqual(await shells(1), ["-sh"], "the machine's default");
			await as(w, w.owner, (terminals, ctx) => terminals.open({ at: here(w), size, profile: bash.id }, ctx));
			assert.deepEqual((await shells(2)).sort(), ["-bash", "-sh"], "the shell picked");
			await onProfiles(w, w.owner, (profiles, ctx) => profiles.choose({ use: "terminals", profile: bash.id }, ctx));
			await as(w, w.owner, (terminals, ctx) => terminals.open({ at: here(w), size }, ctx));
			assert.deepEqual((await shells(3)).sort(), ["-bash", "-bash", "-sh"], "the machine's shell for terminals");
		},
	);
});

describe("opening at a place", () => {
	it("opens at a named folder, or at the machine's home without one", async () => {
		const at = { machine: w.device, folder: ids.folder(w.dir) };
		await as(w, w.owner, (terminals, ctx) => terminals.open({ at, size: { cols: 80, rows: 24 } }, ctx));
		await as(w, w.owner, (terminals, ctx) =>
			terminals.open({ at: { machine: w.device }, size: { cols: 80, rows: 24 } }, ctx),
		);
		const rows = await as(w, w.owner, async (terminals, ctx) => {
			const list = await until(terminals.terminals, (value) => value?.rows.length === 2, within("both", ctx));
			return list.rows;
		});
		assert.deepEqual(
			rows.map(({ location }) => location.folder),
			[w.dir, w.server.home],
		);
	});

	it("refuses a place on a machine the person may not use", async () => {
		const ann = await someone(w, "Ann");
		await use(w, ann, false);
		await as(w, ann, (terminals, ctx) =>
			refused(
				terminals.open({ at: { machine: w.device }, size: { cols: 80, rows: 24 } }, ctx),
				"forbidden",
				"noUse",
			),
		);
	});
});

describe("renaming", () => {
	it("shows the new name in the list", async () => {
		const terminal = await open();
		await as(w, w.owner, async (terminals, ctx) => {
			await terminals.rename({ terminal, name: "server" }, ctx);
			await until(terminals.terminals, (list) => list?.rows[0]?.name === "server", within("the name", ctx));
		});
	});
});

describe("the declaration", () => {
	it("changes only with its version: 4 took open's profile", () => {
		// The fingerprint changes with every change of the members, the version with it (3: the Windows locations).
		const { name, version, fingerprint } = Terminals;
		assert.deepEqual([name, version, fingerprint], ["pi.terminals.terminals", 4, "7459eb7a04d2d847"]);
	});
});
