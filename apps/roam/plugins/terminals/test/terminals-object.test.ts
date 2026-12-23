// `Terminals { session }` (`terminals-object.ts`) and the attach socket (`attach.ts`), on Pi Roam's real server through
// this machine's pi-env daemon. Pins: admission is presence in the session (an outsider is denied); opening, closing,
// renaming, sizing and colouring need Use on the terminal's machine there, attaching Read (refused with the machine
// rule's message); a person with Read alone watches: their keys never reach the program; every access withdrawn while
// attached closes the socket for good (`CLOSE_FORBIDDEN`), a change between Use and Read closes it to be attached again
// (`CLOSE_ACCESS`); the attach address signs in once, for its terminal only; opening at a place takes its folder or the
// machine's home, by the machine rule; closing a terminal with a job in front of its shell answers busy until forced,
// then kills it and removes its row, and one on a machine that can't tell what is in front (Windows) answers busy with
// no program, telling the agents so, and one cut while it asked the machine (its caller left the session) kills
// nothing, as an open cut while it placed its folder opens nothing; a rename shows in the list; a resize reaches every
// attached page. Its declaration changes only with its version.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { RemoteTerminal, TerminalOptions } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections } from "@earendil-works/pi-roam/v1/server/environments";
import { ids, person, refused, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { BY, type Person } from "../../../test/things/kind-server.ts";
import { eventually } from "../../../test/until.ts";
import type { TerminalId } from "../contract.ts";
import { Terminals } from "../own.ts";
import { CLOSE_ACCESS, CLOSE_FORBIDDEN } from "../socket-protocol.ts";
import { keptOf } from "./kept-terminals.ts";
import {
	type Attached,
	access,
	as,
	asAgents,
	attachTo,
	done,
	here,
	signedIn,
	someone,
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

describe("admission", () => {
	it("denies a person not present in the session", async () => {
		const outsider = await person(w.server, { name: "Mia", in: [] }, context);
		await refused(as(w, outsider, async () => {}));
	});
});

describe("the machine rule", () => {
	it("lets a person with Read alone attach, and refuses them opening, renaming, closing, sizing and colouring", async () => {
		const terminal = await open();
		const ann = await signedIn(w, await someone(w, "Ann"));
		await access(w, ann, "read");
		await as(w, ann, async (terminals, ctx) => {
			await until(terminals.terminals, (list) => list?.rows.length === 1, within("Ann sees the list", ctx));
			await refused(terminals.open({ at: here(w), size: { cols: 80, rows: 24 } }, ctx), "forbidden", "noUse");
			await refused(terminals.rename({ terminal, name: "mine" }, ctx), "forbidden", "noUse");
			await refused(terminals.close({ terminal, force: true }, ctx), "forbidden", "noUse");
			const fit = { kind: "fit" } as const;
			await refused(terminals.resize({ terminal, cols: 100, rows: 30, by: fit }, ctx), "forbidden", "noUse");
			await refused(terminals.theme({ terminal, foreground: 0, background: 0xffffff }, ctx), "forbidden", "noUse");
			assert.ok((await terminals.attach({ terminal }, ctx)).url.includes(terminal));
		});
	});

	it("refuses a person with no access to the machine every call naming it, attaching too", async () => {
		const terminal = await open();
		const ann = await signedIn(w, await someone(w, "Ann"));
		await access(w, ann, "none");
		await as(w, ann, async (terminals, ctx) => {
			await until(terminals.terminals, (list) => list?.rows.length === 1, within("Ann sees the list", ctx));
			await refused(terminals.attach({ terminal }, ctx), "forbidden", "notHere");
			await refused(terminals.close({ terminal, force: true }, ctx), "forbidden", "notHere");
		});
	});

	it("never passes the keys of a person with Read alone to the program", async () => {
		const terminal = await open();
		const ann = await signedIn(w, await someone(w, "Ann"));
		await access(w, ann, "read");
		const watching = await attachAs(ann, terminal);
		watching.socket.send(new TextEncoder().encode("echo WATCHER\r"));
		const owner = await attachAs(await signedIn(w, w.owner), terminal);
		// What the shell prints, not what it echoes: the arithmetic is the shell's.
		owner.socket.send(new TextEncoder().encode("echo OWNER-$((1+1))\r"));
		await eventually(
			() => owner.text(),
			(text) => text.includes("OWNER-2"),
		);
		assert.ok(!owner.text().includes("WATCHER"), "the watcher's keys never reached the shell");
		await eventually(
			() => watching.text(),
			(text) => text.includes("OWNER-2"),
		);
	});

	it("closes an attached socket for good once every access is withdrawn", async () => {
		const terminal = await open();
		const ann = await signedIn(w, await someone(w, "Ann"));
		await access(w, ann, "read");
		const page = await attachAs(ann, terminal);
		await access(w, ann, "none");
		assert.equal(await page.closed, CLOSE_FORBIDDEN);
	});

	it("closes an attached socket to be attached again when Use becomes Read", async () => {
		const terminal = await open();
		const ann = await signedIn(w, await someone(w, "Ann"));
		await access(w, ann, "use");
		const page = await attachAs(ann, terminal);
		await access(w, ann, "read");
		assert.equal(await page.closed, CLOSE_ACCESS);
	});
});

/** Takes `who` (put into the project by `someone`) out of it, so out of the session. */
async function leave(who: Person): Promise<void> {
	await w.server.host.root(async (ctx) => {
		const party = { kind: "person", person: who.person } as const;
		await (await thingsStore(w.server.host, ctx)).setRole(
			{ workspace: w.project, party, role: "none", source: BY, by: BY },
			ctx,
		);
	}, context);
}

/** `who`'s page attached to `terminal`, once its first message (the snapshot) is in. */
async function attachAs(who: Parameters<typeof as>[1], terminal: TerminalId): Promise<Attached> {
	const { url } = await as(w, who, (terminals, ctx) => terminals.attach({ terminal }, ctx));
	const page = await attachTo(w, url);
	await eventually(
		() => page.messages.length,
		(count) => count > 0,
	);
	return page;
}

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

	it("kills nothing for a close cut while it asked the machine, its caller having left the session", async (t) => {
		const keep = (await w.server.host.registry(MachineConnections, context)).value;
		const machine = await keep.reach(w.device, ThisDevice.name, context);
		assert.ok(machine?.terminals);
		// The machine's answer of what runs in front of the shell held back until the case lets it go.
		let answer: (() => void) | undefined;
		const asked = new Promise<void>((resolve) => {
			const start = machine.terminals!.open;
			t.mock.method(machine.terminals!, "open", async (options: TerminalOptions) => {
				const remote: RemoteTerminal = await start(options);
				const foreground = remote.foreground.bind(remote);
				t.mock.method(remote, "foreground", async () => {
					resolve();
					await new Promise<void>((go) => {
						answer = go;
					});
					return foreground();
				});
				return remote;
			});
		});
		const terminal = await open();
		const ann = await someone(w, "Ann");
		try {
			await as(w, ann, async (terminals, ctx) => {
				const closing = terminals.close({ terminal }, ctx);
				closing.catch(() => {});
				await asked;
				await leave(ann);
				await assert.rejects(closing, /not present in this session/);
			});
		} finally {
			answer?.();
		}
		assert.equal((await keptOf(w.pi)).length, 1, "the terminal still runs");
		await as(w, w.owner, (terminals, ctx) =>
			until(terminals.terminals, (list) => list?.rows[0]?.terminal === terminal, within("its row", ctx)),
		);
	});

	it("closes a shell at its prompt at once", async () => {
		const terminal = await open();
		// A shell still reading its profile runs programs of its own (`locale`): busy until its prompt is out.
		const owner = await signedIn(w, w.owner);
		const { url } = await as(w, owner, (terminals, ctx) => terminals.attach({ terminal }, ctx));
		const page = await attachTo(w, url);
		await eventually(
			() => page.text(),
			(text) => text.includes("$ "),
		);
		page.socket.close();
		assert.deepEqual(await as(w, w.owner, (terminals, ctx) => terminals.close({ terminal }, ctx)), {
			kind: "closed",
		});
		assert.deepEqual(await keptOf(w.pi), []);
	});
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

	it("opens nothing for an open cut while it placed the folder, its caller having left the session", async (t) => {
		const keep = (await w.server.host.registry(MachineConnections, context)).value;
		const machine = await keep.reach(w.device, ThisDevice.name, context);
		assert.ok(machine !== undefined);
		// Placing the folder of the first open held back until the case lets it go.
		let place: (() => void) | undefined;
		const placing = new Promise<void>((resolve) => {
			const canonical = machine.env.canonicalPath.bind(machine.env);
			t.mock.method(machine.env, "canonicalPath", async (...args: Parameters<typeof canonical>) => {
				if (place === undefined) {
					const held = new Promise<void>((go) => {
						place = go;
					});
					resolve();
					await held;
				}
				return canonical(...args);
			});
		});
		const ann = await someone(w, "Ann");
		try {
			await as(w, ann, async (terminals, ctx) => {
				const opening = terminals.open({ at: here(w), size: { cols: 80, rows: 24 } }, ctx);
				opening.catch(() => {});
				await placing;
				await leave(ann);
				await assert.rejects(opening, /not present in this session/);
			});
		} finally {
			place?.();
		}
		// An open asked after the release has more to do than what the cut one had left: once its row is there, the cut
		// one's would be too.
		const later = await open();
		await as(w, w.owner, async (terminals, ctx) => {
			const list = await until(terminals.terminals, (value) => value?.rows.length === 1, within("its row", ctx));
			assert.deepEqual(
				list.rows.map((row) => row.terminal),
				[later],
				"a cut open wrote a row",
			);
		});
		assert.equal((await keptOf(w.pi)).length, 1, "a cut open started a shell");
	});

	it("refuses a place on a machine the person may only watch", async () => {
		const ann = await someone(w, "Ann");
		await access(w, ann, "read");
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

describe("resizing", () => {
	it("sizes the terminal for every attached page, a watcher's too", async () => {
		const terminal = await open();
		const ann = await signedIn(w, await someone(w, "Ann"));
		await access(w, ann, "read");
		const page = await attachAs(ann, terminal);
		await as(w, w.owner, (terminals, ctx) =>
			terminals.resize({ terminal, cols: 100, rows: 30, by: { kind: "fit" } }, ctx),
		);
		await eventually(
			() =>
				page.messages.some((message) => {
					const sent = message as { readonly type?: string; readonly cols?: number; readonly rows?: number };
					return sent.type === "size" && sent.cols === 100 && sent.rows === 30;
				}),
			(yes) => yes,
		);
	});
});

describe("the declaration", () => {
	it("changes only with its version: 1 has the resize and theme methods", () => {
		const { name, version, fingerprint } = Terminals;
		assert.deepEqual([name, version, fingerprint], ["pi.terminals.terminals", 1, "c80403a6f00180c1"]);
	});
});
