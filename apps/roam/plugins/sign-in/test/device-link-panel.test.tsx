// "Sign in another device" (`device-link-panel.tsx`) in a page of its own on the real server, the Pi's host name (the
// public address's) the case's:
// what a link does and the button, or, opened to show one, a link made at once, one call; a press asks for a link at
// the page's origin and shows it in a field with Copy, until when it works and its QR code, then offers a new one,
// which replaces it (one call each); a link on a loopback address says to open it in another browser on this device and
// has no QR code, one at a host name doesn't; an expired link goes, a line saying so; a refusal shows its words under the button. Without a host name
// (`PublicBase`'s `host`) the plugins' parts at `device` (`PublicAddressParts`) come first, in their order, then the
// button making a link for another browser on this device, made only on a press also when opened to show one; with a
// host name, no part.
// roam-test: server test/own-server.ts

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { defineFacet, invalid } from "@earendil-works/pi-roam/v1";
import { PublicAddressKind } from "@earendil-works/pi-roam/v1/public-address";
import {
	type ComponentPage,
	type ComponentPageOptions,
	componentPage,
} from "@earendil-works/pi-roam/v1/testing/component";
import { PublicAddressParts } from "@earendil-works/pi-roam/v1/web/things";
import { waitFor } from "@testing-library/dom";
import { ownerCalls } from "../../../test/owner-calls.node.ts";
import { present } from "../../../test/world-page.tsx";
import { MySignIns } from "../contract.ts";
import type { DeviceLinkStart } from "../contract.web.ts";
import { DeviceLinkPanel } from "../device-link-panel.tsx";
import { messages } from "../messages.ts";

/** The Pi's host name where it has one: links open from anywhere. */
const HOST = "pi.example.com";

/** A one-time link at `origin`. */
const linkAt = (origin: string) => new RegExp(`^${origin.replaceAll(".", "\\.")}/_pi-roam/sign-in/link/?#.+`);

/** The panel, opening as `start` says, on a Pi with a host name unless `hosted` is false. */
async function opened({
	start,
	hosted = true,
	facets = [],
}: {
	readonly start?: DeviceLinkStart;
	readonly hosted?: boolean;
	readonly facets?: NonNullable<ComponentPageOptions["facets"]>;
} = {}): Promise<ComponentPage> {
	const page = await componentPage({ builtIns: ["things", "sign-in"], facets });
	if (hosted) {
		const row = (await page.things.placesIn(page.pi)).find(({ kind }) => kind === PublicAddressKind.name);
		const at = { workspace: page.pi, thing: row!.thing };
		await ownerCalls(PublicAddressKind.name, at, "change", { add: [HOST] });
	}
	page.render(<DeviceLinkPanel {...(start === undefined ? {} : { start })} />);
	if (start === undefined && hosted)
		await page.screen.findByText(/A one-time link signs one more browser or device in as you/);
	return page;
}

/** The origins the panel asked links at, in order. */
const asked = (page: ComponentPage) =>
	page.calls.log.flatMap(({ method, args }) =>
		method === "linkDevice" ? [(args[0] as { readonly origin: string }).origin] : [],
	);

/** The link shown, once there. */
const shown = async () => ((await present("[data-device-link-url]")) as HTMLInputElement).value;

/** Other plugins' parts: two at `device` (their order not the contribution's), one at `invite`. */
const PARTS = [
	{
		name: "test-parts",
		facet: defineFacet((_host, self) =>
			self.contribute(PublicAddressParts, [
				{ slot: "device", part: "test-parts.second", order: 20, component: () => <p data-test-part="">Second</p> },
				{ slot: "invite", part: "test-parts.invite", order: 0, component: () => <p data-test-part="">Invite</p> },
				{ slot: "device", part: "test-parts.first", order: 10, component: () => <p data-test-part="">First</p> },
			]),
		),
	},
];

