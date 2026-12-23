// `/v1/web`'s components as tokens (`src/api/v1/web.ts`), in a browser on the base probe (`test/plugins/base-probe/`):
// a token renders as written, `<Placed label="placed" />`, the implementation a plugin contributed for it; a token no
// plugin implements renders nothing; an implementation declared with `replaces` (`test/plugins/component-override`,
// after the probe in plugin order) is the one rendered, with nothing reported (the rule itself: `components.test.ts`),
// and live, as the owner's overrides are applied and removed: a second reported, the first kept, then the remaining
// one, then the probe's own, the page mounted anew at each apply's end (`RemountAtApplies`). `useEvents` (Chord's, through `/v1/web`) on a thing's
// reference, on the hooks probe (`test/hooks-world.ts`): the latest listener is called for each event
// while mounted, a new listener per render subscribes nothing again, an event re-renders nothing, unmounting stops it;
// an `undefined` member (Hear not given) does nothing, and the events come once the tick is given, live. Skipped
// without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.
// roam-test: service worker (applying and removing component overrides)

import assert from "node:assert/strict";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP, ids, openPage } from "@earendil-works/pi-roam/v1/testing";
import { closeChecked, type HooksWorld, hooksWorld } from "./hooks-world.ts";
import { pluginFile } from "./support.ts";

describe("component tokens", { skip: BROWSER_SKIP }, () => {
	it("render the implementation `Components` has, and nothing while none does", async () => {
		const page = await openPage(
			{
				plugins: ["test/plugins/base-probe"],
				leaveOut: ["chrome"],
				as: { kind: "person", person: ids.person("anna"), name: "Anna" },
				viewport: DESKTOP,
			},
			context,
		);
		try {
			await page.open("/w/pi?probe=component");
			await page.browser.wait(`document.querySelector("[data-placed]")?.textContent === "placed"`);
			assert.equal(
				await page.browser.evaluate(`document.querySelector("[data-component-probe]").children.length`),
				1,
			);
			assert.deepEqual(page.browser.errors, []);
		} finally {
			await page.close(context);
		}
	});
});

describe("a component replaced", { skip: BROWSER_SKIP }, () => {
	it("renders the declared override after its owner in plugin order, with nothing reported", async () => {
		const page = await openPage(
			{
				plugins: ["test/plugins/base-probe", "test/plugins/component-override"],
				leaveOut: ["chrome"],
				as: { kind: "person", person: ids.person("anna"), name: "Anna" },
				viewport: DESKTOP,
			},
			context,
		);
		try {
			await page.open("/w/pi?probe=component");
			await page.browser.wait(`document.querySelector("[data-placed]")?.textContent === "placed replaced"`);
			assert.equal(
				await page.browser.evaluate(`document.querySelector("[data-placed]").dataset.placed`),
				"replaced",
			);
			assert.deepEqual(page.browser.errors, []);
			assert.deepEqual(page.server.errors, []);
		} finally {
			await page.close(context);
		}
	});

	it("follows overrides applied and removed live, the page mounted anew at each apply, a second override reported", async () => {
		const page = await openPage(
			{
				plugins: ["test/plugins/base-probe"],
				leaveOut: ["chrome"],
				as: { kind: "person", person: ids.person("anna"), name: "Anna" },
				viewport: DESKTOP,
			},
			context,
		);
		try {
			const { browser, server } = page;
			await mkdir(server.userRoot, { recursive: true });
			const first = await pluginFile(server.userRoot, "z-override", "web.tsx");
			const second = await pluginFile(server.userRoot, "zz-override", "web.tsx");
			const placed = (text: string) =>
				browser.wait(`document.querySelector("[data-placed]")?.textContent === ${JSON.stringify(text)}`);
			await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: KEEP_REPORTS });
			await page.open("/w/pi?probe=component");
			await placed("placed");
			// Each apply's end mounts the page anew: the probe's element is another one after it.
			const mark = `void (document.querySelector("[data-component-probe]").dataset.before = "yes")`;
			const anew = () =>
				browser.wait(`document.querySelector("[data-component-probe]")?.dataset.before === undefined`);
			await browser.evaluate(mark);
			await writeFile(first, override("z"));
			await server.apply(context);
			await placed("placed z");
			await anew();
			assert.equal(browser.errors.length, 0, "one override reports nothing");
			await writeFile(second, override("zz"));
			await server.apply(context);
			await until(() => browser.errors.length > 0);
			await placed("placed z");
			assert.deepEqual(await browser.evaluate("window.reports"), [
				{
					kind: "registry_conflict",
					registry: "pi.components",
					message: `"roam-test-base-probe.placed" is contributed twice`,
					plugins: ["z-override", "zz-override"],
				},
			]);
			await rm(dirname(first), { recursive: true });
			await server.apply(context);
			await placed("placed zz");
			await rm(dirname(second), { recursive: true });
			await browser.evaluate(mark);
			await server.apply(context);
			await placed("placed");
			await anew();
			assert.equal(browser.errors.length, 1, "nothing reported but the second override");
			assert.equal(await browser.evaluate("window.reports.length"), 1);
			assert.deepEqual(server.errors, []);
		} finally {
			await page.close(context);
		}
	});
});

