// The Terminals pane's renders in a page (`terminals-pane.tsx`, `pane-screens.ts`), over two real terminals of a session on
// This device, the first shown, at a desktop's width (the list): a screen update is one commit, rendering the pane's holder
// (it reads the screens and gives them on), the screens' readers and only the part whose answer it changed, never the pane,
// the terminal's view or the other rows. A screen changes as its program prints, sets its title, or as the machine stops
// answering; how many updates one of these makes is the program's, so each part's renders are counted against the commits.
// Where nothing can draw a terminal (libghostty-vt didn't load) the view says so once. The list's splitter keeps its width
// with a full storage. A person who may only watch (Read on the terminals' machine) sees the terminals and the shown one
// live, with no New, no Kill, no key row and no Paste, its field read-only, the footer saying they watch; on a phone the
// switcher's menu offers neither, and a person with Use there gets the key row.
// roam-test: server plugins/terminals/test/terminals.server.ts

import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import type { ViewRoute } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { renderCommits } from "../../../test/render-commits.ts";
import { withFullStorage } from "../../../test/stored-slots.tsx";
import { absent, present } from "../../../test/world-page.tsx";
import type { TerminalId } from "../contract.ts";
import { TerminalsPane } from "../terminals-pane.tsx";
import { dropMachine, typeAsAgents } from "./terminals-case.node.ts";
import { terminalsPage } from "./terminals-page.tsx";

/** No part rendered, no commit. */
const NOTHING = {
	commits: 0,
	SessionTerminals: 0,
	PaneScreensProvider: 0,
	Pane: 0,
	TerminalView: 0,
	TerminalFooter: 0,
	FooterLine: 0,
	TerminalList: 0,
	ListView: 0,
	TerminalListRow: 0,
} as const;

/**
 * What every screen update renders, in its one commit: the holder (its switch), the screens' provider, and the readers
 * of the screens (the list's and the footer's), each picking its answer for the memo part that draws it.
 */
const UPDATE = {
	...NOTHING,
	commits: 1,
	SessionTerminals: 1,
	PaneScreensProvider: 1,
	TerminalList: 1,
	TerminalFooter: 1,
} as const;

/** `counts` `n` times over. */
function times(counts: Readonly<Record<string, number>>, n: number): Record<string, number> {
	return Object.fromEntries(Object.entries(counts).map(([part, count]) => [part, count * n]));
}

/** The pane's parts whose renders the test counts. */
const PARTS = [
	"SessionTerminals",
	"PaneScreensProvider",
	"Pane",
	"TerminalView",
	"TerminalFooter",
	"FooterLine",
	"TerminalList",
	"ListView",
	"TerminalListRow",
] as const;

/** The pane showing `terminal`. */
function pane(session: SessionId, terminal: TerminalId) {
	const route: ViewRoute<TerminalId | undefined> = { value: terminal, inner: [], go: () => {}, replace: () => {} };
	return <TerminalsPane conversation={"c1" as never} route={route} session={session} />;
}

/** A page of the session's two terminals, the first shown, the person's access to their machine `access`. */
async function openedPane(access: "use" | "read", viewport: Viewport) {
	const { page, session, terminals } = await terminalsPage({ count: 2, access, viewport });
	const [t1, t2] = terminals as [TerminalId, TerminalId];
	return { page, session, t1, t2, draw: () => page.render(pane(session, t1)) };
}

const item = (terminal: TerminalId) => document.querySelector(`[data-terminals-item="${terminal}"]`);

