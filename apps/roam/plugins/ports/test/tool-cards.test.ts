// The forward tools' cards (`tool-cards.tsx`) in a browser, in a session of the coding app (`test/coding-world.ts`)
// with the test carrier (`test/plugins/ports-carrier`) and a script written into Deploy fix's transcript as Durable
// writes a settled one (`test/plugins/transcript-answer`), at a phone's width: the script's open is a row of its own
// after the script, its forward looked up as the reader (the session's agents' forward of that port): its name, Open
// (its address), Copy link, and Copy public link while public; once the forward is closed the card shows it as closed,
// its name and port with no links. The desktop's run, as component tests: `tool-cards.component.test.tsx`. Skipped
// without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type ThingId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { ForwardCarriers } from "@earendil-works/pi-roam/v1/server/ports";
import { BROWSER_SKIP, ids, PHONE, SHOTS } from "@earendil-works/pi-roam/v1/testing";
import { codingWorld } from "../../../test/coding-world.ts";
import { Box, type TestCarrier } from "../../../test/plugins/ports-carrier/contract.ts";
import { TranscriptAnswer } from "../../../test/plugins/transcript-answer/contract.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { OPEN_TOOL } from "../tool-names.ts";

describe("the forward tools' cards", { skip: BROWSER_SKIP }, () => {
	it("a script's open shows the forward with Open and Copy link, then as closed (phone)", async () => {
		const look = "phone";
		const w = await codingWorld(PHONE, "light", "owner", [
			"test/plugins/transcript-answer",
			"test/plugins/ports-carrier",
		]);
		try {
			const host = w.page.server.host;
			// The make made a box.
			const machine = (await w.store((store, ctx) =>
				store.make({ kind: Box.name, workspace: w.pi, name: "Build box", input: {}, by: BY }, ctx),
			)) as ThingId as MachineId;
			// The test carrier plugin contributes its own type.
			const carrier = (await host.registry(ForwardCarriers, context)).value.get(Box.name)!.value as TestCarrier;
			const opened = { kind: "agent", session: w.deployFix, conversation: ids.conversation("1") } as const;
			const args = { port: 5173, name: "Development server", public: true };
			const forward = await carrier.open(machine, { ...args, opened }, context);
			const calls = [{ id: 1, name: OPEN_TOOL, args: JSON.stringify(args), status: "ok" }];
			await host.root(async (ctx) => {
				const writer = await ctx.get(TranscriptAnswer, { session: w.deployFix });
				await writer.call(
					{
						tool: "codemode",
						what: "",
						args: JSON.stringify({ code: "await tools.pi__ports__forwards__open({ port: 5173 })" }),
						result: "ok",
						details: JSON.stringify({ calls }),
					},
					ctx,
				);
			}, context);
			await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
			const { browser } = w.page;
			const line = `[data-ports-card-forward="${forward.forward}"]`;
			await browser.wait(`document.querySelector('${line}')?.checkVisibility() === true`);
			assert.match(
				await browser.evaluate<string>(`document.querySelector('${line}').textContent`),
				/^Development server/,
			);
			assert.equal(
				await browser.evaluate(
					`document.querySelector('${line} [data-ports-card-open]').getAttribute("data-ports-card-open")`,
				),
				forward.url,
			);
			for (const width of [320, 700]) {
				await browser.size({ ...PHONE, width });
				const card = await browser.box(line);
				assert.ok(width === 320 ? card.width < 300 : card.width >= 576, `card width: ${card.width}`);
				const address = await browser.box(`${line} [data-ports-card-address]`);
				assert.ok(address.width >= 120, `address width at ${width}: ${address.width}`);
				// The title is a press target over the whole card. The three actions must stay on top and in bounds.
				assert.deepEqual(
					await browser.evaluate(`
						[...document.querySelectorAll('${line} :is([data-ports-card-open], [data-copy-state])')].map(button => {
							const r = button.getBoundingClientRect();
							const hit = (x, y) => document.elementFromPoint(x, r.y + r.height / 2 + y)?.closest('button') === button;
							return hit(r.left + 2, -22) && hit(r.right - 2, 22) ? button.textContent : null;
						})`),
					["", "", "Copy public link"],
				);
				await browser.screenshot(join(SHOTS, `ports-card-${width}.png`));
			}
			await browser.size(PHONE);
			await browser.screenshot(join(SHOTS, `ports-card-${look}.png`));
			await carrier.close(machine, forward.forward, context);
			await browser.wait(`document.querySelector('${line}') === null`);
			const closed = `document.querySelector('[data-ports-card="5173"] [data-ports-card-closed]')`;
			await browser.wait(`${closed}?.checkVisibility() === true`);
			assert.equal(await browser.evaluate<string>(`${closed}.textContent`), "Development server · Port 5173Closed");
			assert.equal(await browser.evaluate(`${closed}.querySelector("a, button")`), null, "no links once closed");
			await browser.screenshot(join(SHOTS, `ports-card-closed-${look}.png`));
			assert.deepEqual(w.page.browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});
});
