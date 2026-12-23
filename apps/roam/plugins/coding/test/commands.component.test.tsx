// The coding app's command menu commands (`commands.tsx`, `pane-commands.tsx`) in a page
// (`test/coding-page.tsx`): New session opens the app's start screen with its Where preset
// to the place shown (in a session, the place it is in), and outside the app the app's own start at home; New project…
// opens the add sheet on a project's make form at the rail's root, offered only where the reader may make one there;
// New Thing… opens the add sheet at the place shown (in a session, the place it is in), offered only where the reader
// may make something there; Open settings opens the shown place's Settings face in the app; Pin session and Unpin
// session follow the reader's mark, neither without a ready Pinned section or on a project; a project's screen offers
// Rename project…, a pick renaming it through its Rename; on a desktop Hide sidebar while it is expanded, Show sidebar
// while collapsed, each as the collapse control; on a phone Show sidebar opens the drawer once the menu closed; Hide
// things, Show content and Show all things each while the rail's things switch is elsewhere, as the foot's switch; Open inbox
// opens the Inbox in the main area, and isn't offered while it shows; Close side panel closes the view beside the
// transcript (`test/plugins/coding-side`'s entry), and isn't offered once none is open. The browser's platform is no Apple's,
// so `mod` is Ctrl.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MyMarks, type SessionId, Workspace, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { at, type CodingPlaces, type CodingTree, codingPage } from "../../../test/coding-page.tsx";
import { menuClosed, menuRows, openMenu, pickRow } from "../../../test/command-menu.ts";
import codingFrameProbe from "../../../test/plugins/coding-frame-probe/web.tsx";
import codingSide from "../../../test/plugins/coding-side/web.tsx";
import { BY, gone, here, present } from "../../../test/world-page.tsx";
import { CodingApp } from "../contract.ts";
import { Pinned } from "../pins.ts";
import { pathTo } from "./app-page.ts";

const NOTES = "roam-test-coding-side.notes";

/**
 * The coding app's page (the sessions plugin's pages loaded too) at the address `address` makes of the world's places,
 * once drawn; `rows` makes the case's own first.
 */
async function opened(
	address: (at: CodingPlaces) => string,
	options: Parameters<typeof codingPage>[0] = {},
	rows: (at: CodingTree) => Promise<void> = async () => {},
) {
	const made = await codingPage({ builtIns: ["sessions"], ...options }, async (world) => {
		await rows(world);
		return { address: address(world) };
	});
	// The app's frame drawn (at home outside the app, the chrome's): a key pressed before then is the page's alone.
	await present("[data-coding-app], [data-frame]");
	await made.page.loaded();
	return made;
}

/** Where a case opens: p3's screen, Deploy fix, Pi's start screen. */
const inP3 = ({ pi, p3 }: CodingPlaces) => at([pi, p3]);
const inSession = ({ pi, p3, deployFix }: CodingPlaces) => at([pi, p3, deployFix]);
const inPi = ({ pi }: CodingPlaces) => at([pi]);

/** The collapse control's state: whether the sidebar shows. */
const expanded = () => document.querySelector("[data-coding-rail-collapse]")?.getAttribute("aria-expanded");

