// A machine's terminals in its Settings in a page (`machine-terminals-part.tsx`), This device's, real ones the owner opened
// in a session: Kill's question names the row as the list has it now, and goes once the row does (killed elsewhere); at a
// phone's width, a terminal's session the reader can't see is said in plain text, with nothing to press, and the page
// sends no `Locate` for it. In a browser (`machine-terminals-part.test.ts`): that case's desktop run (ERNDL-1768). At a
// desktop's width: the session's terminal listed under its session by name, the name opening the session's arrival address
// by id (one push: the page finds its path), Kill asked first and sent for that terminal, the list then empty. In a browser
// (`pane.test.ts`, "a machine's terminals in its Settings"): the phone's run in the whole page.
// roam-test: server plugins/terminals/test/terminals.server.ts

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { FolderPath, SessionId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { homeFolder } from "../../../test/component-world.node.ts";
import { absent, gone, present, worldPage } from "../../../test/world-page.tsx";
import type { TerminalId } from "../contract.ts";
import { MachineTerminalsPart } from "../machine-terminals-part.tsx";
import { MachineTerminals } from "../own.ts";
import { killKept, openTerminal, renameTerminal } from "./terminals-case.node.ts";
import { sessionAt, thisDevice } from "./terminals-page.tsx";

/** The page, the session whose terminals This device keeps, and those in order. */
type Opened = {
	readonly page: ComponentPage;
	readonly machine: MachineId;
	readonly session: SessionId;
	readonly open: () => Promise<TerminalId>;
	readonly terminals: readonly TerminalId[];
};

/**
 * This device's page with `count` terminals of Deploy fix, a session in the place webshop below Pi; read by the owner, or
 * by a Visitor of Pi shut out of webshop (`hidden`).
 */
function opened(count: number, viewport: Viewport = DESKTOP, hidden = false): Promise<Opened> {
	return worldPage({ as: hidden ? "editor" : "owner", builtIns: ["things"], viewport }, async (tree) => {
		const { pi, place, role } = tree;
		const machine = await thisDevice(tree);
		const where = { machine, folder: (await homeFolder("work")) as FolderPath };
		const webshop = await place("webshop", pi);
		const session = await sessionAt(tree, webshop, "Deploy fix", where);
		const open = () => openTerminal(pi, session, where);
		const terminals: TerminalId[] = [];
		for (let made = 0; made < count; made++) terminals.push(await open());
		if (hidden) {
			await role(pi, "editor");
			await role(webshop, "none");
		}
		return { machine, session, open, terminals, address: `/w/${pi}/t/${machine}/settings?app=pi.coding.app` };
	});
}

/** Draws the machine's terminals, `readOnly` or not. */
const draw = ({ page, machine }: Opened, readOnly = false) =>
	page.render(<MachineTerminalsPart machine={machine} readOnly={readOnly} workspace={page.pi} />);

/** The terminals listed with a Kill, in order. */
const listed = () =>
	Array.from(
		document.querySelectorAll<HTMLElement>("[data-terminals-kept-kill]"),
		(kill) => kill.dataset.terminalsKeptKill!,
	);

/** The owner kills `kept` on another page. */
const killElsewhere = ({ page, machine }: Opened, kept: string) => killKept(page.pi, machine, kept);

/** The arguments of the page's calls that kill. */
const kills = ({ page }: Opened) =>
	page.calls.log
		.filter(({ contract, method }) => contract === MachineTerminals.name && method === "kill")
		.map(({ args }) => args[0]);

describe("a machine's terminals in its Settings", () => {
	it("names the terminal on Kill and in the question, following a rename but not a removed row", async () => {
		const world = await opened(3);
		const { page, session, terminals, open } = world;
		draw(world);
		await page.user.click(await page.screen.findByRole("button", { name: "Kill Terminal 2" }));
		await page.screen.findByText("Kill Terminal 2?");
		const [first, second, third] = listed();
		// The machine is read every 5 s, and at once after a kill: another person's.
		await renameTerminal(session, terminals[1]!, "Build");
		await killElsewhere(world, third!);
		await page.screen.findByText("Kill Build · 2?");
		await killElsewhere(world, second!);
		await gone("[data-terminals-kept-confirm]");
		// Another comes.
		await open();
		await killElsewhere(world, first!);
		await waitFor(() => assert.ok(listed().length === 1 && !listed().includes(first), "the new one listed"));
		assert.ok(absent("[data-terminals-kept-confirm]"));
	});

	it("asks beside the Kill button and returns focus there on Cancel", async () => {
		const world = await opened(2);
		const { page } = world;
		draw(world);
		const kill = await page.screen.findByRole("button", { name: "Kill Terminal 1" });
		await page.user.click(kill);
		await present("[data-things-confirm-popover][data-terminals-kept-confirm]");
		const cancel = await page.screen.findByRole("button", { name: "Cancel" });
		await waitFor(() => assert.ok(document.activeElement === cancel));
		await page.user.click(cancel);
		await waitFor(() => assert.ok(document.activeElement === kill));
		await gone("[data-terminals-kept-confirm]");
	});

	it("shows the inherited list without Kill", async () => {
		const world = await opened(1);
		draw(world, true);
		await world.page.screen.findByText("Terminal 1");
		await world.page.loaded();
		assert.ok(absent("[data-terminals-kept-kill]"));
	});

	// Page audit (round 2): the question kept a copy of the row it was opened for, so it stayed (with its old name)
	// after the row was gone.
	it("closes Kill's question once its row is gone from the list", async () => {
		const world = await opened(2);
		const { page } = world;
		draw(world);
		await page.user.click(await page.screen.findByRole("button", { name: "Kill Terminal 1" }));
		await present("[data-terminals-kept-confirm]");
		await killElsewhere(world, listed()[0]!);
		await gone("[data-terminals-kept-confirm]");
		assert.equal(listed().length, 1, "the other one still listed");
	});
});

describe("a kept terminal's session the reader can't see (phone)", () => {
	it("is named in plain text, nothing to press, no Locate sent", async () => {
		const world = await opened(1, PHONE, true);
		const { page, session } = world;
		draw(world);
		const kept = await waitFor(() => {
			const found = document.querySelector<HTMLElement>(
				'[data-terminals-kept-group="session"] [data-terminals-kept]',
			);
			assert.match(found?.textContent ?? "", /a session you can't see/);
			return found!;
		});
		await page.loaded();
		assert.ok(
			kept.querySelector("[data-terminals-kept-session]") === null,
			"nothing to press for a session the reader can't see",
		);
		assert.equal(
			page.frames
				.holds()
				.filter(({ contract, params }) => contract === "pi.things.locate" && params.includes(session)).length,
			0,
			"no Locate for the session",
		);
	});
});

describe("a machine's terminals in its Settings (desktop)", () => {
	it("lists the session's terminal with its session, opens the session from its name, and kills it after asking", async () => {
		const world = await opened(1);
		const { page, session } = world;
		draw(world);
		const name = await waitFor(() => {
			const found = document.querySelector<HTMLElement>(
				'[data-terminals-kept-group="session"] [data-terminals-kept] [data-terminals-kept-session]',
			);
			assert.equal(found?.textContent, "Deploy fix", "the session by name");
			return found!;
		});
		await page.loaded();
		const moves = page.moves.length;
		await page.user.click(name);
		await waitFor(() => assert.ok(page.moves.length > moves, "the name pressed opens"));
		assert.deepEqual(
			page.moves.slice(moves),
			[{ kind: "push", to: `/at/w/${session}` }],
			"the session's arrival address, by id, one push",
		);
		history.back();
		const kill = await present("[data-terminals-kept-kill]");
		const kept = kill.dataset.terminalsKeptKill;
		await page.user.click(kill);
		await page.user.click(await present(`[data-terminals-kept-confirm="${kept}"] [data-things-confirm-go]`));
		await present("[data-terminals-kept-none]");
		assert.deepEqual(kills(world), [{ kept }], "that terminal killed");
	});
});