describe("the Terminals pane's renders", () => {
	it("renders, at a screen update, only the part it changes, never the pane or the view", async (t) => {
		// Read: with Use, the list's "New terminal on another machine…" menu commits once more at each render of the list,
		// which is not what this counts.
		const { session, t1, t2, draw } = await openedPane("read", DESKTOP);
		const counting = renderCommits(PARTS);
		t.after(() => counting.stop());
		draw();
		await present('[data-terminal-state="connected"]');
		await waitFor(() => assert.ok(item(t2) !== null));
		/** Every render since, once `updates` screen updates came at least and nothing rendered for three turns. */
		const settled = async (updates: number): Promise<Record<string, number>> => {
			const all: Record<string, number> = { ...NOTHING };
			for (let still = 0; still < 3 || all.SessionTerminals! < updates; ) {
				await new Promise((turn) => setTimeout(turn, 50));
				const now = Object.entries(counting.take());
				for (const [part, count] of now) all[part] = (all[part] ?? 0) + count;
				still = now.every(([, count]) => count === 0) ? still + 1 : 0;
			}
			return all;
		};
		/** What rendered since: each update's own parts in one commit, and `changed`. */
		const updated = async (changed: Readonly<Record<string, number>>) => {
			// The server tells a program's output at most once a second: an update still to come is the next one's.
			const seen = await settled(1);
			const updates = seen.SessionTerminals!;
			assert.deepEqual(seen, { ...times(UPDATE, updates), ...changed });
		};
		await settled(0);
		// The other terminal prints: its row gains the marker; nothing else renders.
		await typeAsAgents(session, t2, "echo o\\ne", "one");
		await waitFor(() => assert.ok(item(t2)?.hasAttribute("data-terminals-unseen")));
		await updated({ ListView: 1, TerminalListRow: 1 });
		// It prints again, still marked: nothing renders.
		await typeAsAgents(session, t2, "echo t\\wo", "two");
		await updated({});
		// The shown terminal prints 20 times: nothing renders (it is shown, so never marked).
		await typeAsAgents(
			session,
			t1,
			"for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do echo n-$i; sleep 0.02; done",
			"n-20",
		);
		await updated({});
		// The shown terminal's program sets its title: only its row renders, with the new name.
		await typeAsAgents(session, t1, "printf '\\033]2;vim\\007'; echo d\\one", "done");
		await waitFor(() => assert.ok(item(t1)?.textContent?.includes("vim")));
		await updated({ ListView: 1, TerminalListRow: 1 });
		// Its machine stops answering: only the footer renders, saying so.
		await dropMachine();
		await waitFor(() =>
			assert.equal(
				document.querySelector("[data-terminals-state]")?.textContent,
				"The machine can't be reached now.",
			),
		);
	});

	// Page audit: libghostty-vt failing to load showed Connecting forever while the socket went on; now the view says why and
	// the footer that it can't be shown.
	it("says a terminal can't be shown when nothing can draw it", async (t: TestContext) => {
		const { fetch } = window;
		t.mock.method(window, "fetch", (...args: Parameters<typeof fetch>) =>
			String(args[0]).includes(".wasm") ? Promise.reject(new TypeError("Failed to fetch")) : fetch(...args),
		);
		const { draw } = await openedPane("read", DESKTOP);
		draw();
		await waitFor(() =>
			assert.equal(document.querySelector("[data-terminal]")?.getAttribute("data-terminal-state"), "failed"),
		);
		await waitFor(() =>
			assert.equal(document.querySelector("[data-terminals-state]")?.textContent, "Can't be shown here."),
		);
	});

	// Page audit: a full storage threw out of the splitter's key handler (reading it was guarded, writing not).
	it("widens the list from its splitter's keys with a full storage, keeping the width for the page", async () => {
		const { page, draw } = await openedPane("read", DESKTOP);
		draw();
		const splitter = await present("[data-terminals-splitter]");
		const list = await present("[data-terminals-list]");
		const wide = Math.round(list.getBoundingClientRect().width);
		const { thrown } = await withFullStorage(async () => {
			splitter.focus();
			await page.user.keyboard("{ArrowLeft}");
			await waitFor(() => assert.equal(list.style.getPropertyValue("--list-width"), `${wide + 16}px`));
		});
		assert.deepEqual(thrown, []);
	});
});

describe("the Terminals pane of a person who may only watch", () => {
	const shown = () => present('[data-terminal][data-terminal-state="connected"]');

	it("lists the terminals and shows one, with no New, no Kill and a read-only field (desktop)", async () => {
		const { page, t2, draw } = await openedPane("read", DESKTOP);
		draw();
		await waitFor(() => assert.ok(item(t2) !== null));
		await shown();
		await waitFor(() =>
			assert.equal(document.querySelector("[data-terminals-watching]")?.textContent, "Watching only"),
		);
		await page.loaded();
		assert.ok(absent("[data-terminals-new]"), "no New");
		assert.ok(absent("[data-terminals-new-on]"), "no New on another machine");
		assert.ok(absent("[data-terminals-kill]"), "no Kill");
		assert.equal(document.querySelector<HTMLTextAreaElement>("[data-terminal-input]")?.readOnly, true);
	});

	it("gets no key row, and the switcher's menu offers neither Kill nor New (phone)", async () => {
		const { page, t1, t2, draw } = await openedPane("read", PHONE);
		draw();
		await shown();
		await present("[data-terminals-watching]");
		await page.loaded();
		assert.ok(absent("[data-terminal-keys]"), "no key row");
		await page.user.click(await present(`[data-terminals-switcher="${t1}"]`));
		const menu = await present("[data-terminals-menu]");
		assert.ok(menu.querySelector(`[data-terminals-item="${t2}"]`) !== null, "the terminals listed");
		assert.ok(menu.querySelector("[data-terminals-kill]") === null, "no Kill");
		assert.ok(menu.querySelector("[data-terminals-new-at]") === null, "no New");
	});

	it("gives a person with Use the key row, and Kill in the switcher's menu (phone)", async () => {
		const { page, t1, draw } = await openedPane("use", PHONE);
		draw();
		await present("[data-terminal-keys]");
		assert.ok(absent("[data-terminals-watching]"));
		await page.user.click(await present(`[data-terminals-switcher="${t1}"]`));
		await present("[data-terminals-menu] [data-terminals-kill]");
	});
});
