// Open terminal and New terminal (`side-commands.tsx`) on page stand-ins: the Terminals pane's side entry's commands,
// mounted as a session view with a side area mounts them, in its command scope. Open terminal opens the pane through
// that view's area; New terminal opens a terminal where the session works (`Terminals.open` at its location, the
// default size, the page's scheme) and shows it, also from its key (Ctrl+Shift+T here); with the session working
// nowhere, or for a person who may only watch on its machine (Read), it isn't offered. The platform is Windows here, so
// `mod` is Ctrl.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, ordered, sessionOf } from "@earendil-works/pi-roam/v1";
import type { MachineAccess, MachineId } from "@earendil-works/pi-roam/v1/environments";
import { AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	standIn,
	standInRows,
} from "@earendil-works/pi-roam/v1/testing/page";
import { CommandScope } from "@earendil-works/pi-roam/v1/web";
import { useMachines } from "@earendil-works/pi-roam/v1/web/environments";
import { waitFor } from "@testing-library/dom";
import { openMenu, pickRow, piKeysStandIn, menuRows as rows } from "../../../test/command-menu-rows.ts";
import type { TerminalId } from "../contract.ts";
import { TerminalRow, TerminalScreenOrder, Terminals } from "../own.ts";
import { useSessionWhere } from "../session-location.ts";
import { TerminalsCommands } from "../side-commands.tsx";
import terminalsWeb from "../web.tsx";
import { machineRow, machinesStandIn } from "./machines-stand-in.ts";

const pi = ids.workspace("pi");
const session = ids.workspace("session");
const agent = ids.thing("agent", AgentKind);
const where = { machine: "slayer", folder: "/home/a/pi" } as never;
const opened = "t9" as TerminalId;

/** What the pane was asked to show: `undefined` for the pane where it was. */
const shown: (TerminalId | undefined)[] = [];

/** The session's terminals: none listed; `open` answers `t9` (the case's `answers`). */
const TERMINALS: StandIn = {
	serve: (host, calls) => {
		const rows = standInRows("terminals", ordered(TerminalRow, { key: ["terminal"], order: ["number"] }), []);
		const screens = standInRows("screens", TerminalScreenOrder, []);
		rows.serve(host);
		screens.serve(host);
		host.serve(
			Terminals,
			(params, _principal, _admitted, self) => ({
				terminals: rows.list(self, "terminals").value as never,
				screens: screens.list(self, "screens").value as never,
				open: (args, ctx) => calls.answer({ contract: Terminals.name, params, method: "open", args }, ctx),
				attach: (args, ctx) => calls.answer({ contract: Terminals.name, params, method: "attach", args }, ctx),
				close: (args, ctx) => calls.answer({ contract: Terminals.name, params, method: "close", args }, ctx),
				rename: (args, ctx) => calls.answer({ contract: Terminals.name, params, method: "rename", args }, ctx),
				resize: (args, ctx) => calls.answer({ contract: Terminals.name, params, method: "resize", args }, ctx),
				theme: (args, ctx) => calls.answer({ contract: Terminals.name, params, method: "theme", args }, ctx),
			}),
			{ admit: () => constant(allow({})) },
		);
	},
};

/**
 * The view: a button to put the focus inside, where the session works and whether its machines are in (a case waits
 * for them), the pane's commands.
 */
function View() {
	const known = useSessionWhere(sessionOf(session));
	const machines = useMachines(sessionOf(session));
	return (
		<CommandScope>
			<button data-in="" type="button" />
			<output data-where="">{known.kind}</output>
			<output data-machines="">{machines.kind}</output>
			<TerminalsCommands
				conversation={ids.conversation("1")}
				open={(terminal) => void shown.push(terminal)}
				session={sessionOf(session)}
			/>
		</CommandScope>
	);
}

/**
 * The page: the session's agent thing at `location` (`null`: nowhere), its terminals served, the person's access to the
 * session's machine `access`.
 */
