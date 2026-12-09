// Super Admin's tree (admin-tree.tsx): Pi at the top as the reader sees it, inert nodes named with no actions, nodes
// off the reader's paths absent; an open node watches its children (a closed one holds nothing) and lists them live and
// by name, then the Archived fold, the things (from above folded, the management listing's bare rows for a manager,
// fixed things locked) and the People fold (Share's order, owners first and marked; a guest sees only herself
// and the owners); the fold holding the focused tab opens and marks it; a tab switch sorts no unchanged list; a closed
// Archived fold holds nothing; a collapsed node's holds are released once the page's linger ends; a phone level
// archived while shown says Not available; the phone's controls are 48 px targets. Dragging a workspace node:
// `admin-drag.test.ts`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SessionWorkspace, sessionOf } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, ids, PHONE } from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
import { LONG_TIMERS } from "../../things/test/hooks-world.ts";
import { recordFrames, sentFrames, sentHolds } from "../../things/test/page-world.ts";
import { adminPage, at, gone, PAINTED, press, shows } from "./admin-page.ts";

/** The names of the nodes the content of workspace `id` lists, in order. */
const childNames = (id: string) =>
	`[...document.querySelectorAll("[data-admin-content='${id}'] > div > div > [data-admin-node]")]
		.map((n) => n.textContent)`;

