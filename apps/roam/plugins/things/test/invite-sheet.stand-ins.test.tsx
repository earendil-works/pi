// The invite sheet (`invite-dialog.tsx`, target §10, §18) on page stand-ins, for the one thing a component test's page
// can't be yet: on no loopback address. A relative link is completed with the page's origin, with no note that it works
// only on this device, nor a plugin's part at `invite` (`PublicAddressParts`). The rest:
// `invite-sheet.component.test.tsx`; the note on a loopback address: `invite-sheet.test.ts`.

import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet } from "@earendil-works/pi-roam/v1";
import { DESKTOP, ids } from "@earendil-works/pi-roam/v1/testing";
import { PublicAddressParts } from "@earendil-works/pi-roam/v1/web/things";
import { waitFor } from "@testing-library/dom";
import { inviteAgents, shareRow } from "./share-stand-ins.ts";
import { ANNA, PI, PLACE, TEAM, thingsProbe } from "./things-stand-ins.tsx";

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

/** A plugin's part at `invite` (`PublicAddressParts`), as the Radius plugin contributes one. */
const offer = defineFacet((_host, self) => {
	self.contribute(PublicAddressParts, [
		{ slot: "invite", part: "test-offer.offer", order: 10, component: () => <p data-test-offer="">Offer</p> },
	]);
});

it("completes a relative link with the page's origin, with no note on a page that is no loopback address", async () => {
	const page = await thingsProbe(
		"share",
		{},
		{
			tree: {
				workspace: PI,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				children: [
					{
						workspace: TEAM,
						kind: PLACE,
						name: "Team",
						ticks: ["move", "rename", "hide", "share"],
						people: [shareRow({ kind: "person", person: ANNA }, "Anna", "admin", null)],
					},
				],
			},
			serve: [inviteAgents([])],
			facets: [{ name: "test-offer", facet: offer }],
			answers: ({ method }) =>
				method === "invite" ? { url: "/_pi-roam/invite/#i1.secret", invite: "i1" } : undefined,
			viewport: DESKTOP,
		},
	);
	try {
		await page.user.click(await present("[data-things-share-links] [data-things-invite-open]"));
		await page.user.click(await present("[data-things-invite-go]:not([disabled])"));
		const url = ((await present("[data-things-invite-url]")) as HTMLInputElement).value;
		assert.equal(url, new URL("/_pi-roam/invite/#i1.secret", location.origin).href);
		assert.ok(document.querySelector("[data-things-invite-local]") === null, "no note");
		assert.ok(document.querySelector("[data-test-offer]") === null, "no offer");
		assert.deepEqual(page.errors, []);
	} finally {
		await page.close(context);
	}
});
