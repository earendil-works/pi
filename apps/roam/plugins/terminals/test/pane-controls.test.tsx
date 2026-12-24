// The Terminals pane's actions in a page (`pane-controls.ts`), over a session's real terminals on This device, which the
// person may use there: New opens where the pane says it opens; a terminal opened shows only while the person stayed on the
// terminal shown when they asked for it; Kill of a busy one asks only while they stayed where they killed it from.
// roam-test: server plugins/terminals/test/terminals.server.ts

import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import type { ViewRoute } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { useMemo, useState } from "react";
import { absent, present } from "../../../test/world-page.tsx";
import type { TerminalId } from "../contract.ts";
import { Terminals } from "../own.ts";
import { TerminalsPane } from "../terminals-pane.tsx";
import { closeTerminal, typeAsAgents } from "./terminals-case.node.ts";
import { terminalsPage } from "./terminals-page.tsx";

/** Each terminal the pane's route went to or replaced with, in order. */
let moves: (TerminalId | undefined)[] = [];
beforeEach(() => {
	moves = [];
});

/** The pane at a route of its own, starting at `start`. */
function Routed({ start, session }: { readonly start: TerminalId | undefined; readonly session: SessionId }) {
	const [value, setValue] = useState(start);
	const route = useMemo(
		(): ViewRoute<TerminalId | undefined> => ({
			value,
			inner: [],
			go: (to) => {
				moves.push(to);
				setValue(to);
			},
			replace: (to) => {
				moves.push(to);
				setValue(to);
			},
		}),
		[value],
	);
	return <TerminalsPane conversation={"c1" as never} route={route} session={session} />;
}

/** The arguments of the page's calls of `method` on the session's terminals. */
const calls = (page: ComponentPage, method: string) =>
	page.calls.log
		.filter((call) => call.contract === Terminals.name && call.method === method)
		.map(({ args }) => args[0]);

const item = (terminal: TerminalId) => `[data-terminals-item="${terminal}"]`;

/** Presses New, once it can be pressed (where the session works is known). */
async function pressNew(page: ComponentPage): Promise<void> {
	await page.user.click(await present("[data-terminals-new]:not(:disabled)"));
}

/** Presses `terminal`'s Kill, which its row shows under the pointer. */
async function pressKill(page: ComponentPage, terminal: TerminalId): Promise<void> {
	await page.user.hover(await present(item(terminal)));
	await page.user.click(await present(`[data-terminals-kill="${terminal}"]`));
}

/** The terminals the list shows, in order. */
const listed = () =>
	Array.from(document.querySelectorAll<HTMLElement>("[data-terminals-item]"), (each) => each.dataset.terminalsItem);

describe("the Terminals pane's actions", () => {
	// Page audit: New said the session's location but asked the server for its own choice, the main conversation's
	// reported location (the place moved from while a run goes on).
	it("opens New where the pane says it opens", async () => {
		const { page, session, where } = await terminalsPage();
		page.render(<Routed session={session} start={undefined} />);
		await pressNew(page);
		await waitFor(() => assert.equal(calls(page, "open").length, 1));
		assert.deepEqual((calls(page, "open")[0] as { readonly at?: unknown }).at, where);
		// It shows: opened there.
		await waitFor(() => assert.equal(moves.length, 1));
	});

	// Page audit: New's answer moved the pane to the new terminal although the person had shown another meanwhile.
	it("shows a terminal opened only while the person stayed on the one shown when they asked", async () => {
		const { page, session, terminals } = await terminalsPage({ count: 2 });
		const [t1, t2] = terminals as [TerminalId, TerminalId];
		page.render(<Routed session={session} start={t1} />);
		const open = page.calls.hold(Terminals, "open");
		await pressNew(page);
		await open.made;
		await page.user.click(await present(item(t2)));
		await waitFor(() => assert.deepEqual(moves, [t2]));
		open.release();
		await waitFor(() => assert.equal(listed().length, 3, "the new one listed"));
		await page.loaded();
		assert.deepEqual(moves, [t2]);
		// Asked again and stayed: it shows.
		await pressNew(page);
		await waitFor(() => assert.equal(listed().length, 4));
		await waitFor(() => assert.equal(moves.length, 2));
		assert.deepEqual(moves, [t2, listed().at(-1)]);
	});

	// Page audit (round 2): a route naming a closed terminal (an earlier tool card's "Open terminal 2") showed another.
	it("says a terminal is no longer there instead of showing another as it", async () => {
		const { page, session, terminals } = await terminalsPage({ count: 2 });
		await closeTerminal(session, terminals[1]!);
		page.render(<Routed session={session} start={terminals[1]} />);
		await page.screen.findByText("This terminal no longer exists.");
	});

	// Page audit (round 2): Kill on A, a switch to B while it asked, and A's late busy answer opened A's question over B.
	it("asks about a busy terminal only while the person stayed where they killed it from", async () => {
		const { page, session, terminals } = await terminalsPage({ count: 2 });
		const [t1, t2] = terminals as [TerminalId, TerminalId];
		// A program in front of its shell: Kill answers that it is busy.
		await typeAsAgents(session, t1, "echo busy; exec 3<&0; cat <&3", "busy");
		page.render(<Routed session={session} start={t1} />);
		const close = page.calls.hold(Terminals, "close");
		await pressKill(page, t1);
		await close.made;
		await page.user.click(await present(item(t2)));
		await waitFor(() => assert.deepEqual(moves, [t2]));
		close.release();
		await page.loaded();
		assert.ok(listed().includes(t1), "not killed: it was busy");
		assert.ok(absent("[data-terminals-busy]"), "no question");
		// Killed again from where the person is: asked.
		await pressKill(page, t1);
		await present("[data-terminals-busy]");
	});
});
