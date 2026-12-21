// A machine's terminals in its Settings on page stand-ins (`machine-terminals-part.tsx`), the machine's
// `MachineTerminals` served by the test: Kill's question names the row as the list has it now, and goes once the row
// does (killed elsewhere, its session gone); at a phone's width, a kept terminal's session the reader can't see (no
// place of the seed names it) is said in plain text, with nothing to press, and the page sends no `Locate` for it. In a
// browser (`machine-terminals-part.test.ts`): that case's desktop run, through the real store and This device's daemon
// (ERNDL-1768). At a desktop's width: the session's terminal listed under its session by name, the name opening the
// session's arrival address by id (one push: the page finds its path), Kill asked first and sent for that terminal, the
// list then empty. In a browser (`pane.test.ts`, "a machine's terminals in its Settings"): the phone's run with a real
// terminal.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, type EpochMs } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { DESKTOP, ids, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, type StandIn, standInRows } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { MachineTerminalsPart } from "../machine-terminals-part.tsx";
import { MachineTerminalOrder, type MachineTerminalRow, MachineTerminals } from "../own.ts";

const pi = ids.workspace("pi");
const machine = "m1" as MachineId;

/** A lost kept terminal `kept`, numbered `number`. */
const row = (kept: string, number: number): MachineTerminalRow => ({
	kept,
	owner: { kind: "lost" },
	number,
	name: "",
	startedAt: (1000 + number) as EpochMs,
	exitCode: null,
});

describe("a machine's terminals in its Settings", () => {
	let page: PageStandIns;
	const rows = standInRows("kept", MachineTerminalOrder, []);

	beforeEach(async () => {
		rows.set([row("k1", 1), row("k2", 2)]);
		const served: StandIn = {
			serve: (host) =>
				host.serve(
					MachineTerminals,
					(_params, _principal, _admitted, self) => ({
						terminals: rows.list(self, "terminals").value,
						kill: async () => null,
					}),
					{ admit: () => constant(allow({})) },
				),
		};
		page = await pageStandIns(
			{
				tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" },
				builtIns: ["things"],
				serve: [rows, served],
			},
			context,
		);
	});

	afterEach(async () => {
		await page.close(context);
	});

	it("names the terminal on Kill and in the question, following a rename but not a removed row", async () => {
		page.render(<MachineTerminalsPart machine={machine} readOnly={false} workspace={pi} />);
		const kill = await page.screen.findByRole("button", { name: "Kill Terminal 2" });
		await page.user.click(kill);
		await page.screen.findByText("Kill Terminal 2?");
		rows.set([row("k1", 1), { ...row("k2", 2), name: "Build" }]);
		await page.screen.findByText("Kill Build · 2?");
		rows.set([row("k1", 1)]);
		await waitFor(() => assert.ok(document.querySelector("[data-terminals-kept-confirm]") === null));
		rows.set([row("k1", 1), row("k2", 2)]);
		await page.screen.findByRole("button", { name: "Kill Terminal 2" });
		assert.ok(document.querySelector("[data-terminals-kept-confirm]") === null);
		assert.deepEqual(page.errors, []);
	});

	it("asks beside the Kill button and returns focus there on Cancel", async () => {
		page.render(<MachineTerminalsPart machine={machine} readOnly={false} workspace={pi} />);
		const kill = await page.screen.findByRole("button", { name: "Kill Terminal 1" });
		await page.user.click(kill);
		await waitFor(() =>
			assert.ok(document.querySelector('[data-things-confirm-popover][data-terminals-kept-confirm="k1"]')),
		);
		const cancel = await page.screen.findByRole("button", { name: "Cancel" });
		await waitFor(() => assert.ok(document.activeElement === cancel));
		await page.user.click(cancel);
		await waitFor(() => assert.ok(document.activeElement === kill));
		await waitFor(() => assert.ok(document.querySelector("[data-terminals-kept-confirm]") === null));
		assert.deepEqual(page.errors, []);
	});

	it("shows the inherited list without Kill", async () => {
		page.render(<MachineTerminalsPart machine={machine} readOnly workspace={pi} />);
		await page.screen.findByText("Terminal 1");
		assert.ok(document.querySelector("[data-terminals-kept-kill]") === null);
		assert.deepEqual(page.errors, []);
	});

	// Page audit (round 2): the question kept a copy of the row it was opened for, so it stayed (with its old name)
	// after the row was gone.
	it("closes Kill's question once its row is gone from the list", async () => {
		page.render(<MachineTerminalsPart machine={machine} readOnly={false} workspace={pi} />);
		const kill = await waitFor(() => {
			const found = document.querySelector<HTMLElement>('[data-terminals-kept-kill="k1"]');
			assert.ok(found !== null);
			return found;
		});
		await page.user.click(kill);
		await waitFor(() => assert.ok(document.querySelector('[data-terminals-kept-confirm="k1"]') !== null));
		rows.set([row("k2", 2)]);
		await waitFor(() => assert.ok(document.querySelector("[data-terminals-kept-confirm]") === null));
		assert.deepEqual(page.errors, []);
	});
});

