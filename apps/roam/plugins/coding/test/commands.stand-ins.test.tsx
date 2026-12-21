// The coding app's command menu commands (`commands.tsx`, `pane-commands.tsx`) on page stand-ins
// (`coding-stand-ins.tsx`, the commands plugin loaded): New session opens the app's start screen with its Where preset
// to the place shown (in a session, the place it is in), and outside the app the app's own start at home; New project…
// opens the add sheet on a project's make form at the rail's root, offered only where the reader may make one there;
// New Thing… opens the add sheet at the place shown (in a session, the place it is in), offered only where the reader
// may make something there; Open settings opens the shown place's Settings face in the app; Pin session and Unpin
// session follow the reader's mark, neither without a ready Pinned section or on a project; a project's screen offers
// Rename project…, a pick renaming it through its Rename; on a desktop Hide sidebar while it is expanded, Show sidebar
// while collapsed, each as the collapse control; on a phone Show sidebar opens the drawer once the menu closed; Hide
// things, Show content and Show all things each while the rail's things switch is elsewhere, as the foot's switch; Open inbox
// opens the Inbox in the main area, and isn't offered while it shows; Close side panel closes the view beside the
// transcript (`test/plugins/coding-side`'s entry), and isn't offered once none is open. The platform is Windows here,
// so `mod` is Ctrl.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, MyMarks, Workspace } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import type { PageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { at, codingStandIns, DEPLOY_FIX, LOOSE, P3, PI, sessionModels } from "../../../test/coding-stand-ins.tsx";
import { menuClosed, menuRows, openMenu, pickRow, piKeysStandIn } from "../../../test/command-menu-rows.ts";
import { pathTo } from "../../../test/page-tools.ts";
import { onPlatform } from "../../../test/platform.ts";
import codingFrameProbe from "../../../test/plugins/coding-frame-probe/web.tsx";
import codingSide from "../../../test/plugins/coding-side/web.tsx";
import { CodingApp } from "../contract.ts";
import { Pinned, PinnedSessions } from "../pins.ts";

const NOTES = "roam-test-coding-side.notes";

/** The coding app's page at `address` with the commands plugin (and the sessions plugin's pages) loaded, once drawn. */
async function opened(
	address: string,
	more: Partial<Parameters<typeof codingStandIns>[0]> = {},
): Promise<PageStandIns> {
	const opening = await codingStandIns(
		{
			address,
			builtIns: ["commands", "sessions"],
			...more,
			serve: [piKeysStandIn(), sessionModels(), ...(more.serve ?? [])],
		},
		context,
	);
	// The app's frame drawn (at home outside the app, the chrome's): a key pressed before then is the page's alone.
	await waitFor(() => assert.ok(document.querySelector("[data-coding-app], [data-frame]") !== null, "drawn"));
	return opening;
}

/** The collapse control's state: whether the sidebar shows. */
const expanded = () => document.querySelector("[data-coding-rail-collapse]")?.getAttribute("aria-expanded");

