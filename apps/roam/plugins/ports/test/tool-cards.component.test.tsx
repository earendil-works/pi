// The forward tools' cards (`tool-cards.tsx`) in a page (`test/coding-page.tsx`, the ports plugin's real page facet) at a
// desktop's width, in Deploy fix's transcript with a script written into its conversation by its worker as Durable writes a
// settled one (`test/plugins/transcript-answer`), a build box in Pi whose forwards the test carrier keeps
// (`test/plugins/ports-carrier`): the script's open is a row of its own after the script, its forward looked up as the
// reader (the session's agents' forward of that port): its name and Open (its address); once the forward is closed the card
// shows it as closed, its name and port with no links. In the whole page (`tool-cards.test.ts`): the phone's run
// (ERNDL-1768).
// roam-test: plugins test/plugins/transcript-answer test/plugins/ports-carrier

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { waitFor, within } from "@testing-library/dom";
import { at, codingPage, written } from "../../../test/coding-page.tsx";
import { Box } from "../../../test/plugins/ports-carrier/contract.ts";
import { present } from "../../../test/world-page.tsx";
import { OPEN_TOOL } from "../tool-names.ts";
import { close, forward, setPublic, withoutAddress } from "./boxes.node.ts";

describe("the forward tools' cards (desktop)", () => {
	it("a script's open shows the forward with Open, then as closed", async () => {
		const { page, deployFix, box, web } = await codingPage(
			{ conversations: true, builtIns: ["environments", "ports"] },
			async ({ pi, p3, deployFix, thing }) => {
				const box = (await thing(Box, "Build box", pi)) as MachineId;
				// The session's agents opened port 5173 on the box, named Web, public.
				const opened = { kind: "agent", session: deployFix, conversation: ids.conversation("1") } as const;
				const web = await forward(box, { port: 5173, name: "Web", public: true, opened });
				return { box, web, address: at([pi, p3, deployFix]) };
			},
		);
		const writes = await written(page, deployFix);
		const calls = [{ id: 1, name: OPEN_TOOL, args: '{"port":5173,"name":"Web","public":true}', status: "ok" }];
		await writes.call(
			{
				tool: "codemode",
				what: "",
				args: JSON.stringify({ code: "await tools.pi__ports__forwards__open({ port: 5173 })" }),
				result: "ok",
				details: JSON.stringify({ calls }),
			},
			context,
		);
		await writes.answer({ text: "Forwarded." }, context);
		const line = await present(`[data-ports-card-forward="${web.forward}"]`);
		assert.match(line.textContent ?? "", /^Web/, "its name");
		assert.equal(
			line.querySelector("[data-ports-card-open]")?.getAttribute("data-ports-card-open"),
			web.url,
			"Open goes to its address",
		);
		const card = within(line);
		assert.ok(card.getByRole("button", { name: "Open in new tab" }).hasAttribute("data-ports-card-open"));
		const copy = card.getByRole("button", { name: "Copy link" });
		const copyPublic = card.getByRole("button", { name: "Copy public link" });
		assert.equal(copyPublic.textContent, "Copy public link", "visible without hover");
		await page.user.click(copy);
		await waitFor(async () => assert.equal(await navigator.clipboard.readText(), web.url));
		await page.user.click(copyPublic);
		await waitFor(async () => assert.equal(await navigator.clipboard.readText(), web.publicUrl));
		await setPublic(box, web.forward, false);
		// A copied link's button says so for a moment before it goes.
		await waitFor(() => assert.ok(!line.textContent!.includes("public link")));
		await waitFor(() => assert.ok(card.getByRole("button", { name: "Copy link" }) === copy), {});
		await withoutAddress(box, web.forward);
		await waitFor(() => assert.equal(card.queryAllByRole("button").length, 0, "nothing to open or copy yet"));
		await close(box, web.forward);
		const closed = await present('[data-ports-card="5173"] [data-ports-card-closed]');
		assert.ok(document.querySelector(`[data-ports-card-forward="${web.forward}"]`) === null, "the forward gone");
		assert.equal(closed.textContent, "Web · Port 5173Closed", "closed, by its name and port");
		assert.ok(closed.querySelector("a, button") === null, "no links once closed");
	});
});
