// Super Admin's tree (admin-tree.tsx): Pi at the top as the reader sees it, inert nodes named with no actions, nodes
// off the reader's paths absent; an open node watches its children (a closed one holds nothing) and lists them live and
// by name, then the Archived fold, the things (from above folded, the management listing's bare rows for a manager,
// fixed things locked) and the People fold (Who is here's order, hidden and owners marked; a guest sees only herself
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
				await page.open("/?app=@earendil-works/p4-admin.app");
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
				await page.open("/?app=@earendil-works/p4-admin.app");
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

	it("shows Kim only herself and the owner, marked, among Deploy fix's people (desktop)", async () => {
		await adminPage("kim", { viewport: DESKTOP }, async (page, world) => {
			await page.open(`/w/${world.pi}/${world.coding}/${world.p3}/${world.deploy}?app=@earendil-works/p4-admin.app`);
			await press(page, `[data-admin-fold='people.${world.deploy}']`);
			const rows = `[...document.querySelector("[data-admin-people='${world.deploy}']").children]
				.map((row) => row.firstElementChild.textContent
					+ (row.querySelector("[data-admin-owner]") === null ? "" : " (owner)"))`;
			await page.browser.wait(`${rows}.length === 2`);
			// A guest sees no other member, but every owner.
			assert.deepEqual(await page.browser.evaluate(rows), ["Anna (owner)", "kim"]);
		});
	});

	it("holds a node's lists only while it is open, and follows its children live and by name (desktop)", async () => {
		await adminPage("anna", { viewport: DESKTOP }, async (page, world, writes) => {
			await recordFrames(page);
			await page.open("/?app=@earendil-works/p4-admin.app");
			await shows(page, `[data-admin-node='${world.coding}']`);
			const thingsOf = async (workspace: string) =>
				(await sentHolds(page)).filter(
					({ contract, params }) =>
						contract === "@earendil-works/p4-things.managed-things-list" && params.includes(workspace),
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
			await page.open("/?app=@earendil-works/p4-admin.app");
			await press(page, `[data-admin-toggle='${world.coding}']`);
			await press(page, `[data-admin-fold='people.${world.coding}']`);
			await shows(page, `[data-admin-people='${world.coding}'] [data-admin-party]`);
			await shows(page, `[data-admin-things='${world.coding}']`);
			const held = (contract: string) => async () =>
				(await sentHolds(page)).filter((hold) => hold.contract === contract && hold.params.includes(world.coding));
			const [things] = await held("@earendil-works/p4-things.managed-things-list")();
			const [people] = await held("@earendil-works/p4-things.people-list")();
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
				const crew = await writes.workspace("Crew", world.coding, ids.kind("p4-test-fixed-probe.crew"));
				await page.open("/?app=@earendil-works/p4-admin.app");
				await press(page, `[data-admin-toggle='${world.coding}']`);
				await shows(page, `[data-admin-thing='${secret}']`);
				await shows(page, "[data-admin-bare]");
				assert.equal(await page.browser.text("[data-admin-bare]"), "no access");
				await press(page, `[data-admin-toggle='${crew}']`);
				await shows(page, `[data-admin-things='${crew}'] [data-admin-lock]`);
			},
			"tree-bare-fixed-desktop",
		);
	});

	it("orders People as Who is here does: named, then unnamed agents, hidden last and marked (desktop)", async () => {
		// Opus, ERNDL-1274 round 1, must 2 (target §14); should 2: an unnamed agent's row opens nothing.
		await adminPage("leo", { viewport: DESKTOP }, async (page, world, writes) => {
			const lab = await writes.workspace("Lab", world.pi);
			await writes.putIn({ kind: "agent", session: sessionOf(lab) }, world.coding);
			await writes.person("Zed", world.coding);
			// Amy comes from Pi: a party from above is what a Manage people holder hides here.
			const amy = await writes.person("Amy", world.pi);
			await writes.hide({ kind: "party", party: { kind: "person", person: amy } }, world.coding);
			await writes.tick(world.coding, "managePeople", {
				workspace: world.coding,
				party: { kind: "person", person: world.person.leo },
			});
			await page.open("/?app=@earendil-works/p4-admin.app");
			await press(page, `[data-admin-toggle='${world.coding}']`);
			await press(page, `[data-admin-fold='people.${world.coding}']`);
			const rows = `[...document.querySelector("[data-admin-people='${world.coding}']").children]
				.map((row) => row.firstElementChild.textContent
					+ (row.querySelector("[data-admin-owner]") === null ? "" : " (owner)")
					+ (row.querySelector("[data-admin-hidden]") === null ? "" : " (hidden)"))`;
			await page.browser.wait(`${rows}.length === 5`);
			assert.deepEqual(
				await page.browser.evaluate(rows),
				["Anna (owner)", "leo", "Zed", "an agent", "Amy (hidden)"],
				"People in Who is here's order, the owner among the named",
			);
			// The unnamed agent is text, no button; the hidden person carries the mark.
			assert.equal(
				await page.browser.evaluate(
					`[...document.querySelectorAll("[data-admin-people='${world.coding}'] [data-admin-party]")].length`,
				),
				4,
			);
		});
	});

	it("opens and marks a focused person in the People fold (desktop)", async () => {
		// Astra, ERNDL-1274 round 1, should 2.
		await adminPage("anna", { viewport: DESKTOP }, async (page, world) => {
			await page.open(
				`/-/p.${world.coding}.${world.person.leo}~v.@earendil-works:p4-things.person?app=@earendil-works/p4-admin.app`,
			);
			await shows(page, "[data-admin-tab-view='@earendil-works/p4-things.person']");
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
			await page.open(
				`/-/t.${world.p3}.${world.recipes}~v.@earendil-works:p4-notes.notes?app=@earendil-works/p4-admin.app`,
			);
			await shows(page, "[data-admin-tab-view='@earendil-works/p4-notes.notes']");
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
			await page.open("/?app=@earendil-works/p4-admin.app");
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
			await page.open("/?app=@earendil-works/p4-admin.app");
			await shows(page, `[data-admin-fold='archived.${world.pi}']`);
			const archived = async () =>
				(await sentHolds(page)).filter(({ contract }) => contract === "@earendil-works/p4-things.archived-list")
					.length;
			assert.equal(await archived(), 0, "a closed fold holds no list");
			await press(page, `[data-admin-fold='archived.${world.pi}']`);
			await shows(page, `[data-admin-archived='${world.pi}']`);
			assert.equal(await archived(), 1);
		});
	});

	it("says Not available for a phone level archived while shown, its entry kept (phone)", async () => {
		// Astra, ERNDL-1274 round 1, must 7.
		await adminPage("anna", { viewport: PHONE }, async (page, world, writes) => {
			await page.open(`/-/w.${world.family}~tree?app=@earendil-works/p4-admin.app`);
			await shows(page, `[data-admin-level='${world.family}']`);
			await writes.store((store, ctx) =>
				store.setArchived({ parent: world.pi, workspace: world.family, archived: true }, ctx),
			);
			await shows(page, "[data-admin-not-available]");
			await at(page, `/-/w.${world.family}~tree?app=@earendil-works/p4-admin.app`);
			const text = await page.browser.evaluate<string>(`document.querySelector("[data-admin-app]").innerText`);
			assert.ok(!text.includes("Family"), text);
		});
	});

	it("makes the phone's controls 48 px touch targets themselves (phone)", async () => {
		// Astra, ERNDL-1274 round 1, should 1.
		await adminPage("anna", { viewport: PHONE }, async (page, world) => {
			await page.open("/?app=@earendil-works/p4-admin.app");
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
			await page.open("/?app=@earendil-works/p4-admin.app");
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
				await page.open(`/-/w.${world.p3}~tree?app=@earendil-works/p4-admin.app`);
				await shows(page, `[data-admin-level='${world.p3}']`);
				await shows(page, `[data-admin-node='${world.deploy}']`);
				await shows(page, `[data-admin-thing='${world.plan}']`);
				await press(page, `[data-admin-fold='above.${world.p3}']`);
				await shows(page, `[data-admin-thing='${world.recipes}']`);
			},
			"level-phone",
		);
	});

	it("offers nothing on a kind with no ticks: Pi's Local key vault, marked held by Pi with its reason (desktop)", async () => {
		// Mario, 2026-12-04: a kind with no ticks (the secrets plugin's file vault, `ticks: {}`) is held by Pi itself.
		await adminPage("anna", { viewport: DESKTOP }, async (page, world) => {
			await page.open("/?app=@earendil-works/p4-admin.app");
			const mark = `[data-admin-things='${world.pi}'] [data-admin-sealed-mark]`;
			await shows(page, mark);
			const row = `document.querySelector("${mark}").parentElement`;
			// Opus, ERNDL-1274 after-landing review, should 1: a visible mark, its reason its description.
			assert.deepEqual(
				await page.browser.evaluate(
					`(() => { const mark = ${row}.querySelector("[data-admin-sealed-mark]"); return [${row}.querySelector("[data-admin-thing]").textContent, mark.textContent, mark.getAttribute("aria-description"), ${row}.querySelector("[data-admin-bare]")]; })()`,
				),
				["Local key vault", "held by Pi", "Held by Pi itself; nobody opens it", null],
			);
			assert.ok(
				await page.browser.evaluate(`${row}.querySelector("[data-admin-more], button") === null`),
				"the vault's row offers nothing to open",
			);
		});
	});

	it("never offers Open on a row while its kind isn't known yet (desktop)", async () => {
		// Astra, ERNDL-1274 after-landing review, finding 4: the things answer arriving before the kinds' answer.
		await adminPage("anna", { viewport: DESKTOP }, async (page) => {
			// Holds back only the kinds' request, letting the things list arrive first; released once the rows show.
			await page.browser.call("Page.addScriptToEvaluateOnNewDocument", {
				source: `const send = WebSocket.prototype.send;
					WebSocket.prototype.send = function (data) {
						if (typeof data !== "string" && new TextDecoder().decode(data).includes("@earendil-works/p4-things.kinds"))
							window.releaseKinds = () => send.call(this, data);
						else send.call(this, data);
					};`,
			});
			await page.open("/?app=@earendil-works/p4-admin.app");
			await page.browser.wait(
				`window.releaseKinds && [...document.querySelectorAll("[data-admin-thing]")].some((n) => n.textContent === "Local key vault")`,
			);
			const clickable = await page.browser.evaluate(
				`[...document.querySelectorAll("button[data-admin-thing]")].some((n) => n.textContent === "Local key vault")`,
			);
			const marked = await page.browser.evaluate(`document.querySelector("[data-admin-sealed-mark]") !== null`);
			await page.browser.evaluate("window.releaseKinds()");
			await shows(page, "[data-admin-sealed]");
			assert.deepEqual(
				[clickable, marked],
				[false, false],
				"Local key vault opens or explains before its kind is known",
			);
		});
	});
});
