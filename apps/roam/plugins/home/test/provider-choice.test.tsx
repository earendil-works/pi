// Home's provider choice (`provider-choice.tsx`), the first run's "Pi needs a model to work", in a page: a common
// provider's row pressed starts its browser sign-in, and while it waits on the provider's page the row says so with
// Cancel until the attempt has the provider's address; then Auth's steps under the row show it as a link with
// "Waiting for you to sign in…" under it, the row keeping Cancel: the way there where the host or the browser refused
// the tab the press opened (the Mac app's web view gives none). OpenAI's sign-in is a scripted one
// (`test/plugins/late-address-flow`): the provider's own needs a fixed
// port, and its address comes at once.
// roam-test: plugins test/plugins/late-address-flow
// roam-test: server plugins/home/test/provider-choice.server.ts

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { ADDRESS, LateAddress } from "../../../test/plugins/late-address-flow/contract.ts";
import { ProviderChoice } from "../provider-choice.tsx";

describe("Home's provider choice", () => {
	it("shows the provider's address as a link under a row waiting on it, the tab refused", async (t) => {
		const page = await componentPage({ builtIns: ["things", "auth"], as: "owner" });
		// The Mac app's web view (or a popup blocker) refuses the tab the press opens.
		const opens: string[] = [];
		t.mock.method(window, "open", (url: string) => {
			opens.push(String(url));
			return null;
		});
		page.render(<ProviderChoice models={undefined} onSignedIn={() => {}} pi={page.pi} radius={undefined} />);
		await page.user.click(await page.screen.findByRole("button", { name: /OpenAI/ }));
		const row = await page.screen.findByRole("listitem", { name: "OpenAI" });
		assert.equal(row.dataset.state, "waiting");
		assert.equal(row.querySelector("output")?.textContent, "Waiting for you to sign in…");
		assert.deepEqual(opens, ["about:blank"], "the tab asked for in the press");
		assert.ok(document.querySelector("[data-providers-open]") === null, "no address before the attempt has one");
		await (await page.host.get(LateAddress, {}, context)).tell(context);
		const link = await page.screen.findByRole("link", { name: /Open OpenAI to sign in/ });
		assert.deepEqual([link.getAttribute("href"), link.getAttribute("target")], [ADDRESS, "_blank"]);
		// The status moves under the link, said once; the row keeps its Cancel.
		assert.equal(
			document.querySelector("[data-providers-attempt='working']")?.textContent,
			"1Open OpenAI to sign in↗Waiting for you to sign in…",
		);
		const waitingRow = page.screen.getByRole("listitem", { name: "OpenAI" });
		assert.ok(waitingRow.querySelector("output") === null, "the row says it no more");
		assert.equal(page.screen.getAllByText("Waiting for you to sign in…").length, 1);
		// Cancel ends the wait, and the address goes with it.
		await page.user.click(page.screen.getByRole("button", { name: "Cancel" }));
		await page.screen.findByRole("button", { name: /OpenAI/ });
		assert.ok(document.querySelector("[data-providers-open]") === null, "the address gone with the wait");
		const calls = page.calls.log.filter(({ method }) => method === "start" || method === "cancel");
		assert.deepEqual(
			calls.map(({ method }) => method),
			["start", "cancel"],
		);
	});
});