describe("Super Admin's tree", { skip: BROWSER_SKIP }, () => {
	it("lists a workspace's groups for the owner: things, from above folded, people (desktop)", async () => {
		await adminPage(
			"anna",
			{ viewport: DESKTOP },
			async (page, world) => {
				await page.open("/?app=pi.admin.app");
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
				await page.open("/?app=pi.admin.app");
				await shows(page, `[data-admin-inert][data-admin-node='${world.pi}']`);
				await shows(page, `[data-admin-node='${world.family}']:not([data-admin-inert])`);
				await shows(page, `[data-admin-node='${world.coding}']:not([data-admin-inert])`);
				// Pi inert: its row has no menu; and no Plugins node for a member.
				assert.ok(
					await page.browser.evaluate(
						`document.querySelector("[data-admin-node='${world.pi}']")
							.parentElement.querySelector("[data-admin-more]") === null`,
					),
					"an inert node has no menu",
				);
				assert.ok(await gone(page, "[data-admin-plugins-node]"), "no Plugins node for a non-owner");
				assert.ok(await gone(page, `[data-admin-things='${world.pi}']`));
			},
			"tree-member-desktop",
		);
	});

	it("shows Kim, a Viewer by invite, everyone with a role at Deploy fix, the owner marked (desktop)", async () => {
		await adminPage("kim", { viewport: DESKTOP }, async (page, world) => {
			await page.open(`/w/${world.pi}/${world.coding}/${world.p3}/${world.deploy}?app=pi.admin.app`);
			await press(page, `[data-admin-fold='people.${world.deploy}']`);
			const rows = `[...document.querySelector("[data-admin-people='${world.deploy}']").children]
				.map((row) => row.firstElementChild.textContent
					+ (row.querySelector("[data-admin-owner]") === null ? "" : " (owner)"))`;
			await page.browser.wait(`${rows}.length === 3`);
			// Anyone with a role sees the people list: Leo from Coding, the owner from Pi.
			assert.deepEqual(await page.browser.evaluate(rows), ["Anna (owner)", "kim", "leo"]);
		});
	});

	it("holds a node's lists only while it is open, and follows its children live and by name (desktop)", async () => {
		await adminPage("anna", { viewport: DESKTOP }, async (page, world, writes) => {
			await recordFrames(page);
			await page.open("/?app=pi.admin.app");
			await shows(page, `[data-admin-node='${world.coding}']`);
			const thingsOf = async (workspace: string) =>
				(await sentHolds(page)).filter(
					({ contract, params }) => contract === "pi.things.managed-things-list" && params.includes(workspace),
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
			await page.open("/?app=pi.admin.app");
			await press(page, `[data-admin-toggle='${world.coding}']`);
			await press(page, `[data-admin-fold='people.${world.coding}']`);
			await shows(page, `[data-admin-people='${world.coding}'] [data-admin-party]`);
			await shows(page, `[data-admin-things='${world.coding}']`);
			const held = (contract: string) => async () =>
				(await sentHolds(page)).filter((hold) => hold.contract === contract && hold.params.includes(world.coding));
			const [things] = await held("pi.things.managed-things-list")();
			const [people] = await held("pi.things.share-list")();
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

	it("lists a manager's bare row, which opens its Settings, and marks a fixed thing's lock (desktop)", async () => {
		await adminPage(
			"leo",
			{ viewport: DESKTOP, plugins: ["test/plugins/fixed-probe"] },
			async (page, world, writes) => {
				// Leo, an Editor of Coding, isn't let in on Secret (his own None row on it) but may move it: a bare row.
				const leo = { kind: "person", person: world.person.leo } as const;
				const secret = await writes.thing("Secret", { workspace: world.coding });
				await writes.role(leo, "none", { workspace: world.coding, thing: secret });
				const crew = await writes.workspace("Crew", world.coding, ids.kind("p4-test-fixed-probe.crew"));
				await page.open("/?app=pi.admin.app");
				await press(page, `[data-admin-toggle='${world.coding}']`);
				await shows(page, `[data-admin-thing='${secret}']`);
				// No "no access" mark: every row a reader sees opens for them (its Settings here).
				assert.ok(await gone(page, "[data-admin-bare]"));
				await press(page, `[data-admin-thing='${secret}']`);
				await shows(page, "[data-admin-tab-settings]");
				await press(page, `[data-admin-toggle='${crew}']`);
				await shows(page, `[data-admin-things='${crew}'] [data-admin-lock]`);
			},
			"tree-bare-fixed-desktop",
		);
	});

	it("orders People as Share does: the owners, named, then unnamed agents; a None row takes one out (desktop)", async () => {
		// Opus, ERNDL-1274 round 1, must 2 (target §14); should 2: an unnamed agent's row opens nothing.
		await adminPage("leo", { viewport: DESKTOP }, async (page, world, writes) => {
			const lab = await writes.workspace("Lab", world.pi);
			await writes.role({ kind: "agent", session: sessionOf(lab) }, "editor", { workspace: world.coding });
			await writes.person("Zed", world.coding);
			// Amy comes from Pi; her None row at Coding takes her out there.
			const amy = await writes.person("Amy", world.pi);
			await writes.role({ kind: "person", person: amy }, "none", { workspace: world.coding });
			await page.open("/?app=pi.admin.app");
			await press(page, `[data-admin-toggle='${world.coding}']`);
			await press(page, `[data-admin-fold='people.${world.coding}']`);
			const rows = `[...document.querySelector("[data-admin-people='${world.coding}']").children]
				.map((row) => row.firstElementChild.textContent
					+ (row.querySelector("[data-admin-owner]") === null ? "" : " (owner)"))`;
			await page.browser.wait(`${rows}.length === 4`);
			assert.deepEqual(
				await page.browser.evaluate(rows),
				["Anna (owner)", "leo", "Zed", "an agent"],
				"People in Share's order, the owner first",
			);
			// The unnamed agent is text, no button.
			assert.equal(
				await page.browser.evaluate(
					`[...document.querySelectorAll("[data-admin-people='${world.coding}'] [data-admin-party]")].length`,
				),
				3,
			);
		});
	});

	it("opens and marks a focused person in the People fold (desktop)", async () => {
		// Astra, ERNDL-1274 round 1, should 2.
		await adminPage("anna", { viewport: DESKTOP }, async (page, world) => {
			await page.open(`/-/p.${world.coding}.${world.person.leo}~v.pi.things.person?app=pi.admin.app`);
			await shows(page, "[data-admin-tab-view='pi.things.person']");
			await page.browser.wait(
				`document.querySelector("[data-admin-fold='people.${world.coding}']")?.getAttribute("aria-expanded") === "true"`,
			);
			await page.browser.wait(
				`document.querySelector("[data-admin-focused][data-admin-party]")?.textContent === "leo"`,
			);
		});
	});

	it("opens From above when it holds the focused thing (desktop)", async () => {
		await adminPage("anna", { viewport: DESKTOP }, async (page, world) => {
			await page.open(`/-/t.${world.p3}.${world.recipes}~v.pi.notes.notes?app=pi.admin.app`);
			await shows(page, "[data-admin-tab-view='pi.notes.notes']");
			await page.browser.wait(
				`document.querySelector("[data-admin-fold='above.${world.p3}']")?.getAttribute("aria-expanded") === "true"`,
			);
			await shows(
				page,
				`[data-admin-things='${world.p3}'] [data-admin-focused][data-admin-thing='${world.recipes}']`,
			);
		});
	});

	it("sorts no unchanged list on a tab switch (desktop)", async () => {
		// Astra, ERNDL-1274 round 1, must 8: the sorts of Pi's things counted across a switch to Plugins.
		await adminPage("anna", { viewport: DESKTOP }, async (page, world) => {
			await page.open("/?app=pi.admin.app");
			await shows(page, `[data-admin-thing='${world.recipes}']`);
			await page.browser.evaluate(`(() => {
				const sort = Array.prototype.sort;
				window.treeSorts = 0;
				Array.prototype.sort = function (compare) {
					if (this.some((x) => x?.row?.thing === "${world.recipes}" || x?.thing === "${world.recipes}")) window.treeSorts++;
					return sort.call(this, compare);
				};
			})()`);
			// The counter sees a sort of the rows' shape (a positive control), then starts from zero.
			await page.browser.evaluate(`[{ thing: "${world.recipes}", name: "Recipes" }].sort()`);
			assert.equal(await page.browser.evaluate("window.treeSorts"), 1);
			await page.browser.evaluate("window.treeSorts = 0");
			await press(page, "[data-admin-plugins-node]");
			await shows(page, "[data-admin-plugins]");
			await page.browser.evaluate(PAINTED);
			assert.equal(await page.browser.evaluate("window.treeSorts"), 0, "a tree list sorted again on the tab switch");
		});
	});

	it("holds nothing for a closed Archived fold, and its list while open (desktop)", async () => {
		// Opus, ERNDL-1274 round 1, should 6.
		await adminPage("anna", { viewport: DESKTOP }, async (page, world) => {
			await recordFrames(page);
			await page.open("/?app=pi.admin.app");
			await shows(page, `[data-admin-fold='archived.${world.pi}']`);
			const archived = async () =>
				(await sentHolds(page)).filter(({ contract }) => contract === "pi.things.archived-list").length;
			assert.equal(await archived(), 0, "a closed fold holds no list");
			await press(page, `[data-admin-fold='archived.${world.pi}']`);
			await shows(page, `[data-admin-archived='${world.pi}']`);
			assert.equal(await archived(), 1);
		});
	});

	it("says Not available for a phone level archived while shown, its entry kept (phone)", async () => {
		// Astra, ERNDL-1274 round 1, must 7.
		await adminPage("anna", { viewport: PHONE }, async (page, world, writes) => {
			await page.open(`/-/w.${world.family}~tree?app=pi.admin.app`);
			await shows(page, `[data-admin-level='${world.family}']`);
			await writes.store((store, ctx) =>
				store.setArchived({ parent: world.pi, workspace: world.family, archived: true }, ctx),
			);
			await shows(page, "[data-admin-not-available]");
			await at(page, `/-/w.${world.family}~tree?app=pi.admin.app`);
			const text = await page.browser.evaluate<string>(`document.querySelector("[data-admin-app]").innerText`);
			assert.ok(!text.includes("Family"), text);
		});
	});

	it("makes the phone's controls 48 px touch targets themselves (phone)", async () => {
		// Astra, ERNDL-1274 round 1, should 1.
		await adminPage("anna", { viewport: PHONE }, async (page, world) => {
			await page.open("/?app=pi.admin.app");
			await shows(page, `[data-admin-fold='people.${world.pi}']`);
			await shows(page, `[data-admin-node='${world.family}']`);
			// Each measured control once it shows: a row's ⋯ and a thing come with their own holds, later than the level.
			await shows(page, "[data-admin-more]");
			await shows(page, "[data-admin-thing]");
			const heights = await page.browser.evaluate<Record<string, number>>(
				`Object.fromEntries(
					["[data-admin-fold]", "[data-admin-node='${world.family}']", "[data-admin-more]", "[data-admin-thing]"]
						.map((s) => [s, document.querySelector(s).getBoundingClientRect().height]),
				)`,
			);
			// Astra, ERNDL-1274 round 1 recheck, should 18: the Plugins node and a tab's way back to the tree too.
			const height = (selector: string) =>
				page.browser.evaluate<number>(
					`document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect().height`,
				);
			heights.plugins = await height("[data-admin-plugins-node]");
			await press(page, "[data-admin-plugins-node]");
			await shows(page, "[data-admin-to-tree]");
			heights.toTree = await height("[data-admin-to-tree]");
			assert.ok(
				Object.values(heights).every((each) => each >= 48),
				JSON.stringify(heights),
			);
		});
	});

	it("draws a session row's status mark, a plain workspace none (desktop)", async () => {
		// 1274 lands after ERNDL-1276: the tree's session rows carry `markOf` through `SessionMark` (both issues say so).
		await adminPage("anna", { viewport: DESKTOP }, async (page, world, writes) => {
			const session = await writes.workspace("Hotfix", world.p3, SessionWorkspace.name);
			await writes.store((store, ctx) =>
				store.setFacts(
					{ kind: SessionWorkspace.name, row: session, touchedAt: ids.epochMs(1), attention: "working" },
					ctx,
				),
			);
			await page.open("/?app=pi.admin.app");
			await press(page, `[data-admin-toggle='${world.coding}']`);
			await press(page, `[data-admin-toggle='${world.p3}']`);
			await shows(page, `[data-admin-node='${session}'] ~ [data-session-mark='working']`);
			assert.ok(await gone(page, `[data-admin-node='${world.deploy}'] ~ [data-session-mark]`));
		});
	});

	it("folds the groups within a phone's level (phone)", async () => {
		await adminPage(
			"anna",
			{ viewport: PHONE },
			async (page, world) => {
				await page.open(`/-/w.${world.p3}~tree?app=pi.admin.app`);
				await shows(page, `[data-admin-level='${world.p3}']`);
				await shows(page, `[data-admin-node='${world.deploy}']`);
				await shows(page, `[data-admin-thing='${world.plan}']`);
				await press(page, `[data-admin-fold='above.${world.p3}']`);
				await shows(page, `[data-admin-thing='${world.recipes}']`);
			},
			"level-phone",
		);
	});

	it("lists a kind with no ticks to nobody: Pi's Built-in key vault, not even to the owner (desktop)", async () => {
		// Mario: nothing to open or govern, so no row; on main Super Admin marked it "held by Pi".
		await adminPage("anna", { viewport: DESKTOP }, async (page, world) => {
			await page.open("/?app=pi.admin.app");
			await shows(page, `[data-admin-things='${world.pi}'] [data-admin-thing='${world.recipes}']`);
			assert.equal(
				await page.browser.evaluate(
					`[...document.querySelectorAll("[data-admin-thing]")].some((n) => n.textContent === "Built-in key vault")`,
				),
				false,
			);
		});
	});
});
