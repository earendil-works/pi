// The Radius row of the person's own profile (`profile-row.tsx`) in a page of its own on the real server, drawn with the
// kit's `ValueRow`, the person linked to Radius by an identity there, as a sign-in through Radius leaves one: no row while they are not linked;
// linked, "Radius" and a link to their account's settings at Radius, opened outside the page and sending no referrer;
// "Linked" without a link where the Pi knows no Radius shell; the row coming as the link does.
// roam-test: server plugins/radius/test/radius-fixture.ts

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { RowList, useHeld } from "@earendil-works/pi-roam/v1/web";
import { present } from "../../../test/world-page.tsx";
import { MyRadiusLink, type RadiusLink } from "../own.ts";
import { RadiusProfileRow } from "../profile-row.tsx";
import { linked, noShell } from "./radius-case.node.ts";
import { SHELL } from "./relay-names.ts";

/** The page with the row drawn, its person linked to Radius or not. */
async function rowPage(first: RadiusLink["kind"]): Promise<ComponentPage> {
	const page = await componentPage({
		builtIns: ["chrome", "layout", "things", "preferences", "environments", "auth", "radius"],
	});
	if (first === "linked") await linked(page.person);
	page.render(
		<>
			{/* The profile's rows are a list of the kit's rows. */}
			<RowList data={{ "data-rows": "" }}>
				<RadiusProfileRow />
			</RowList>
			<LinkRead />
		</>,
	);
	await present(`[data-link-read="${first}"]`);
	await page.loaded();
	return page;
}

/** The link's hold beside the row's (one reference): marked once it is ready, so a case knows the row read it too. */
function LinkRead() {
	const hold = useHeld(MyRadiusLink, {}, LINK);
	return hold.kind === "ready" ? <output data-link-read={hold.held.data.link.kind} /> : null;
}

/** What `LinkRead` reads. */
const LINK = ["link"] as const;

/** The row, if drawn. */
const row = () => document.querySelector<HTMLElement>("[data-radius-profile]");

describe("the Radius row of the person's own profile", () => {
	it("draws no row while the person is not linked to Radius", async () => {
		await rowPage("none");
		assert.ok(row() === null, "no row");
		assert.equal(document.querySelector("[data-rows]")?.textContent, "");
	});

	it("links a linked person to their account's settings at Radius, outside the page, sending no referrer", async () => {
		await rowPage("linked");
		assert.equal(row()?.textContent, "RadiusAccount settings");
		const account = row()?.querySelector<HTMLAnchorElement>("[data-radius-profile-account]");
		assert.equal(account?.getAttribute("href"), `${SHELL}/account`);
		assert.equal(account?.getAttribute("target"), "_blank");
		assert.equal(account?.getAttribute("rel"), "noopener noreferrer");
	});

	it("says Linked without a link where the Pi knows no Radius shell", async () => {
		await noShell();
		await rowPage("linked");
		assert.equal(row()?.textContent, "RadiusLinked");
		assert.ok(row()?.querySelector("a") === null, "no link");
	});

	it("draws the row once the person is linked", async () => {
		const page = await rowPage("none");
		assert.ok(row() === null, "no row");
		await linked(page.person);
		await present("[data-radius-profile] [data-radius-profile-account]");
	});
});