describe("a kept terminal's session the reader can't see, on stand-ins (phone)", () => {
	let page: PageStandIns | undefined;

	afterEach(async () => {
		const opened = page;
		page = undefined;
		if (opened === undefined) return;
		try {
			assert.deepEqual(opened.errors, []);
		} finally {
			await opened.close(context);
		}
	});

	it("is named in plain text, nothing to press, no Locate sent", async () => {
		const hidden = ids.session("deploy-fix");
		const rows = standInRows("hidden-kept", MachineTerminalOrder, [
			{ ...row("k1", 1), owner: { kind: "session", session: hidden, live: true } },
		]);
		const served: StandIn = {
			serve: (host) =>
				host.serve(
					MachineTerminals,
					(_params, _principal, _admitted, self) => ({
						terminals: rows.list(self, "terminals").value,
						kill: async () => null,
					}),
					{ admit: () => constant(allow({})) },
				),
		};
		page = await pageStandIns(
			{
				tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" },
				builtIns: ["things"],
				serve: [rows, served],
				viewport: PHONE,
			},
			context,
		);
		page.render(<MachineTerminalsPart machine={machine} readOnly={false} workspace={pi} />);
		const kept = await waitFor(() => {
			const found = document.querySelector<HTMLElement>(
				'[data-terminals-kept-group="session"] [data-terminals-kept]',
			);
			assert.match(found?.textContent ?? "", /a session you can't see/);
			return found!;
		});
		assert.ok(
			kept.querySelector("[data-terminals-kept-session]") === null,
			"nothing to press for a session the reader can't see",
		);
		assert.equal(
			page.frames
				.holds()
				.filter(({ contract, params }) => contract === "pi.things.locate" && params.includes(hidden)).length,
			0,
			"no Locate for the session",
		);
	});
});

describe("a machine's terminals in its Settings, on stand-ins (desktop)", () => {
	let page: PageStandIns | undefined;

	afterEach(async () => {
		const opened = page;
		page = undefined;
		if (opened === undefined) return;
		try {
			assert.deepEqual(opened.errors, []);
		} finally {
			await opened.close(context);
		}
	});

	it("lists the session's terminal with its session, opens the session from its name, and kills it after asking", async () => {
		const session = ids.session("deploy-fix");
		const project = ids.workspace("webshop");
		const rows = standInRows("session-kept", MachineTerminalOrder, [
			{ ...row("k1", 1), owner: { kind: "session", session, live: true } },
		]);
		const served: StandIn = {
			serve: (host, calls) =>
				host.serve(
					MachineTerminals,
					(params, _principal, _admitted, self) => ({
						terminals: rows.list(self, "terminals").value,
						kill: async (args) => {
							calls.record({ contract: MachineTerminals.name, params, method: "kill", args });
							return null;
						},
					}),
					{ admit: () => constant(allow({})) },
				),
		};
		const settings = `/w/${pi}/t/${machine}/settings?app=pi.coding.app`;
		page = await pageStandIns(
			{
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Root",
					children: [
						{
							workspace: project,
							kind: ids.kind("pi.coding.project"),
							name: "webshop",
							children: [{ workspace: session, kind: ids.kind("pi.sessions.session"), name: "Deploy fix" }],
						},
					],
				},
				builtIns: ["things"],
				serve: [rows, served],
				address: settings,
				viewport: DESKTOP,
			},
			context,
		);
		page.render(<MachineTerminalsPart machine={machine} readOnly={false} workspace={pi} />);
		const name = await waitFor(() => {
			const found = document.querySelector<HTMLElement>(
				'[data-terminals-kept-group="session"] [data-terminals-kept="k1"] [data-terminals-kept-session]',
			);
			assert.equal(found?.textContent, "Deploy fix", "the session by name");
			return found!;
		});
		const moves = page.log.moves.length;
		await page.user.click(name);
		await waitFor(() => assert.ok(page!.log.moves.length > moves, "the name pressed opens"));
		assert.deepEqual(
			page.log.moves.slice(moves),
			[{ kind: "push", to: `/at/w/${session}` }],
			"the session's arrival address, by id, one push",
		);
		page.back();
		await page.user.click(
			await waitFor(() => {
				const found = document.querySelector<HTMLElement>('[data-terminals-kept-kill="k1"]');
				assert.ok(found !== null, "Kill there");
				return found;
			}),
		);
		await page.user.click(
			await waitFor(() => {
				const found = document.querySelector<HTMLElement>(
					'[data-terminals-kept-confirm="k1"] [data-things-confirm-go]',
				);
				assert.ok(found !== null, "Kill asked first");
				return found;
			}),
		);
		await waitFor(() =>
			assert.deepEqual(
				page!.log.calls.map(({ method, args }) => ({ method, args })),
				[{ method: "kill", args: { kept: "k1" } }],
				"that terminal killed",
			),
		);
		rows.set([]);
		await waitFor(() => assert.ok(document.querySelector("[data-terminals-kept-none]") !== null, "none left"));
	});
});
