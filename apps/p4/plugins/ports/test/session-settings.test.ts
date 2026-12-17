// The session pane's forwarded ports keep their session filter at both the list and the detail address.

import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { ForwardCarriers } from "@earendil-works/p4/v1/server/ports";
import { BROWSER_SKIP, DESKTOP, ids } from "@earendil-works/p4/v1/testing";
import { codingWorld } from "../../../test/coding-world.ts";
import { pathTo } from "../../../test/page-tools.ts";
import { Box, type TestCarrier } from "../../../test/plugins/ports-carrier/contract.ts";
import { BY } from "../../../test/things/kind-server.ts";

it("keeps the session filter when opening a port forward inside Settings", { skip: BROWSER_SKIP }, async () => {
	const w = await codingWorld(DESKTOP, "light", "owner", ["test/plugins/ports-carrier"]);
	try {
		const { as, browser, server } = w.page;
		assert.ok(as.kind === "person");
		const box = (await w.store((store, ctx) =>
			store.make({ kind: Box.name, workspace: w.pi, name: "Build box", input: {}, by: BY }, ctx),
		)) as MachineId;
		const carrier = (await server.host.registry(ForwardCarriers, context)).value.get(Box.name)!.value as TestCarrier;
		await carrier.open(
			box,
			{ port: 3000, opened: { kind: "agent", session: w.deployFix, conversation: ids.conversation("1") } },
			context,
		);
		await carrier.open(box, { port: 4000, opened: { kind: "person", person: as.person } }, context);

		const openPane = (piece = "") =>
			w.page.open(pathTo([w.pi, w.p3, w.deployFix], `/-/~side/pi.coding.loadout${piece}?app=pi.coding.app`));
		await openPane();
		await browser.wait(
			`/Port forwards\\s*1$/.test(document.querySelector('[data-loadout-port-forwards]')?.innerText)`,
		);
		await browser.click("[data-loadout-port-forwards]");
		await browser.click('[data-ports-settings="session"] [data-ports-forward="f1"]');
		await browser.wait("document.querySelector('[data-ports-open=\"owner\"]') !== null");
		assert.equal(await browser.text("[data-loadout-back]"), "Port forwards");
		assert.equal(
			await browser.evaluate(
				'document.querySelector(\'[data-ports-close="f1"], [data-ports-sheet="f1"]\') === null',
			),
			true,
		);
		await browser.click("[data-loadout-back]");
		await browser.wait("document.querySelector('[data-ports-forward=\"f1\"]') !== null");
		await openPane(`/port-forwards/${box}/f2`);
		await browser.wait("document.querySelector('[data-coding-loadout]').textContent.includes('No ports forwarded.')");
		assert.equal(await browser.evaluate("document.querySelector('[data-ports-open=\"owner\"]') === null"), true);
		assert.deepEqual(browser.errors, []);
		assert.deepEqual(server.errors, []);
	} finally {
		await w.close();
	}
});
