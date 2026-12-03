// Super Admin's tree (admin-tree.tsx): Pi at the top as the reader sees it, inert nodes named with no actions, nodes off
// the reader's paths absent; an open node watches its children (a closed one holds nothing) and lists them live and by
// name, then the Archived fold, the things (from above folded, the management listing's bare rows for a manager, fixed
// things locked) and the People fold (a guest sees only herself); a collapsed node's holds are released once the
// page's linger ends.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
import { LONG_TIMERS } from "../../things/test/hooks-world.ts";
import { recordFrames, sentFrames, sentHolds } from "../../things/test/page-world.ts";
import { adminPage, gone, press, shows } from "./admin-page.ts";

/** The names of the nodes the content of workspace `id` lists, in order. */
const childNames = (id: string) =>
	`[...document.querySelectorAll("[data-admin-content='${id}'] > div > div > [data-admin-node]")].map((n) => n.textContent)`;

describe("Super Admin's tree", { skip: BROWSER_SKIP }, () => {
	it("lists a workspace's groups for the owner: things, from above folded, people (desktop)", async () => {
		await adminPage(
			"anna",
			{ viewport: DESKTOP },
			async (page, world) => {
				await page.open("/?app=admin.app");
				await shows(page, `[data-admin-thing='${world.recipes}']`);
				await press(page, `[data-admin-toggle='${world.coding}']`);
				await press(page, `[data-admin-toggle='${world.p3}']`);
				await shows(page, `[data-admin-things='${world.p3}'] [data-admin-thing='${world.plan}']`);
				// Recipes comes down from Pi: folded under From above, named where it comes from.
				assert.ok(await gone(page, `[data-admin-things='${world.p3}'] [data-admin-thing='${world.recipes}']`));
				await press(page, `[data-admin-fold='above.${world.p3}']`);
				await shows(page, `[data-admin-things='${world.p3}'] [data-admin-thing='${world.recipes}']`);
				await press(page, `[data-admin-fold='people.${world.coding}']`);
				await shows(page, `[data-admin-people='${world.coding}'] [data-admin-party]`);
				const text = await page.browser.evaluate<string>("document.querySelector('[data-admin-tree]').innerText");
				assert.match(text, /from Pi/);
				assert.doesNotMatch(text, /\d+ (things|people|workspaces)/);
			},
			"tree-owner-desktop",
		);
	});

	it("shows Leo, a member, Pi inert with no actions and his own workspaces below (desktop)", async () => {
		await adminPage(
			"leo",
			{ viewport: DESKTOP },
			async (page, world) => {
				await page.open("/?app=admin.app");
				await shows(page, `[data-admin-inert][data-admin-node='${world.pi}']`);
				await shows(page, `[data-admin-node='${world.family}']:not([data-admin-inert])`);
				await shows(page, `[data-admin-node='${world.coding}']:not([data-admin-inert])`);
				// Pi inert: its row has no menu; and no Plugins node for a member.
				assert.ok(
					await page.browser.evaluate(
						`document.querySelector("[data-admin-node='${world.pi}']").parentElement.querySelector("[data-admin-more]") === null`,
					),
					"an inert node has no menu",
				);
				assert.ok(await gone(page, "[data-admin-plugins-node]"), "no Plugins node for a non-owner");
				assert.ok(await gone(page, `[data-admin-things='${world.pi}']`));
			},
			"tree-member-desktop",
		);
	});

	it("shows Kim only herself among Deploy fix's people (desktop)", async () => {
		await adminPage("kim", { viewport: DESKTOP }, async (page, world) => {
			await page.open(`/w/${world.pi}/${world.coding}/${world.p3}/${world.deploy}?app=admin.app`);
			await press(page, `[data-admin-fold='people.${world.deploy}']`);
			await shows(page, `[data-admin-people='${world.deploy}'] [data-admin-party]`);
			assert.deepEqual(
				await page.browser.evaluate(
					`[...document.querySelectorAll("[data-admin-people='${world.deploy}'] [data-admin-party]")].map((p) => p.textContent)`,
				),
				["kim"],
			);
		});
	});

	it("holds a node's lists only while it is open, and follows its children live and by name (desktop)", async () => {
		await adminPage("anna", { viewport: DESKTOP }, async (page, world, writes) => {
			await recordFrames(page);
			await page.open("/?app=admin.app");
			await shows(page, `[data-admin-node='${world.coding}']`);
			const thingsOf = async (workspace: string) =>
				(await sentHolds(page)).filter(
					({ contract, params }) => contract === "things.managed-things-list" && params.includes(workspace),
				).length;
			assert.equal(await thingsOf(world.coding), 0, "a closed node holds no list");
			await press(page, `[data-admin-toggle='${world.coding}']`);
			await shows(page, `[data-admin-things='${world.coding}']`);
			assert.equal(await thingsOf(world.coding), 1);
			await writes.workspace("éclair", world.coding);
			await writes.workspace("Apple", world.coding);
			await page.browser.wait(`${childNames(world.coding)}.join() === "Apple,éclair,p3"`);
			await writes.rename(world.p3, "Banana");
			await page.browser.wait(`${childNames(world.coding)}.join() === "Apple,Banana,éclair"`);
		});
	});

	it("releases a collapsed node's holds once the page's linger ends, and none before (desktop)", async () => {
		await adminPage("anna", { viewport: DESKTOP }, async (page, world) => {
			await page.browser.call("Page.addScriptToEvaluateOnNewDocument", { source: LONG_TIMERS });
			await recordFrames(page);
			await page.open("/?app=admin.app");
			await press(page, `[data-admin-toggle='${world.coding}']`);
			await press(page, `[data-admin-fold='people.${world.coding}']`);
			await shows(page, `[data-admin-people='${world.coding}'] [data-admin-party]`);
			await shows(page, `[data-admin-things='${world.coding}']`);
			const held = (contract: string) => async () =>
				(await sentHolds(page)).filter((hold) => hold.contract === contract && hold.params.includes(world.coding));
			const [things] = await held("things.managed-things-list")();
			const [people] = await held("things.people-list")();
			assert.ok(things !== undefined && people !== undefined, "the open node holds its things and its people");
			const released = async () =>
				(await sentFrames(page)).flatMap((frame) => (frame.kind === "release" ? [frame.id] : []));
			const before = await page.browser.evaluate<number>("window.longTimers.length");
			await press(page, `[data-admin-toggle='${world.coding}']`);
			await page.browser.wait(`window.longTimers.slice(${before}).filter((t) => t.state === "armed").length >= 2`);
			const armed = await page.browser.evaluate<{ id: number; ms: number }[]>(
				`window.longTimers.slice(${before}).filter((t) => t.state === "armed").map(({ id, ms }) => ({ id, ms }))`,
			);
			assert.ok(
				armed.every(({ ms }) => ms === 30_000),
				"the page's 30 s linger",
			);
			assert.ok(!(await released()).includes(things.id), "kept until the linger ends");
			for (const { id } of armed) await page.browser.evaluate(`window.fireLongTimer(${id})`);
			await eventually(released, (ids) => ids.includes(things.id) && ids.includes(people.id)).catch(() => {
				throw new Error("a collapsed node's lists were never released");
			});
		});
	});

	it("marks a manager's bare rows and a fixed thing's lock (desktop)", async () => {
		await adminPage(
			"leo",
			{ viewport: DESKTOP, plugins: ["test/plugins/fixed-probe"] },
			async (page, world, writes) => {
				const leo = { kind: "person", person: world.person.leo } as const;
				const secret = await writes.thing("Secret", { workspace: world.coding, without: { everyone: "all" } });
				await writes.tick(world.coding, "link", { party: leo, workspace: world.coding });
				const crew = await writes.workspace("Crew", world.coding, "fixed-probe.crew");
				await page.open("/?app=admin.app");
				await press(page, `[data-admin-toggle='${world.coding}']`);
				await shows(page, `[data-admin-thing='${secret}']`);
				await shows(page, "[data-admin-bare]");
				await press(page, `[data-admin-toggle='${crew}']`);
				await shows(page, `[data-admin-things='${crew}'] [data-admin-lock]`);
			},
			"tree-bare-fixed-desktop",
		);
	});

	it("folds the groups within a phone's level (phone)", async () => {
		await adminPage(
			"anna",
			{ viewport: PHONE },
			async (page, world) => {
				await page.open(`/-/w.${world.p3}~tree?app=admin.app`);
				await shows(page, `[data-admin-level='${world.p3}']`);
				await shows(page, `[data-admin-node='${world.deploy}']`);
				await shows(page, `[data-admin-thing='${world.plan}']`);
				await press(page, `[data-admin-fold='above.${world.p3}']`);
				await shows(page, `[data-admin-thing='${world.recipes}']`);
			},
			"level-phone",
		);
	});
});
