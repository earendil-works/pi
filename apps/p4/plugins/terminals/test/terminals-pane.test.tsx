// The Terminals pane's renders on page stand-ins (`terminals-pane.tsx`, `pane-screens.ts`): a screen update renders only
// the part whose answer it changed, never the pane, the terminal's view or the other rows. Two terminals run, the first
// shown, at a desktop's width (the list); the session's `Terminals` is served by the test, its screens set as the host
// publishes them (a title, an output time, the machine's reachability). The terminal's view attaches through
// `Terminals.attach`, which the stand-in never answers: the view stays connecting (no retry tells a state), jsdom draws
// no screen, and the pane's parts are what count.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	allow,
	type Context,
	constant,
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	ordered,
} from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { ids } from "@earendil-works/p4/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	standInRows,
	standInValue,
} from "@earendil-works/p4/v1/testing/page";
import type { ViewRoute } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import type { TerminalId } from "../contract.ts";
import { TerminalRow, type TerminalScreen, Terminals } from "../own.ts";
import { TerminalsPane } from "../terminals-pane.tsx";

const pi = ids.workspace("pi");
const session = ids.session("s1");
const t1 = "t1" as TerminalId;
const t2 = "t2" as TerminalId;

const TerminalOrder = ordered(TerminalRow, { key: ["terminal"], order: ["number"] });

/** Terminal `terminal`, number `number`, running. */
const row = (terminal: TerminalId, number: number): TerminalRow => ({
	terminal,
	number,
	name: "",
	location: { machine: "m1" as MachineId, folder: "/home/anna" as never },
	opener: { kind: "server" },
	openedAt: 1000 as EpochMs,
	run: { kind: "running" },
});

/** Terminal `terminal`'s screen: its title, its last output's time, whether its machine answers. */
const screen = (terminal: TerminalId, title: string, output: number, reachable = true): TerminalScreen => ({
	terminal,
	title,
	cols: 80,
	rows: 24,
	reachable,
	outputAt: (2000 + output) as EpochMs,
});

/** A call that never answers: it ends only with its context (the page's close). */
function untilAborted(ctx: Context): Promise<never> {
	return new Promise((_answer, refuse) =>
		ctx.abortSignal?.addEventListener("abort", () => refuse(ctx.abortSignal?.reason), { once: true }),
	);
}

/** The pane's route, showing the first terminal. */
const ROUTE: ViewRoute<TerminalId | undefined> = { value: t1, inner: [], go: () => {}, replace: () => {} };

/** The pane's parts whose renders the test counts. */
const PARTS = ["Pane", "TerminalView", "TerminalFooter", "TerminalList", "TerminalListRow"] as const;

describe("the Terminals pane's renders", () => {
	let page: PageStandIns;
	const screens = standInValue<TerminalScreen[]>([]);

	beforeEach(async () => {
		screens.set([screen(t1, "zsh", 0), screen(t2, "node", 0)]);
		const rows = standInRows("terminals", TerminalOrder, [row(t1, 1), row(t2, 2)]);
		const served: StandIn = {
			serve: (host, calls) =>
				host.serve(
					Terminals,
					(params, _principal, _admitted, self) => ({
						terminals: rows.list(self, "terminals").value as never,
						screens: screens.watch(self) as never,
						open: (args, ctx) => calls.answer({ contract: Terminals.name, params, method: "open", args }, ctx),
						// Never answered (until the page closes): the view stays connecting, so only screens change.
						attach: (_args, ctx) => untilAborted(ctx),
						close: (args, ctx) => calls.answer({ contract: Terminals.name, params, method: "close", args }, ctx),
						rename: (args, ctx) =>
							calls.answer({ contract: Terminals.name, params, method: "rename", args }, ctx),
					}),
					{ admit: () => constant(allow({})) },
				),
		};
		page = await pageStandIns(
			{ tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" }, serve: [rows, served] },
			context,
		);
	});

	afterEach(() => page.close(context));

	/** Each part's renders since the last read. */
	const counts = () => Object.fromEntries(PARTS.map((part) => [part, page.rendered(part).length]));

	/** Waits until no part renders through three turns of the page (the open's last answers: where, the machines). */
	const quiet = async () => {
		for (let still = 0; still < 3; ) {
			await new Promise((turn) => setTimeout(turn, 30));
			still = Object.values(counts()).every((count) => count === 0) ? still + 1 : 0;
		}
	};

	/** Sets the screens and waits until the page shows `shows` (a check of the DOM), and one more turn for stragglers. */
	const update = async (next: TerminalScreen[], shows: () => boolean) => {
		screens.set(next);
		await waitFor(() => assert.ok(shows()));
		await new Promise((turn) => setTimeout(turn, 30));
	};

	const item = (terminal: TerminalId) => document.querySelector(`[data-terminals-item="${terminal}"]`);

	it("renders only the row a screen update changes; the pane, the view and the footer never", async () => {
		page.render(<TerminalsPane conversation={"c1" as never} route={ROUTE} session={session} />);
		await waitFor(() => assert.ok(document.querySelector("[data-terminals-list]") !== null));
		await waitFor(() => assert.ok(item(t2) !== null));
		await quiet();
		// The other terminal prints: its row gains the marker; nothing else renders.
		await update(
			[screen(t1, "zsh", 0), screen(t2, "node", 5)],
			() => item(t2)?.hasAttribute("data-terminals-unseen") === true,
		);
		assert.deepEqual(counts(), { Pane: 0, TerminalView: 0, TerminalFooter: 0, TerminalList: 1, TerminalListRow: 1 });
		// It prints again, still marked: nothing renders.
		await update([screen(t1, "zsh", 0), screen(t2, "node", 9)], () => true);
		assert.deepEqual(counts(), { Pane: 0, TerminalView: 0, TerminalFooter: 0, TerminalList: 0, TerminalListRow: 0 });
		// The shown terminal prints 20 times: nothing renders (it is shown, so never marked).
		for (let output = 1; output <= 20; output++)
			await update([screen(t1, "zsh", output), screen(t2, "node", 9)], () => true);
		assert.deepEqual(counts(), { Pane: 0, TerminalView: 0, TerminalFooter: 0, TerminalList: 0, TerminalListRow: 0 });
		// The shown terminal's program sets its title: only its row renders, with the new name.
		await update(
			[screen(t1, "vim", 20), screen(t2, "node", 9)],
			() => item(t1)?.textContent?.includes("vim") === true,
		);
		assert.deepEqual(counts(), { Pane: 0, TerminalView: 0, TerminalFooter: 0, TerminalList: 1, TerminalListRow: 1 });
		// Its machine stops answering: only the footer renders, saying so.
		await update(
			[screen(t1, "vim", 20, false), screen(t2, "node", 9)],
			() => document.querySelector("[data-terminals-state]")?.textContent === "The machine can't be reached now.",
		);
		assert.deepEqual(counts(), { Pane: 0, TerminalView: 0, TerminalFooter: 1, TerminalList: 0, TerminalListRow: 0 });
		assert.deepEqual(page.errors, []);
	});
});
