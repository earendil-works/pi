// The Terminals pane's renders on page stand-ins (`terminals-pane.tsx`, `pane-screens.ts`): a screen update is one
// commit, rendering the pane's holder (it reads the screens and gives them on), the screens' readers and only the part
// whose answer it changed, never the pane, the terminal's view or the other rows. Two terminals run, the first
// shown, at a desktop's width (the list); the session's `Terminals` is served by the test, its screens set as the host
// publishes them (a title, an output time, the machine's reachability). The terminal's view can't draw here (jsdom
// fetches no `?url` asset, so libghostty-vt never loads): it says so once, its socket stopped, and the pane's parts are
// what count; that case is pinned too. The list's splitter keeps its width with a full storage. A person who may only
// watch (Read on the terminals' machine) sees the terminals and the shown one live, with no New, no Kill, no key row
// and no Paste, its field read-only, the footer saying they watch; on a phone the switcher's menu offers neither, and a
// person with Use there gets the key row.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	allow,
	type Context,
	constant,
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	ordered,
} from "@earendil-works/pi-roam/v1";
import type { MachineAccess, MachineId } from "@earendil-works/pi-roam/v1/environments";
import { DESKTOP, ids, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	type StandInList,
	standInRows,
} from "@earendil-works/pi-roam/v1/testing/page";
import type { ViewRoute } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import type { TerminalId } from "../contract.ts";
import { TerminalRow, type TerminalScreen, TerminalScreenOrder, Terminals } from "../own.ts";
import { TerminalsPane } from "../terminals-pane.tsx";
import { machineRow, machinesStandIn } from "./machines-stand-in.ts";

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
	location: { machine: m1, folder: "/home/anna" as never },
	opener: { kind: "server" },
	openedAt: 1000 as EpochMs,
	run: { kind: "running" },
});

/** Terminal `terminal`'s screen: its title, its last output's time, whether its machine answers. */
const screen = (terminal: TerminalId, title: string, output: number, reachable = true): TerminalScreen => ({
	terminal,
	title,
	reachable,
	outputAt: (2000 + output) as EpochMs,
});

/** A call that never answers: it ends only with its context (the page's close). */
function untilAborted(ctx: Context): Promise<never> {
	return new Promise((_answer, refuse) =>
		ctx.abortSignal?.addEventListener("abort", () => refuse(ctx.abortSignal?.reason), { once: true }),
	);
}

/**
 * The page's commits, counted through React's DevTools hook (the page stand-ins' render counter's, `renders.ts`): each
 * `take` answers those since the last one.
 */
function commitCounter(): { take(): number; stop(): void } {
	const hook = (globalThis as { __REACT_DEVTOOLS_GLOBAL_HOOK__?: { onCommitFiberRoot: (...args: unknown[]) => void } })
		.__REACT_DEVTOOLS_GLOBAL_HOOK__!;
	const counted = hook.onCommitFiberRoot;
	let commits = 0;
	hook.onCommitFiberRoot = (...args: unknown[]) => {
		commits += 1;
		counted(...args);
	};
	return {
		take: () => {
			const taken = commits;
			commits = 0;
			return taken;
		},
		stop: () => {
			hook.onCommitFiberRoot = counted;
		},
	};
}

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

/** The terminals' machine. */
const m1 = "m1" as MachineId;

/** The pane's route, showing the first terminal. */
const ROUTE: ViewRoute<TerminalId | undefined> = { value: t1, inner: [], go: () => {}, replace: () => {} };

/**
 * A page with session `session`'s two terminals (their screens `screens`) served, the person's access to their machine
 * `access`, at `viewport`.
 */