describe("Sign in another device", () => {
	it("asks for a link at the page's origin and shows it to copy and scan; a new one replaces it", async () => {
		const page = await opened();
		await page.user.click(page.screen.getByRole("button", { name: "Sign in another device" }));
		const first = await shown();
		assert.match(first, linkAt(`https://${HOST}`));
		assert.deepEqual(asked(page), [location.origin]);
		await page.screen.findByText(
			/^Open this link on the other device before .+\. It works once; a new link replaces it\.$/,
		);
		assert.ok(document.querySelector("[data-device-link-copy]") !== null, "Copy");
		await present('[data-things-qr][aria-label="The sign-in link as a QR code"]');
		assert.ok(document.querySelector("[data-device-link-local]") === null, "reachable elsewhere: no note");
		await page.user.click(page.screen.getByRole("button", { name: "Make a new link" }));
		await waitFor(async () => assert.notEqual(await shown(), first));
		assert.match(await shown(), linkAt(`https://${HOST}`));
		assert.equal(asked(page).length, 2, "one call a press");
	});

	it("opened to show a link, makes one at once, once (StrictMode's replayed mount makes none more)", async () => {
		const page = await opened({ start: "link" });
		assert.match(await shown(), linkAt(`https://${HOST}`));
		await page.screen.findByRole("button", { name: "Make a new link" });
		await page.loaded();
		assert.deepEqual(asked(page), [location.origin]);
	});

	it("says to open a link on a loopback address in another browser on this device, with no QR code", async () => {
		const page = await opened({ hosted: false });
		await page.user.click(await page.screen.findByRole("button", { name: "Sign in another browser on this device" }));
		assert.match(await shown(), linkAt(location.origin));
		await page.screen.findByText(/^Open this link in another browser on this device before .+\. It works once;/);
		await present("[data-device-link-local]");
		await page.loaded();
		assert.ok(document.querySelector("[data-things-qr]") === null, "no QR code");
	});

	it("takes an expired link away, saying so", async (t) => {
		const page = await opened();
		// This device's clock is a quarter of an hour ahead of the Pi's: past the ten minutes a link works.
		const now = Date.now.bind(Date);
		t.mock.method(Date, "now", () => now() + 15 * 60_000);
		await page.user.click(page.screen.getByRole("button", { name: "Sign in another device" }));
		await page.screen.findByText("The link expired. Make a new one.");
		assert.ok(document.querySelector("[data-device-link-url]") === null, "no link");
		await page.screen.findByRole("button", { name: "Make a new link" });
	});

	it("shows a refusal's words under the button", async () => {
		const page = await opened();
		// What the server says to a page a relay serves on a Pi with no host name (`device-link.test.ts`).
		const refusal = invalid("args", "sign-in: no address", { message: messages.message("linkNoAddress") });
		page.calls.refuse(MySignIns, "linkDevice", refusal);
		await page.user.click(page.screen.getByRole("button", { name: "Sign in another device" }));
		await page.screen.findByText(messages("linkNoAddress"));
		assert.ok(document.querySelector("[data-device-link-url]") === null, "no link");
	});

	it("puts the plugins' parts at `device` first, in their order, without a host name", async () => {
		await opened({ hosted: false, facets: PARTS });
		await waitFor(() =>
			assert.deepEqual(
				[...document.querySelectorAll("[data-device-link] [data-test-part], [data-device-link-make]")].map(
					(part) => part.textContent,
				),
				["First", "Second", "Sign in another browser on this device"],
			),
		);
	});

	it("shows no plugin's part at `device` with a host name", async () => {
		const page = await opened({ facets: PARTS });
		await present("[data-device-link-make]");
		await page.loaded();
		assert.ok(document.querySelector("[data-test-part]") === null, "none with a host name");
	});

	it("without a host name, opened to show a link, makes none until pressed", async () => {
		const page = await opened({ start: "link", hosted: false, facets: PARTS });
		await page.screen.findByText("Second");
		const make = await page.screen.findByRole("button", { name: "Sign in another browser on this device" });
		await page.loaded();
		assert.deepEqual(asked(page), [], "no link made at once");
		await page.user.click(make);
		assert.match(await shown(), linkAt(location.origin));
		assert.deepEqual(asked(page), [location.origin]);
	});
});