describe("the coding app's commands", () => {
	describe("New session", () => {
		it("opens the app's start screen at the place shown", async () => {
			const { page, p3 } = await opened(inP3);
			await openMenu(page, "New session");
			await pickRow(page, "New session");
			await waitFor(menuClosed);
			await waitFor(() => assert.ok(here().endsWith(`/${p3}/-/~new/${p3}?app=${CodingApp}`), here()));
		});

		it("opens it at the session's place in a session", async () => {
			const { page, p3 } = await opened(inSession);
			await openMenu(page, "New session");
			await pickRow(page, "New session");
			await waitFor(() => assert.ok(here().includes(`/-/~new/${p3}?`), here()));
		});

		it("opens the app's own start at home outside the app", async () => {
			// Pi's Settings face, a page the chrome draws with no app.
			const { page } = await opened(({ pi }) => pathTo([pi], "/settings"));
			await openMenu(page, "New session");
			await pickRow(page, "New session");
			await waitFor(() => assert.equal(here(), `/?app=${CodingApp}`));
		});
	});

	describe("New project…", () => {
		it("opens the add sheet on a project's make form at the rail's root, from a session too", async () => {
			const { page, pi } = await opened(inSession);
			await openMenu(page, "New project…");
			await pickRow(page, "New project…");
			await waitFor(menuClosed);
			await waitFor(() =>
				assert.ok(
					document.querySelector(`[data-things-add-thing='${pi}'] [data-coding-project-make]`) !== null,
					"the project's make form at Pi",
				),
			);
		});

		it("isn't offered where the reader may make no project at the rail's root", async () => {
			const { page } = await opened(inP3, { as: "outsider" }, async ({ pi, p3, role }) => {
				// A Viewer of Pi, an Editor of p3.
				await role(pi, "viewer");
				await role(p3, "editor");
			});
			await openMenu(page, "New session");
			assert.ok(!menuRows().includes("New project…"), menuRows().join(", "));
		});
	});

	describe("New thing…", () => {
		it("opens the add sheet at the place shown", async () => {
			const { page, p3 } = await opened(inP3);
			await openMenu(page, "New thing…");
			await pickRow(page, "New thing…");
			await waitFor(menuClosed);
			await waitFor(() =>
				assert.ok(document.querySelector(`[data-things-add-thing='${p3}']`) !== null, "the add sheet at p3"),
			);
		});

		it("opens it at the session's place in a session", async () => {
			const { page, p3 } = await opened(inSession);
			await openMenu(page, "New thing…");
			await pickRow(page, "New thing…");
			await waitFor(() =>
				assert.ok(document.querySelector(`[data-things-add-thing='${p3}']`) !== null, "the add sheet at p3"),
			);
		});

		it("isn't offered once the reader may make nothing there", async () => {
			const { page, pi } = await opened(inPi, { as: "outsider" }, ({ pi, role }) => role(pi, "editor"));
			await openMenu(page, "New thing…");
			await page.user.keyboard("{Escape}");
			await waitFor(menuClosed);
			const party = { kind: "person", person: page.person } as const;
			await page.things.setRole({ workspace: pi, party, role: "viewer", source: BY, by: BY });
			await waitFor(async () => {
				await openMenu(page);
				const rows = menuRows();
				await page.user.keyboard("{Escape}");
				await waitFor(menuClosed);
				assert.ok(!rows.includes("New thing…"), rows.join(", "));
			});
		});
	});

	describe("Pin session and Unpin session", () => {
		/** The session commands offered now, independent of the menu's other rows. */
		function offered() {
			return menuRows().filter((title) => title === "Pin session" || title === "Unpin session");
		}

		/** Pins `session`, as the reader does on another page. */
		const marked = (page: ComponentPage, session: SessionId) =>
			page.things.setMark({ workspace: session, row: session, mark: Pinned.name, person: page.person, value: true });

		it("sets the shown session's mark once per pick and follows it before Pinned lists the row (phone)", async () => {
			const { page, p3, deployFix } = await opened(inSession, { viewport: PHONE });
			const writes = () =>
				page.calls.log.flatMap(({ contract, method, args }) =>
					contract === MyMarks.name && method === "set" ? [args] : [],
				);
			const pin = { workspace: deployFix, row: deployFix, mark: Pinned.name, value: true };
			await openMenu(page, "Pin session");
			assert.deepEqual(offered(), ["Pin session"]);
			await pickRow(page, "Pin session");
			await waitFor(menuClosed);
			await waitFor(() => assert.deepEqual(writes(), [[pin]]));
			await openMenu(page);
			await waitFor(() => assert.ok(offered().length > 0));
			assert.deepEqual(offered(), ["Unpin session"]);
			await pickRow(page, "Unpin session");
			await waitFor(menuClosed);
			await waitFor(() => assert.deepEqual(writes(), [[pin], [{ ...pin, value: false }]]));
			const holds = page.frames.holds();
			assert.equal(
				holds.filter(({ contract }) => contract === MyMarks.name).length,
				1,
				"shares the read mark's hold",
			);
			assert.equal(
				holds.filter(({ contract, params }) => contract === Workspace.name && JSON.parse(params).workspace === p3)
					.length,
				1,
				"shares the parent's hold",
			);
		});

		it("follows a change of the session's mark behind a folded project", async () => {
			const { page, p3, deployFix, loose } = await opened(inSession, { viewport: DESKTOP });
			const fold = await present(`[data-coding-fold='${p3}'][aria-expanded=true]`);
			await page.user.click(fold);
			await waitFor(() => assert.equal(fold.getAttribute("aria-expanded"), "false"));
			await openMenu(page, "Pin session");
			await marked(page, deployFix);
			// Wait for a later change: Pinned shows another session, marked after it.
			await marked(page, loose);
			await present(`[data-coding-pinned-item='${loose}']`);
			assert.deepEqual(offered(), ["Unpin session"], "Unpin follows the mark behind a fold");
		});

		it("offers Pin with the sidebar collapsed", async () => {
			const { page } = await opened(inSession, { viewport: DESKTOP });
			await openMenu(page, "Hide sidebar");
			await pickRow(page, "Hide sidebar");
			await waitFor(() => assert.equal(expanded(), "false"));
			await openMenu(page, "Pin session");
			assert.deepEqual(offered(), ["Pin session"]);
		});

		it("withdraws both when the rail's root refuses Pinned", async () => {
			const { page, pi, deployFix } = await opened(inSession, { as: "outsider" }, async ({ pi, p3, role }) => {
				await role(pi, "viewer");
				await role(p3, "editor");
			});
			await marked(page, deployFix);
			await present(`[data-coding-pinned-item='${deployFix}']`);
			await openMenu(page);
			await waitFor(() => assert.ok(offered().length > 0));
			assert.deepEqual(offered(), ["Unpin session"]);
			// The reader stays present at the session and its parent when Global becomes inert.
			await page.things.unsetRole({ workspace: pi, party: { kind: "person", person: page.person } });
			await waitFor(() => assert.deepEqual(offered(), []));
			assert.ok(menuRows().includes("Rename session"), "the session still has its commands");
		});

		it("offers neither on a project screen", async () => {
			const { page } = await opened(inP3);
			await openMenu(page, "Rename project…");
			assert.deepEqual(offered(), []);
		});

		it("offers neither in a frame another app places", async () => {
			const { page } = await opened(({ pi, p3 }) => pathTo([pi, p3], "?app=roam-coding-frame-probe.app"), {
				facets: [{ name: "coding-frame-probe", facet: codingFrameProbe }],
			});
			await openMenu(page, "Rename session");
			assert.deepEqual(offered(), []);
		});
	});

	describe("Open settings", () => {
		it("opens the shown place's Settings face in the app", async () => {
			const { page, p3 } = await opened(inP3);
			await openMenu(page, "Open settings");
			await pickRow(page, "Open settings");
			await waitFor(() => assert.ok(here().endsWith(`/${p3}/-/~settings?app=${CodingApp}`), here()));
		});

		it("is unavailable for a session", async () => {
			const { page } = await opened(inSession);
			await openMenu(page, "Pin session");
			assert.ok(!menuRows().includes("Open settings"));
		});
	});

	describe("the project commands", () => {
		it("rename the project shown to the query typed", async () => {
			const { page, p3 } = await opened(inP3);
			// The focus in the project's screen (its composer's field): its view's commands are on the walk from there.
			const field = await waitFor(() => {
				const found = document.querySelector<HTMLElement>(
					`[data-coding-project="${p3}"] [contenteditable], [data-coding-project="${p3}"] textarea`,
				);
				assert.ok(found !== null, "the project's field");
				return found;
			});
			field.focus();
			await openMenu(page, "Rename project…");
			await pickRow(page, "Rename project…");
			await page.user.type(document.querySelector<HTMLElement>("[data-command-menu] input")!, "p4");
			await pickRow(page, "Rename to “p4”");
			await waitFor(menuClosed);
			await waitFor(() =>
				assert.deepEqual(
					page.calls.log.flatMap(({ method, params, args }) =>
						method === "setName" ? [{ at: (params as { readonly workspace: WorkspaceId }).workspace, args }] : [],
					),
					[{ at: p3, args: [{ name: "p4" }] }],
				),
			);
		});
	});

	describe("the sidebar's commands", () => {
		it("hide the desktop's sidebar while it shows, and show it again while hidden", async () => {
			const { page } = await opened(inPi, { viewport: DESKTOP });
			await waitFor(() => assert.equal(expanded(), "true"));
			await openMenu(page, "Hide sidebar");
			assert.ok(!menuRows().includes("Show sidebar"), menuRows().join(", "));
			await pickRow(page, "Hide sidebar");
			await waitFor(() => assert.equal(expanded(), "false"));
			await waitFor(menuClosed);
			await openMenu(page, "Show sidebar");
			assert.ok(!menuRows().includes("Hide sidebar"), menuRows().join(", "));
			await pickRow(page, "Show sidebar");
			await waitFor(() => assert.equal(expanded(), "true"));
		});

		it("open the phone's drawer once the menu closed", async () => {
			const { page } = await opened(inPi, { viewport: PHONE });
			await openMenu(page, "Show sidebar");
			await pickRow(page, "Show sidebar");
			await waitFor(() => assert.ok(document.querySelector("[data-coding-drawer]") !== null, "the drawer open"));
			menuClosed();
		});
	});

	describe("the things commands", () => {
		it("turn the rail's things switch to each state but the one it is in", async () => {
			const { page } = await opened(inPi, { viewport: DESKTOP });
			const switched = () =>
				document.querySelector("[data-coding-things-switch]")?.getAttribute("data-coding-things-switch");
			await waitFor(() => assert.equal(switched(), "content"));
			for (const [title, state] of [
				["Show all things", "all"],
				["Hide things", "none"],
				["Show content", "content"],
			] as const) {
				await openMenu(page, title);
				const own = { all: "Show all things", none: "Hide things", content: "Show content" }[switched() as string];
				assert.ok(own !== undefined && !menuRows().includes(own), menuRows().join(", "));
				await pickRow(page, title);
				await waitFor(() => assert.equal(switched(), state));
				await waitFor(menuClosed);
			}
		});
	});

	describe("Open Inbox", () => {
		it("opens the Inbox in the main area, and isn't offered while it shows", async () => {
			const { page } = await opened(inSession);
			await openMenu(page, "Open Inbox");
			await pickRow(page, "Open Inbox");
			await waitFor(menuClosed);
			await waitFor(() => assert.ok(here().includes("/-/~inbox?"), here()));
			// The rail's Inbox button pressed: the frame drew the Inbox, its command's handler decided again.
			await waitFor(() =>
				assert.ok(document.querySelector("[data-coding-inbox-entry][aria-pressed='true']") !== null, "pressed"),
			);
			await openMenu(page, "New session");
			assert.ok(!menuRows().includes("Open Inbox"), menuRows().join(", "));
		});
	});

	describe("Close side panel", () => {
		it("closes the view beside the transcript, and isn't offered once none is open", async () => {
			const { page } = await opened(
				({ pi, p3, deployFix }) => pathTo([pi, p3, deployFix], `/-/~side/${NOTES}?app=pi.coding.app`),
				{ viewport: DESKTOP, facets: [{ name: "coding-side", facet: codingSide }] },
			);
			await present("[data-side-entry='notes']");
			await openMenu(page, "Close side panel");
			await pickRow(page, "Close side panel");
			await waitFor(() => assert.ok(!here().includes("~side"), here()));
			await waitFor(menuClosed);
			await gone("[data-side-entry='notes']");
			await openMenu(page, "New session");
			assert.ok(!menuRows().includes("Close side panel"), menuRows().join(", "));
		});
	});
});