describe("the coding app's commands", () => {
	let page: PageStandIns | undefined;
	onPlatform("Win32");
	afterEach(async () => {
		const done = page;
		page = undefined;
		try {
			assert.deepEqual(done?.errors, []);
		} finally {
			await done?.close(context);
		}
	});

	describe("New session", () => {
		it("opens the app's start screen at the place shown", async () => {
			page = await opened(at([PI, P3]));
			await openMenu(page, "New session");
			await pickRow(page, "New session");
			await waitFor(menuClosed);
			await waitFor(() =>
				assert.ok(page!.history.url.endsWith(`/${P3}/-/~new/${P3}?app=${CodingApp}`), page!.history.url),
			);
		});

		it("opens it at the session's place in a session", async () => {
			page = await opened(at([PI, P3, DEPLOY_FIX]));
			await openMenu(page, "New session");
			await pickRow(page, "New session");
			await waitFor(() => assert.ok(page!.history.url.includes(`/-/~new/${P3}?`), page!.history.url));
		});

		it("opens the app's own start at home outside the app", async () => {
			// Pi's Settings face, a page the chrome draws with no app.
			page = await opened(pathTo([PI], "/settings"));
			await openMenu(page, "New session");
			await pickRow(page, "New session");
			await waitFor(() => assert.equal(page!.history.url, `/?app=${CodingApp}`));
		});
	});

	describe("New project…", () => {
		it("opens the add sheet on a project's make form at the rail's root, from a session too", async () => {
			page = await opened(at([PI, P3, DEPLOY_FIX]));
			await openMenu(page, "New project…");
			await pickRow(page, "New project…");
			await waitFor(menuClosed);
			await waitFor(() =>
				assert.ok(
					document.querySelector(`[data-things-add-thing='${PI}'] [data-coding-project-make]`) !== null,
					"the project's make form at Pi",
				),
			);
		});

		it("isn't offered where the reader may make no project at the rail's root", async () => {
			page = await opened(at([PI, P3]), { piMakes: [SessionWorkspace.name] });
			// The rail's + New reads the same hold of the root's makes: drawn, the command's handler has decided.
			await waitFor(() => assert.ok(document.querySelector("[data-coding-new]") !== null, "+ New"));
			await openMenu(page, "New session");
			assert.ok(!menuRows().includes("New project…"), menuRows().join(", "));
		});
	});

	describe("New thing…", () => {
		it("opens the add sheet at the place shown", async () => {
			page = await opened(at([PI, P3]));
			await openMenu(page, "New thing…");
			await pickRow(page, "New thing…");
			await waitFor(menuClosed);
			await waitFor(() =>
				assert.ok(document.querySelector(`[data-things-add-thing='${P3}']`) !== null, "the add sheet at p3"),
			);
		});

		it("opens it at the session's place in a session", async () => {
			page = await opened(at([PI, P3, DEPLOY_FIX]));
			await openMenu(page, "New thing…");
			await pickRow(page, "New thing…");
			await waitFor(() =>
				assert.ok(document.querySelector(`[data-things-add-thing='${P3}']`) !== null, "the add sheet at p3"),
			);
		});

		it("isn't offered once the reader may make nothing there", async () => {
			page = await opened(at([PI]));
			await openMenu(page, "New thing…");
			await page.user.keyboard("{Escape}");
			page.behavior.setMakes(PI, []);
			await waitFor(async () => {
				await openMenu(page!, "New session");
				const rows = menuRows();
				await page!.user.keyboard("{Escape}");
				assert.ok(!rows.includes("New thing…"), rows.join(", "));
			});
		});
	});

	describe("Pin session and Unpin session", () => {
		/** The session commands offered now, independent of the menu's other rows. */
		function offered() {
			return menuRows().filter((title) => title === "Pin session" || title === "Unpin session");
		}

		it("sets the shown session's mark once per pick and follows it before Pinned lists the row (phone)", async () => {
			page = await opened(at([PI, P3, DEPLOY_FIX]), { viewport: PHONE });
			const writes = () =>
				page!.log.calls.flatMap(({ contract, method, args }) =>
					contract === MyMarks.name && method === "set" ? [args] : [],
				);
			const pin = { workspace: DEPLOY_FIX, row: DEPLOY_FIX, mark: Pinned.name, value: true };
			await openMenu(page, "Pin session");
			assert.deepEqual(offered(), ["Pin session"]);
			await pickRow(page, "Pin session");
			await waitFor(menuClosed);
			await waitFor(() => assert.deepEqual(writes(), [pin]));
			await openMenu(page);
			await waitFor(() => assert.ok(offered().length > 0));
			assert.deepEqual(offered(), ["Unpin session"]);
			await pickRow(page, "Unpin session");
			await waitFor(menuClosed);
			await waitFor(() => assert.deepEqual(writes(), [pin, { ...pin, value: false }]));
			const holds = page.frames.holds();
			assert.equal(
				holds.filter(({ contract }) => contract === MyMarks.name).length,
				1,
				"shares the read mark's hold",
			);
			assert.equal(
				holds.filter(({ contract, params }) => contract === Workspace.name && JSON.parse(params).workspace === P3)
					.length,
				1,
				"shares the parent's hold",
			);
		});

		it("follows a change of the session's mark behind a folded project", async () => {
			page = await opened(at([PI, P3, DEPLOY_FIX]), { viewport: DESKTOP });
			const fold = await waitFor(() => {
				const button = document.querySelector<HTMLElement>(`[data-coding-fold='${P3}'][aria-expanded=true]`);
				assert.ok(button !== null, "the project is open");
				return button;
			});
			await page.user.click(fold);
			await waitFor(() => assert.equal(fold.getAttribute("aria-expanded"), "false"));
			await openMenu(page, "Pin session");
			page.behavior.setMark(DEPLOY_FIX, Pinned.name, true);
			// Wait for a later change: Pinned shows another session, not the one whose mark just changed.
			page.behavior.setMark(LOOSE, Pinned.name, true);
			page.behavior.setRows(PinnedSessions, PI, [LOOSE]);
			await waitFor(() => assert.ok(document.querySelector(`[data-coding-pinned-item='${LOOSE}']`) !== null));
			assert.deepEqual(offered(), ["Unpin session"], "Unpin follows the mark behind a fold");
		});

		it("offers Pin with the sidebar collapsed", async () => {
			page = await opened(at([PI, P3, DEPLOY_FIX]), { viewport: DESKTOP });
			await openMenu(page, "Hide sidebar");
			await pickRow(page, "Hide sidebar");
			await waitFor(() => assert.equal(expanded(), "false"));
			await openMenu(page, "Pin session");
			assert.deepEqual(offered(), ["Pin session"]);
		});

		it("withdraws both when the rail's root refuses Pinned", async () => {
			page = await opened(at([PI, P3, DEPLOY_FIX]));
			// The reader stays present at the session and its parent when Global becomes inert.
			page.behavior.setTicks(P3, ["rename"]);
			page.behavior.setMark(DEPLOY_FIX, Pinned.name, true);
			page.behavior.setRows(PinnedSessions, PI, [DEPLOY_FIX]);
			await waitFor(() => assert.ok(document.querySelector(`[data-coding-pinned-item='${DEPLOY_FIX}']`) !== null));
			await openMenu(page);
			await waitFor(() => assert.ok(offered().length > 0));
			assert.deepEqual(offered(), ["Unpin session"]);
			page.behavior.setTicks(PI, "inert");
			await waitFor(() => assert.deepEqual(offered(), []));
			assert.ok(menuRows().includes("Rename session"), "the session still has its commands");
		});

		it("offers neither on a project screen", async () => {
			page = await opened(at([PI, P3]));
			await openMenu(page, "Rename project…");
			assert.deepEqual(offered(), []);
		});

		it("offers neither in a frame another app places", async () => {
			page = await opened(pathTo([PI, P3], "?app=roam-coding-frame-probe.app"), {
				facets: [{ name: "coding-frame-probe", facet: codingFrameProbe }],
			});
			await openMenu(page, "Rename session");
			assert.deepEqual(offered(), []);
		});
	});

	describe("Open settings", () => {
		it("opens the shown place's Settings face in the app", async () => {
			page = await opened(at([PI, P3]));
			await openMenu(page, "Open settings");
			await pickRow(page, "Open settings");
			await waitFor(() =>
				assert.ok(page!.history.url.endsWith(`/${P3}/-/~settings?app=${CodingApp}`), page!.history.url),
			);
		});

		it("is unavailable for a session", async () => {
			page = await opened(at([PI, P3, DEPLOY_FIX]));
			await openMenu(page, "Pin session");
			assert.ok(!menuRows().includes("Open settings"));
		});
	});

	describe("the project commands", () => {
		it("rename the project shown to the query typed", async () => {
			page = await opened(at([PI, P3]), { answers: ({ method }) => (method === "setName" ? null : undefined) });
			// The focus in the project's screen (its composer's field): its view's commands are on the walk from there.
			const field = await waitFor(() => {
				const found = document.querySelector<HTMLElement>(
					`[data-coding-project="${P3}"] [contenteditable], [data-coding-project="${P3}"] textarea`,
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
					page!.log.calls.flatMap(({ method, params, args }) =>
						method === "setName" ? [{ at: params.workspace, args }] : [],
					),
					[{ at: P3, args: { name: "p4" } }],
				),
			);
		});
	});

	describe("the sidebar's commands", () => {
		it("hide the desktop's sidebar while it shows, and show it again while hidden", async () => {
			page = await opened(at([PI]), { viewport: DESKTOP });
			await waitFor(() => assert.equal(expanded(), "true"));
			await openMenu(page, "Hide sidebar");
			assert.ok(!menuRows().includes("Show sidebar"), menuRows().join(", "));
			await pickRow(page, "Hide sidebar");
			await waitFor(() => assert.equal(expanded(), "false"));
			await waitFor(menuClosed);
			await openMenu(page, "Show sidebar");
			await pickRow(page, "Show sidebar");
			await waitFor(() => assert.equal(expanded(), "true"));
		});

		it("open the phone's drawer once the menu closed", async () => {
			page = await opened(at([PI]), { viewport: PHONE });
			await openMenu(page, "Show sidebar");
			await pickRow(page, "Show sidebar");
			await waitFor(() => assert.ok(document.querySelector("[data-coding-drawer]") !== null, "the drawer open"));
			menuClosed();
		});
	});

	describe("the things commands", () => {
		it("turn the rail's things switch to each state but the one it is in", async () => {
			page = await opened(at([PI]), { viewport: DESKTOP });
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
			page = await opened(at([PI, P3, DEPLOY_FIX]));
			await openMenu(page, "Open Inbox");
			await pickRow(page, "Open Inbox");
			await waitFor(menuClosed);
			await waitFor(() => assert.ok(page!.history.url.includes("/-/~inbox?"), page!.history.url));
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
			page = await opened(pathTo([PI, P3, DEPLOY_FIX], `/-/~side/${NOTES}?app=pi.coding.app`), {
				viewport: DESKTOP,
				facets: [{ name: "coding-side", facet: codingSide }],
			});
			await waitFor(() => assert.ok(document.querySelector("[data-side-entry='notes']") !== null, "the view"));
			await openMenu(page, "Close side panel");
			await pickRow(page, "Close side panel");
			await waitFor(() => assert.ok(!page!.history.url.includes("~side"), page!.history.url));
			await waitFor(menuClosed);
			await waitFor(() =>
				assert.ok(document.querySelector("[data-side-entry='notes']") === null, "the view closed"),
			);
			await openMenu(page, "New session");
			assert.ok(!menuRows().includes("Close side panel"), menuRows().join(", "));
		});
	});
});