async function openedPane(
	screens: StandInList<typeof TerminalScreen>,
	access: MachineAccess,
	viewport: Viewport,
): Promise<PageStandIns> {
	const rows = standInRows("terminals", TerminalOrder, [row(t1, 1), row(t2, 2)]);
	const served: StandIn = {
		serve: (host, calls) =>
			host.serve(
				Terminals,
				(params, _principal, _admitted, self) => ({
					terminals: rows.list(self, "terminals").value as never,
					screens: screens.list(self, "screens").value as never,
					open: (args, ctx) => calls.answer({ contract: Terminals.name, params, method: "open", args }, ctx),
					// Never answered (until the page closes): the view stays connecting, so only screens change.
					attach: (_args, ctx) => untilAborted(ctx),
					close: (args, ctx) => calls.answer({ contract: Terminals.name, params, method: "close", args }, ctx),
					rename: (args, ctx) => calls.answer({ contract: Terminals.name, params, method: "rename", args }, ctx),
					resize: (args, ctx) => calls.answer({ contract: Terminals.name, params, method: "resize", args }, ctx),
					theme: (args, ctx) => calls.answer({ contract: Terminals.name, params, method: "theme", args }, ctx),
				}),
				{ admit: () => constant(allow({})) },
			),
	};
	const machines = machinesStandIn([machineRow(m1, "slayer", access)]);
	return pageStandIns(
		{
			tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" },
			serve: [rows, screens, served, machines.standIn],
			viewport,
		},
		context,
	);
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

describe("the Terminals pane's renders", () => {
	let page: PageStandIns;
	let commits: ReturnType<typeof commitCounter>;
	const screens = standInRows("screens", TerminalScreenOrder, []);

	beforeEach(async () => {
		screens.set([screen(t1, "zsh", 0), screen(t2, "node", 0)]);
		commits = commitCounter();
		// Read: with Use, the list's "New terminal on another machine…" menu (the machine isn't known as the session's,
		// its location unserved) commits once more at each render of the list, which is not what these cases count.
		page = await openedPane(screens, "read", DESKTOP);
	});

	afterEach(async () => {
		commits.stop();
		await page.close(context);
	});

	/** Each part's renders since the last read, and the page's commits (`commits`). */
	const counts = () => ({
		...Object.fromEntries(PARTS.map((part) => [part, page.rendered(part).length])),
		commits: commits.take(),
	});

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

	it("renders, at a screen update, only the part it changes, never the pane or the view", async () => {
		page.render(<TerminalsPane conversation={"c1" as never} route={ROUTE} session={session} />);
		await waitFor(() => assert.ok(document.querySelector("[data-terminals-list]") !== null));
		await waitFor(() => assert.ok(item(t2) !== null));
		await quiet();
		// The other terminal prints: its row gains the marker; nothing else renders.
		await update(
			[screen(t1, "zsh", 0), screen(t2, "node", 5)],
			() => item(t2)?.hasAttribute("data-terminals-unseen") === true,
		);
		assert.deepEqual(counts(), { ...UPDATE, ListView: 1, TerminalListRow: 1 });
		// It prints again, still marked: nothing renders.
		await update([screen(t1, "zsh", 0), screen(t2, "node", 9)], () => true);
		assert.deepEqual(counts(), UPDATE);
		// The shown terminal prints 20 times: nothing renders (it is shown, so never marked).
		for (let output = 1; output <= 20; output++)
			await update([screen(t1, "zsh", output), screen(t2, "node", 9)], () => true);
		assert.deepEqual(counts(), times(UPDATE, 20));
		// The shown terminal's program sets its title: only its row renders, with the new name.
		await update(
			[screen(t1, "vim", 20), screen(t2, "node", 9)],
			() => item(t1)?.textContent?.includes("vim") === true,
		);
		assert.deepEqual(counts(), { ...UPDATE, ListView: 1, TerminalListRow: 1 });
		// Its machine stops answering: only the footer renders, saying so.
		await update(
			[screen(t1, "vim", 20, false), screen(t2, "node", 9)],
			() => document.querySelector("[data-terminals-state]")?.textContent === "The machine can't be reached now.",
		);
		assert.deepEqual(counts(), { ...UPDATE, FooterLine: 1 });
		assert.deepEqual(page.errors, []);
	});

	// Page audit: libghostty-vt failing to load (here: jsdom fetches no `?url` asset) showed Connecting forever while the
	// socket went on; now the view says why and the footer that it can't be shown.
	it("says a terminal can't be shown when nothing can draw it", async () => {
		page.render(<TerminalsPane conversation={"c1" as never} route={ROUTE} session={session} />);
		await waitFor(() =>
			assert.equal(document.querySelector("[data-terminal]")?.getAttribute("data-terminal-state"), "failed"),
		);
		await waitFor(() =>
			assert.equal(document.querySelector("[data-terminals-state]")?.textContent, "Can't be shown here."),
		);
		assert.deepEqual(page.errors, []);
	});

	// Page audit: a full storage threw out of the splitter's key handler (reading it was guarded, writing not).
	it("widens the list from its splitter's keys with a full storage, keeping the width for the page", async () => {
		// The page's storage (the window's own, not Node's), full.
		const storage: Storage = Object.getPrototypeOf(localStorage);
		const setItem = storage.setItem;
		storage.setItem = () => {
			throw new DOMException("full", "QuotaExceededError");
		};
		// What a handler throws reaches the window, not React.
		const thrown: unknown[] = [];
		const heard = (event: ErrorEvent) => thrown.push(event.error);
		window.addEventListener("error", heard);
		try {
			page.render(<TerminalsPane conversation={"c1" as never} route={ROUTE} session={session} />);
			const splitter = await waitFor(() => {
				const found = document.querySelector<HTMLElement>("[data-terminals-splitter]");
				assert.ok(found !== null);
				return found;
			});
			splitter.focus();
			await page.user.keyboard("{ArrowLeft}");
			await waitFor(() =>
				assert.equal(
					document.querySelector<HTMLElement>("[data-terminals-list]")?.style.getPropertyValue("--list-width"),
					"16px",
				),
			);
		} finally {
			storage.setItem = setItem;
			window.removeEventListener("error", heard);
		}
		assert.deepEqual(thrown, []);
		assert.deepEqual(page.errors, []);
	});
});

describe("the Terminals pane of a person who may only watch", () => {
	let page: PageStandIns | undefined;
	const screens = standInRows("screens", TerminalScreenOrder, []);

	beforeEach(() => screens.set([screen(t1, "zsh", 0), screen(t2, "node", 0)]));

	afterEach(async () => {
		const done = page;
		page = undefined;
		try {
			assert.deepEqual(done?.errors, []);
		} finally {
			await done?.close(context);
		}
	});

	const shown = () => document.querySelector("[data-terminal]");

	it("lists the terminals and shows one, with no New, no Kill and a read-only field (desktop)", async () => {
		page = await openedPane(screens, "read", DESKTOP);
		page.render(<TerminalsPane conversation={"c1" as never} route={ROUTE} session={session} />);
		await waitFor(() => assert.ok(document.querySelector('[data-terminals-item="t2"]') !== null));
		await waitFor(() => assert.ok(shown() !== null, "the shown terminal is drawn"));
		await waitFor(() =>
			assert.equal(document.querySelector("[data-terminals-watching]")?.textContent, "Watching only"),
		);
		assert.ok(document.querySelector("[data-terminals-new]") === null, "no New");
		assert.ok(document.querySelector("[data-terminals-new-on]") === null, "no New on another machine");
		assert.ok(document.querySelector("[data-terminals-kill]") === null, "no Kill");
		assert.equal(document.querySelector<HTMLTextAreaElement>("[data-terminal-input]")?.readOnly, true);
	});

	it("gets no key row, and the switcher's menu offers neither Kill nor New (phone)", async () => {
		page = await openedPane(screens, "read", PHONE);
		page.render(<TerminalsPane conversation={"c1" as never} route={ROUTE} session={session} />);
		await waitFor(() => assert.ok(shown() !== null, "the shown terminal is drawn"));
		await waitFor(() => assert.ok(document.querySelector("[data-terminals-watching]") !== null));
		assert.ok(document.querySelector("[data-terminal-keys]") === null, "no key row");
		await page.user.click(document.querySelector<HTMLElement>('[data-terminals-switcher="t1"]')!);
		const menu = await waitFor(() => {
			const found = document.querySelector("[data-terminals-menu]");
			assert.ok(found !== null);
			return found;
		});
		assert.ok(menu.querySelector('[data-terminals-item="t2"]') !== null, "the terminals listed");
		assert.ok(menu.querySelector("[data-terminals-kill]") === null, "no Kill");
		assert.ok(menu.querySelector("[data-terminals-new-at]") === null, "no New");
	});

	it("gives a person with Use the key row, and Kill in the switcher's menu (phone)", async () => {
		page = await openedPane(screens, "use", PHONE);
		page.render(<TerminalsPane conversation={"c1" as never} route={ROUTE} session={session} />);
		await waitFor(() => assert.ok(document.querySelector("[data-terminal-keys]") !== null, "the key row"));
		assert.ok(document.querySelector("[data-terminals-watching]") === null);
		await page.user.click(document.querySelector<HTMLElement>('[data-terminals-switcher="t1"]')!);
		await waitFor(() => assert.ok(document.querySelector("[data-terminals-menu] [data-terminals-kill]") !== null));
	});
});
