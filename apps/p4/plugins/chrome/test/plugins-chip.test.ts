// The owner's Plugins chip (`plugins-chip.tsx`) in a browser, on p4's real `pi.control.plugins`: a
// loaded plugin of the user root edited shows "1 plugin changed" to the owner, an apply that builds it clears the chip,
// a failed build shows "Apply failed", its accessible name; a person who isn't an owner sees no chip and never holds
// `pi.control.plugins` (the page's link frames); a person made an owner sees it live on their open page, and it goes
// live when the flag is taken; under a framing host's link base the chip's `href` is under it.
// Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import {
	BROWSER_SKIP,
	DESKTOP,
	ids,
	type OpenedPage,
	openPage,
	owner,
	type PagePerson,
	person,
	thingsStore,
} from "@earendil-works/p4/v1/testing";
import { recordFrames, sentHolds } from "../../../test/page-tools.ts";
import { hrefIs } from "../../../test/plugins/framing-host/href-is.ts";
import { LINK_BASE } from "../../../test/plugins/framing-host/link-base.ts";
import { WITHOUT_APPS } from "../../../test/support.ts";
import { eventually } from "../../../test/until.ts";
import { statusNames } from "./chrome-page.ts";

/** A web facet that builds. */
const WEB_OK = 'import { defineFacet } from "@earendil-works/p4/v1";\nexport default defineFacet(() => {});\n';

const CHIP = `document.querySelector("[data-plugins-chip]")`;

/** A framing host's link base (`LINK_BASE`), as the host bridge gives one. */
const FRAMING_HOST = fileURLToPath(new URL("../../../test/plugins/framing-host/", import.meta.url));

/** The Plugins page in the coding app, where the chip links. */
const PLUGINS_TAB = "/-/~plugins?app=pi.coding.app";

/** Whether the page's links sent a hold of `pi.control.plugins` (since `recordFrames`). */
const heldPlugins = async (page: OpenedPage) =>
	(await sentHolds(page)).some(({ contract }) => contract === "pi.control.plugins");

describe("the Plugins chip", { skip: BROWSER_SKIP }, () => {
	it("shows the owner what changed and what failed, and goes once applied", async () => {
		const page = await openPage(
			{
				plugins: [],
				as: owner,
				viewport: DESKTOP,
			},
			context,
		);
		try {
			await recordFrames(page);
			await page.open("/");
			await page.browser.wait(`document.querySelector("[data-account-menu]") !== null`);
			assert.equal(await page.browser.evaluate(`${CHIP} === null`), true);
			// The owner holds it from the page's start (the recording sees a hold when there is one).
			await eventually(
				() => heldPlugins(page),
				(held) => held,
			);
			await mkdir(page.server.userRoot, { recursive: true });
			await writeFile(join(page.server.userRoot, "probe.web.tsx"), WEB_OK);
			// A new plugin is a change of the set, which the next apply loads: no plugin changed yet.
			await page.server.apply(context);
			await writeFile(join(page.server.userRoot, "probe.web.tsx"), `${WEB_OK}// edited\n`);
			await page.browser.wait(`${CHIP}?.textContent === "1 plugin changed"`);
			await page.server.apply(context);
			await page.browser.wait(`${CHIP} === null`);
			await writeFile(join(page.server.userRoot, "probe.web.tsx"), "export const broken = ;\n");
			await page.browser.wait(`${CHIP}?.textContent === "1 plugin changed"`);
			await page.server.apply(context);
			await page.browser.wait(`${CHIP}?.textContent === "Apply failed"`);
			assert.equal(await page.browser.evaluate(`${CHIP}.getAttribute("role")`), "status");
			// Astra, ERNDL-1271 round 1, should 8: a status names itself only by its label, not by its text.
			assert.ok((await statusNames(page)).includes("Apply failed"));
			assert.deepEqual(page.browser.errors, []);
			assert.deepEqual(page.server.errors, []);
		} finally {
			await page.close(context);
		}
	});

	it("is not shown to a person who isn't an owner, who never holds pi.control.plugins", async () => {
		const page = await openPage(
			// The built-in apps left out: home has nothing to show (its own case is the Plugins page's).
			{
				plugins: [],
				leaveOut: WITHOUT_APPS,
				as: { kind: "person", person: ids.person("kim"), name: "kim" },
				viewport: DESKTOP,
			},
			context,
		);
		try {
			await mkdir(page.server.userRoot, { recursive: true });
			await writeFile(join(page.server.userRoot, "probe.web.tsx"), WEB_OK);
			await recordFrames(page);
			await page.open("/");
			await page.browser.wait(`document.querySelector("[data-account-menu]") !== null`);
			await page.browser.wait(`document.querySelector("[data-note='nothingToShow']") !== null`);
			assert.equal(await page.browser.evaluate(`${CHIP} === null`), true);
			// Me is in (the account menu shows): the page decided, and asked for no pi.control.plugins.
			assert.equal(await heldPlugins(page), false);
			assert.deepEqual(page.browser.errors, []);
		} finally {
			await page.close(context);
		}
	});

	it("shows a person made an owner the chip live, and takes it away live with the flag", async () => {
		let kim: PagePerson | undefined;
		const page = await openPage(
			{
				plugins: [],
				as: async (server, ctx) => {
					const { pi } = await thingsStore(server.host, ctx);
					kim = await person(server, { name: "Kim", in: [pi], role: "viewer" }, ctx);
					return kim;
				},
				viewport: DESKTOP,
			},
			context,
		);
		try {
			// A plugin of the user root whose web facet fails to build: an owner's chip says Apply failed.
			await mkdir(page.server.userRoot, { recursive: true });
			await writeFile(join(page.server.userRoot, "probe.web.tsx"), "export const broken = ;\n");
			await page.server.apply(context);
			await page.open("/");
			await page.browser.wait(`document.querySelector("[data-account-menu]") !== null`);
			assert.ok(await page.browser.evaluate(`${CHIP} === null`), "no chip while Kim is no owner");
			const things = await thingsStore(page.server.host, context);
			await things.setOwner({ person: kim!.person, owner: true }, context);
			await page.browser.wait(`${CHIP}?.textContent === "Apply failed"`);
			await things.setOwner({ person: kim!.person, owner: false }, context);
			await page.browser.wait(`${CHIP} === null`);
			assert.deepEqual(page.browser.errors, []);
		} finally {
			await page.close(context);
		}
	});

	it("links to the Plugins page under a framing host's link base", async () => {
		const page = await openPage({ plugins: [FRAMING_HOST], as: owner, viewport: DESKTOP }, context);
		try {
			await mkdir(page.server.userRoot, { recursive: true });
			await writeFile(join(page.server.userRoot, "probe.web.tsx"), WEB_OK);
			await page.server.apply(context);
			await page.open("/");
			await writeFile(join(page.server.userRoot, "probe.web.tsx"), `${WEB_OK}// edited\n`);
			await hrefIs(
				() =>
					page.browser.evaluate<string | null>(
						`document.querySelector("[data-plugins-link]")?.getAttribute("href") ?? null`,
					),
				`${LINK_BASE}${PLUGINS_TAB}`,
				"the chip's href under the link base",
			);
			assert.deepEqual(page.browser.errors, []);
		} finally {
			await page.close(context);
		}
	});
});
