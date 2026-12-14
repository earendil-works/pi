// A machine's terminals in its Settings (`machine-terminals-part.tsx`), in a browser, desktop and phone: a kept
// terminal's session the reader can't see is named as such in plain text, with nothing to press (an open would be
// refused and replace the Settings with "Not available"), and the page sends no `Locate` for it. The visible session's
// button, opening it at the click: `pane.test.ts` ("a machine's terminals in its Settings"). Needs This device's pi-env
// daemon (testing.md "Commands"). Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type FolderPath,
	sessionOf,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { Project } from "@earendil-works/p4/v1/coding";
import { type MachineId, ThisDevice } from "@earendil-works/p4/v1/environments";
import { OneThing } from "@earendil-works/p4/v1/server";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import {
	BROWSER_SKIP,
	DESKTOP,
	type OpenedPage,
	openPage,
	owner,
	PHONE,
	person,
	TEST_MODEL_PROVIDER,
	thingsStore,
	within,
} from "@earendil-works/p4/v1/testing";
import { pathTo, recordFrames, sentHolds } from "../../../test/page-tools.ts";
import { starterOpensWith } from "../../../test/starter-coding.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { Terminals } from "../own.ts";
import { closeTerminalTest } from "./kept-terminals.ts";

describe("a kept terminal's session the reader can't see", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`is named in plain text, nothing to press, no Locate sent (${form})`, async () => {
			// The terminal's shell, as the terminals suite runs it.
			process.env.SHELL = "/bin/sh";
			process.env.ENV = "";
			const dir = await mkdtemp(join(tmpdir(), "p4-kept-hidden-"));
			let pi: WorkspaceId | undefined;
			let page: OpenedPage | undefined;
			let hidden = "";
			let settings = "";
			try {
				page = await openPage(
					{
						plugins: [TEST_MODEL_PROVIDER],
						viewport,
						// A Visitor who may use This device (present at Pi) but has None on the project the kept terminal's
						// session is in.
						as: async (server, ctx) => {
							const store = await thingsStore(server.host, ctx);
							pi = store.pi;
							await starterOpensWith(store, pi, ctx);
							const one = await server.host.get(OneThing, { kind: ThisDevice.name }, ctx);
							// The seeded thing's id is This device's: a machine.
							const device = (await until(
								one.thing,
								(id) => id !== "",
								within("This device", ctx),
							)) as MachineId;
							one.release();
							const project = await store.makeWorkspace(
								{ kind: Project.name, workspace: pi, name: "webshop", input: { folder: dir }, by: BY },
								ctx,
							);
							const session = sessionOf(
								await store.makeWorkspace(
									{
										kind: SessionWorkspace.name,
										workspace: project,
										name: "Deploy fix",
										input: { location: { machine: device, folder: dir } },
										by: BY,
									},
									ctx,
								),
							);
							hidden = session;
							const visitor = await person(server, { name: "Visitor", in: [pi] }, ctx);
							await store.setRole(
								{
									workspace: project,
									party: { kind: "person", person: visitor.person },
									role: "none",
									source: BY,
									by: BY,
								},
								ctx,
							);
							await server.host.root(
								async (c) =>
									(await c.get(Terminals, { session })).open(
										{ at: { machine: device, folder: dir as FolderPath }, size: { cols: 80, rows: 24 } },
										c,
									),
								ctx,
								{ principal: await owner(server, ctx) },
							);
							settings = pathTo([pi], `/t/${device}/settings?app=pi.coding.app`);
							return visitor;
						},
					},
					context,
				);
				await recordFrames(page);
				await page.open(settings);
				const row = `[data-terminals-kept-group="session"] [data-terminals-kept]`;
				await page.browser.wait(`document.querySelector(${JSON.stringify(row)}) !== null`);
				assert.match(
					await page.browser.evaluate<string>(`document.querySelector(${JSON.stringify(row)}).textContent`),
					/a session you can't see/,
				);
				assert.equal(
					await page.browser.evaluate(`document.querySelector("[data-terminals-kept-session]") === null`),
					true,
					"nothing to press for a session the reader can't see",
				);
				const locates = (await sentHolds(page)).filter((hold) => hold.contract === "pi.things.locate");
				assert.equal(locates.filter((hold) => hold.params.includes(hidden)).length, 0, "no Locate for the session");
				assert.deepEqual(page.browser.errors, []);
			} finally {
				// The page and its server, then this Pi's kept terminals (testing.md, rule 10).
				if (pi !== undefined) await closeTerminalTest(pi, ...(page === undefined ? [] : [page]));
				await rm(dir, { recursive: true, force: true });
			}
		});
	}
});
