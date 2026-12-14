// The forward tools' cards (`tool-cards.tsx`) in a browser, in a session of the coding app (`test/coding-world.ts`)
// with the test carrier (`test/plugins/ports-carrier`) and a script written into Deploy fix's transcript as Durable
// writes a settled one (`test/plugins/transcript-answer`), at the phone's and the desktop's widths, light and dark: the
// script's open is a row of its own after the script, its forward looked up as the reader (the session's agents'
// forward of that port): its name, Open (its address), Copy link, and Copy public link while public; once the forward
// is closed the card shows it as closed, its name and port with no links. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type ThingId } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { ForwardCarriers } from "@earendil-works/p4/v1/server/ports";
import { BROWSER_SKIP, ids, SHOTS } from "@earendil-works/p4/v1/testing";
import { codingWorld } from "../../../test/coding-world.ts";
import { LOOKS } from "../../../test/page-tools.ts";
import { Box, type TestCarrier } from "../../../test/plugins/ports-carrier/contract.ts";
import { TranscriptAnswer } from "../../../test/plugins/transcript-answer/contract.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { OPEN_TOOL } from "../tool-names.ts";

describe("the forward tools' cards", { skip: BROWSER_SKIP }, () => {
	for (const { viewport, colorScheme } of LOOKS) {
		const look = `${viewport.phone ? "phone" : "desktop"}-${colorScheme}`;
		it(`a script's open shows the forward with Open and Copy link, then as closed (${look})`, async () => {
			const w = await codingWorld(viewport, colorScheme, "owner", [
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
				const forward = await carrier.open(machine, { port: 5173, name: "Web", public: true, opened }, context);
				const calls = [{ id: 1, name: OPEN_TOOL, args: '{"port":5173,"name":"Web","public":true}', status: "ok" }];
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
				assert.match(await browser.evaluate<string>(`document.querySelector('${line}').textContent`), /^Web/);
				assert.equal(
					await browser.evaluate(`document.querySelector('${line} [data-ports-card-open]').getAttribute("href")`),
					forward.url,
				);
				await browser.screenshot(join(SHOTS, `ports-card-${look}.png`));
				await carrier.close(machine, forward.forward, context);
				await browser.wait(`document.querySelector('${line}') === null`);
				const closed = `document.querySelector('[data-ports-card="5173"] [data-ports-card-closed]')`;
				await browser.wait(`${closed}?.checkVisibility() === true`);
				assert.equal(await browser.evaluate<string>(`${closed}.textContent`), "Web · Port 5173Closed");
				assert.equal(await browser.evaluate(`${closed}.querySelector("a, button")`), null, "no links once closed");
				await browser.screenshot(join(SHOTS, `ports-card-closed-${look}.png`));
				assert.deepEqual(w.page.browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});