/** A script for before the page loads: what the page reports (\`console.error\`'s \`chord page:\` errors) as data. */
const KEEP_REPORTS = `window.reports = []; (() => {
	const real = console.error;
	console.error = (...args) => {
		if (args[0] === "chord page:") window.reports.push(args[1].error);
		real(...args);
	};
})();`;

/** The owner's single-file plugin overriding the probe's `placed` token, its text suffixed by `name`. */
function override(name: string): string {
	return `import { defineFacet } from "@earendil-works/pi-roam/v1";
import { Components, componentOf, plugin } from "@earendil-works/pi-roam/v1/web";
const Placed = plugin("roam-test-base-probe").component<{ readonly label: string }>("placed");
export default defineFacet((_host, self) => {
	self.contribute(Components, [componentOf(Placed, ({ label }) => <p data-placed="${name}">{label} ${name}</p>, { replaces: true })]);
});
`;
}

/** Waits until `check` holds (what the page logs reaches the test as it comes), for at most five seconds. */
async function until(check: () => boolean): Promise<void> {
	for (let tries = 0; tries < 200 && !check(); tries += 1) await new Promise((done) => setTimeout(done, 25));
	assert.ok(check(), "the condition held in time");
}

describe("useEvents on a thing's reference", { skip: BROWSER_SKIP }, () => {
	let w: HooksWorld;
	beforeEach(async () => {
		w = await hooksWorld();
	});
	afterEach(() => closeChecked(w));

	/** The events heard, as `who:render:n`. */
	const heard = () => w.value<string[]>(`hooksProbe.heard.map((e) => e.who + ":" + e.render + ":" + e.n)`);

	it("calls the latest listener per event while mounted, subscribes once, re-renders nothing, and stops at unmount", async () => {
		const bell = await w.bell({ role: "editor" });
		await w.probe("events", { w: w.team, t: bell });
		await w.shows(`[data-listener="a"][data-member="true"]`);
		await w.shows(`[data-listener="control"][data-member="true"]`);
		const before = await w.value<{ a: number; control: number }>("({ ...hooksProbe.renders })");
		await w.page.browser.click("[data-ring]");
		await w.page.browser.wait("hooksProbe.heard.length === 2");
		assert.deepEqual((await heard()).sort(), [`a:${before.a}:1`, `control:${before.control}:1`]);
		// One render more, its own: the event rendered nothing; the new listener subscribed nothing again.
		await w.page.browser.click(`[data-rerender="a"]`);
		await w.shows(`[data-listener="a"][data-renders="1"]`);
		assert.equal(await w.value("hooksProbe.renders.a"), before.a + 1, "the event rendered nothing");
		assert.deepEqual(await w.value("hooksProbe.ons"), { a: 1, control: 1 }, "one subscription each, across renders");
		await w.page.browser.click("[data-ring]");
		await w.page.browser.wait("hooksProbe.heard.length === 4");
		assert.ok((await heard()).includes(`a:${before.a + 1}:2`), "the latest listener heard it");
		await w.page.browser.click("[data-unmount-a]");
		await w.page.browser.wait(`document.querySelector('[data-listener="a"]') === null`);
		await w.page.browser.click("[data-ring]");
		// The control heard the third ring; the unmounted listener did not.
		await w.page.browser.wait(`hooksProbe.heard.some((e) => e.who === "control" && e.n === 3)`);
		assert.deepEqual(
			(await heard()).filter((e) => e.endsWith(":3")).map((e) => e.split(":")[0]),
			["control"],
			"the unmounted listener heard nothing",
		);
	});

	it("does nothing for an undefined member (Hear not given), and hears once the tick is given, live", async () => {
		const bell = await w.bell({ role: "participant" });
		await w.probe("events", { w: w.team, t: bell });
		await w.shows(`[data-listener="a"][data-member="false"]`);
		await w.page.browser.click("[data-ring]");
		await w.shows(`[data-ring][data-rung="1"]`);
		await w.role(ids.thing(bell), "editor");
		await w.shows(`[data-listener="a"][data-member="true"]`);
		await w.shows(`[data-listener="control"][data-member="true"]`);
		await w.page.browser.click("[data-ring]");
		await w.shows(`[data-ring][data-rung="2"]`);
		await w.page.browser.wait("hooksProbe.heard.length === 2");
		// The first ring was answered before the grant: only the second was heard, by both; nothing failed.
		assert.deepEqual((await heard()).map((e) => e.split(":")[0]).sort(), ["a", "control"]);
		assert.deepEqual(await w.value("hooksProbe.ons"), { a: 1, control: 1 });
	});
});
