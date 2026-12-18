// The Radius row of the person's own profile (`profile-row.tsx`) on page stand-ins, drawn with the chrome's
// `ProfileValueRow`, the person's link to Radius (`MyRadiusLink`) a stand-in the case sets live: no row while they are
// not linked; linked, "Radius" and a link to their account's settings at Radius, opened outside the page and sending no
// referrer; "Linked" without a link where the Pi knows no Radius shell; the row coming as the link does.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { Grid } from "@earendil-works/elanor-react";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, standInValue } from "@earendil-works/p4/v1/testing/page";
import { useHeld } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { MyRadiusLink, type RadiusLink } from "../own.ts";
import { RadiusProfileRow } from "../profile-row.tsx";
import radiusWeb from "../web.tsx";

/** The person's link to Radius, as a case sets it. */
const link = standInValue<RadiusLink>({ kind: "none" });

/** The settings of the person's account at Radius. */
const ACCOUNT = "https://radius.earendil.com/account";

/** The page with the row drawn, the link `first`. */
async function rowPage(first: RadiusLink): Promise<PageStandIns> {
	link.set(first);
	const page = await pageStandIns(
		{
			builtIns: ["chrome", "things", "preferences", "environments"],
			as: { person: ids.person("anna"), name: "Anna" },
			facets: [{ name: "radius", facet: radiusWeb }],
			serve: [
				{ serve: (host) => host.serve(MyRadiusLink, (_params, _principal, self) => ({ link: link.watch(self) })) },
			],
		},
		context,
	);
	page.render(
		<>
			{/* The profile's rows are one grid of four columns (the chrome's `SettingRows`). */}
			<Grid.Root columns={4} data-rows="">
				<RadiusProfileRow />
			</Grid.Root>
			<LinkRead />
		</>,
	);
	return page;
}

/** The link's hold beside the row's (one reference): marked once it is ready, so a case knows the row read it too. */
function LinkRead() {
	const hold = useHeld(MyRadiusLink, {}, LINK);
	return hold.kind === "ready" ? <output data-link-read={hold.held.data.link.kind} /> : null;
}

/** What `LinkRead` reads. */
const LINK = ["link"] as const;

/** Whether the link read is of `kind`. */
const read = (kind: RadiusLink["kind"]) =>
	document.querySelector<HTMLElement>("[data-link-read]")?.dataset.linkRead === kind;

/** The row, once drawn. */
const row = () => document.querySelector<HTMLElement>("[data-radius-profile]");

describe("the Radius row of the person's own profile", () => {
	let page: PageStandIns | undefined;
	afterEach(async () => {
		const opened = page;
		page = undefined;
		if (opened === undefined) return;
		assert.deepEqual(opened.errors, []);
		await opened.close(context);
	});

	it("draws no row while the person is not linked to Radius", async () => {
		page = await rowPage({ kind: "none" });
		await waitFor(() => assert.ok(read("none")));
		assert.ok(row() === null, "no row");
		assert.equal(document.querySelector("[data-rows]")?.textContent, "");
	});

	it("links a linked person to their account's settings at Radius, outside the page, sending no referrer", async () => {
		page = await rowPage({ kind: "linked", account: ACCOUNT });
		await waitFor(() => assert.ok(row() !== null));
		assert.equal(row()?.textContent, "RadiusAccount settings");
		const account = row()?.querySelector<HTMLAnchorElement>("[data-radius-profile-account]");
		assert.equal(account?.getAttribute("href"), ACCOUNT);
		assert.equal(account?.getAttribute("target"), "_blank");
		assert.equal(account?.getAttribute("rel"), "noopener noreferrer");
	});

	it("says Linked without a link where the Pi knows no Radius shell", async () => {
		page = await rowPage({ kind: "linked", account: null });
		await waitFor(() => assert.equal(row()?.textContent, "RadiusLinked"));
		assert.ok(row()?.querySelector("a") === null, "no link");
	});

	it("draws the row once the person is linked", async () => {
		page = await rowPage({ kind: "none" });
		await waitFor(() => assert.ok(read("none")));
		assert.ok(row() === null, "no row");
		link.set({ kind: "linked", account: ACCOUNT });
		await waitFor(() => assert.ok(row()?.querySelector("[data-radius-profile-account]") !== null));
	});
});
