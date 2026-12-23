// Where a session runs (`session-location.tsx`) in a browser on the real server: the computer icon in the coding app's
// composer footer (its tooltip is the component test's), never a line in the title bar. With Configure (the owner, on a
// desktop: 1300 px, the menu drawn whole) it is the folder picker: a press opens its location page in the command
// menu, a pick moves the session's default and its main conversation (the agent thing's rows) and records the person's
// recent folder. Without Configure (a Participant, who sends but doesn't configure; on a phone: 400 px) a press opens
// it whole, read only (the machine and the folder as rows, the full path under them), a sheet whose Back closes it with
// the address kept. The phone's pick, the desktop's read-only popover, a move made elsewhere and a folder outside the home are the
// component test's (`session-location.component.test.tsx`, ERNDL-1768).
// Screenshots go to `SHOTS`. Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf, until, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Machine, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	BROWSER_SKIP,
	DESKTOP,
	ids,
	type OpenedPage,
	openPage,
	owner,
	PHONE,
	person,
	ROOT_CONVERSATION,
	SHOTS,
	type Viewport,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { commandRow, menuClosed } from "../../../test/page-tools.ts";
import { eventually } from "../../../test/until.ts";
import { SessionWorkspace } from "../contract.ts";
import { AgentStore } from "../store.ts";

/** The read-only icon in the composer's footer (a reader without Configure). */
const READ_ONLY = "[data-composer-footer] [data-sessions-where]";

/** The picker's icon in the composer's footer (Configure). */
const PICKER = "[data-composer-footer] [data-sessions-location]";

/** A phone's and a desktop's widths. */
const NARROW: Viewport = { ...PHONE, width: 400 };
const WIDE: Viewport = { ...DESKTOP, width: 1300 };

/** A session the owner made in Pi at `folder` of This device; answers Pi's id, the session's and This device's. */
function madeAt(server: OpenedPage["server"], folder: string) {
	return server.host.root(async (ctx) => {
		const device = await until(
			(await ctx.get(OneThing, { kind: ThisDevice.name })).thing,
			(id) => id !== "",
			within("This device", ctx),
		);
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const by = (await owner(server, ctx)).person;
		const machine = ids.thing(device, Machine);
		const location = { machine, folder: ids.folder(folder) };
		const { workspace } = await makeWorkspace(
			things,
			SessionWorkspace,
			{
				workspace: pi,
				name: "Fix deploy",
				input: { location: { kind: "folder", location } },
				by: { kind: "person", person: by },
			},
			ctx,
		);
		return { pi, session: workspace, machine };
	}, context);
}

/** The session's page in the coding app. */
function sessionAddress(pi: WorkspaceId, session: WorkspaceId): string {
	return `/w/${pi}/${session}?app=pi.coding.app`;
}

/** The text of the first element `selector` finds, once it is there. */
async function textOf(page: OpenedPage, selector: string): Promise<string> {
	await page.browser.wait(`document.querySelector(${JSON.stringify(selector)}) !== null`);
	return page.browser.evaluate<string>(`document.querySelector(${JSON.stringify(selector)}).textContent`);
}

/** The session's agent thing's rows on the server: its own location and its main conversation's. */
async function stored(server: OpenedPage["server"], session: WorkspaceId) {
	const agents = await server.host.get(AgentStore, {}, context);
	const [row] = (await agents.agents.ofSession.page({ session: sessionOf(session) }, 1, context)).items;
	const own = (await agents.settings.ofAgentThing.page({ agentThing: row!.agentThing }, 10, context)).items;
	return {
		agentThing: row!.agentThing,
		location: row!.location?.folder,
		main: own.find(({ conversation }) => conversation === ROOT_CONVERSATION)?.location?.folder,
	};
}

/** A page at `viewport` signed in as `as`, for `test`. */
async function opened(
	viewport: Viewport,
	as: Parameters<typeof openPage>[0]["as"],
	test: (page: OpenedPage) => Promise<void>,
) {
	const page = await openPage({ plugins: [], as, viewport }, context);
	try {
		await test(page);
		assert.deepEqual(page.browser.errors, []);
		assert.deepEqual(page.server.errors, []);
	} finally {
		await page.close(context);
	}
}

describe("where a session runs", { skip: BROWSER_SKIP }, () => {
	it("opens the folder picker with Configure: a pick moves the session and its main conversation (desktop)", async () => {
		await opened(WIDE, owner, async (page) => {
			const { browser } = page;
			const folder = join(page.server.home, "code", "webshop");
			await mkdir(folder, { recursive: true });
			const { pi, session, machine } = await madeAt(page.server, folder);
			await page.open(sessionAddress(pi, session));
			await browser.wait(`document.querySelector(${JSON.stringify(PICKER)}) !== null`);
			assert.ok(
				await browser.evaluate(`document.querySelector("[data-title-bar] [data-sessions-location]") === null`),
				"not in the title bar",
			);
			await browser.screenshot(join(SHOTS, "where-desktop-1-icon.png"));
			await browser.click(PICKER);
			const home = commandRow("Home");
			await browser.wait(
				`document.querySelector(${JSON.stringify(home)})?.textContent.startsWith("Home/") === true`,
			);
			// The menu drawn whole (its opening transition done) before the shot.
			await browser.settled(home);
			await browser.screenshot(join(SHOTS, "where-desktop-2-picker.png"));
			await browser.click(home);
			await menuClosed(browser);
			await eventually(
				() => stored(page.server, session),
				(now) => now.location === page.server.home && now.main === page.server.home,
			);
			const by = (await owner(page.server, context)).person;
			const agents = await page.server.host.get(AgentStore, {}, context);
			assert.ok(
				(await agents.recent.ofMachine.page({ person: by, machine }, 10, context)).items.includes(
					ids.folder(page.server.home),
				),
				"the person's move is their recent folder",
			);
			await browser.screenshot(join(SHOTS, "where-desktop-3-moved.png"));
		});
	});

	it("opens it whole, read only, without Configure (phone)", async () => {
		let made: Awaited<ReturnType<typeof madeAt>> | undefined;
		let folder = "";
		const viewer = async (server: OpenedPage["server"], ctx: typeof context) => {
			folder = join(server.home, "code", "webshop");
			await mkdir(folder, { recursive: true });
			made = await madeAt(server, folder);
			return person(server, { name: "Kim", in: [made.session], role: "participant" }, ctx);
		};
		await opened(NARROW, viewer, async (page) => {
			const { browser } = page;
			await page.open(sessionAddress(made!.pi, made!.session));
			await browser.wait(`document.querySelector(${JSON.stringify(READ_ONLY)}) !== null`);
			assert.ok(await browser.evaluate(`document.querySelector(${JSON.stringify(PICKER)}) === null`), "no picker");
			const address = await browser.evaluate<string>("location.pathname + location.search");
			await browser.click(READ_ONLY);
			const whole = "[data-sessions-where-popup]";
			assert.equal(await textOf(page, `${whole} [data-sessions-where-folder]`), folder, "the full path");
			assert.match(await textOf(page, whole), /MachineThis device.*Folder/);
			await browser.screenshot(join(SHOTS, "where-phone-4-read-only.png"));
			await browser.back();
			await browser.wait(`document.querySelector(${JSON.stringify(whole)}) === null`);
			assert.equal(await browser.evaluate<string>("location.pathname + location.search"), address);
		});
	});
});