function openedPage(location: unknown, access: MachineAccess = "use"): Promise<PageStandIns> {
	return pageStandIns(
		{
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				children: [
					{
						workspace: session,
						kind: SessionWorkspace.name,
						name: "Session",
						things: [{ thing: agent, kind: AgentKind.name, name: "Agents", ticks: ["read"] }],
					},
				],
			},
			builtIns: ["commands", "things", "transcript", "environments", "preferences"],
			facets: [{ name: "terminals", facet: terminalsWeb }],
			serve: [
				piKeysStandIn(),
				TERMINALS,
				machinesStandIn([machineRow("slayer" as MachineId, "slayer", access)]).standIn,
				standIn(AgentKind, ({ answer }) => ({
					conversations: constant(null) as never,
					subagents: constant(null) as never,
					archivedSubagents: constant(null) as never,
					settings: constant(null) as never,
					model: constant(null),
					location: constant(location as never),
					main: constant(ids.conversation("1")),
					setModel: (args, ctx) => answer("setModel", args, ctx),
					moveLocation: (args, ctx) => answer("moveLocation", args, ctx),
					setCompaction: (args, ctx) => answer("setCompaction", args, ctx),
					setMain: (args, ctx) => answer("setMain", args, ctx),
					addAgent: (args, ctx) => answer("addAgent", args, ctx),
					setTools: (args, ctx) => answer("setTools", args, ctx),
					archiveAgent: (args, ctx) => answer("archiveAgent", args, ctx),
				})),
			],
			answers: ({ method }) => (method === "open" ? { terminal: opened } : undefined),
		},
		context,
	);
}

/** Puts the focus in the view, once where the session works is `kind`. */
async function focusAt(kind: string): Promise<void> {
	await waitFor(() => assert.equal(document.querySelector("[data-where]")?.textContent, kind));
	document.querySelector<HTMLElement>("[data-in]")?.focus();
}

/** Puts the focus in the view, once where the session works is `kind`, and runs `title` from the menu. */
async function run(page: PageStandIns, kind: string, title: string): Promise<void> {
	await focusAt(kind);
	await openMenu(page, title);
	await pickRow(page, title);
}

/** The calls of `Terminals.open`, each its arguments. */
function opens(page: PageStandIns): readonly unknown[] {
	return page.log.calls.flatMap((call) =>
		call.contract === Terminals.name && call.method === "open" ? [call.args] : [],
	);
}

describe("the terminals' commands", () => {
	let page: PageStandIns | undefined;

	beforeEach(() => {
		Object.defineProperty(navigator, "platform", { value: "Win32", configurable: true });
	});

	afterEach(async () => {
		const done = page;
		page = undefined;
		shown.length = 0;
		try {
			assert.deepEqual(done?.errors, []);
		} finally {
			await done?.close(context);
		}
	});

	it("opens the Terminals pane", async () => {
		page = await openedPage(where);
		page.render(<View />);
		await run(page, "somewhere", "Open terminal");
		await waitFor(() => assert.deepEqual(shown, [undefined]));
	});

	it("opens a new terminal where the session works and shows it", async () => {
		page = await openedPage(where);
		page.render(<View />);
		await run(page, "somewhere", "New terminal");
		await waitFor(() => assert.deepEqual(shown, [opened]));
		assert.deepEqual(opens(page), [{ at: where, size: { cols: 80, rows: 24 }, scheme: "dark" }]);
	});

	it("opens a new terminal from its key", async () => {
		page = await openedPage(where);
		page.render(<View />);
		await focusAt("somewhere");
		await waitFor(async () => {
			if (shown.length === 0) await page!.user.keyboard("{Control>}{Shift>}t{/Shift}{/Control}");
			assert.deepEqual(shown, [opened]);
		});
	});

	it("offers no New terminal to a person who may only watch on the session's machine", async () => {
		page = await openedPage(where, "read");
		page.render(<View />);
		await waitFor(() => assert.equal(document.querySelector("[data-machines]")?.textContent, "ready"));
		await focusAt("somewhere");
		await openMenu(page, "Open terminal");
		assert.ok(!rows().includes("New terminal"), rows().join(", "));
	});

	it("offers no New terminal where the session works nowhere", async () => {
		page = await openedPage(null);
		page.render(<View />);
		await focusAt("nowhere");
		await openMenu(page, "Open terminal");
		assert.ok(!rows().includes("New terminal"), rows().join(", "));
	});
});
