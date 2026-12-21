// "Sign in another device" (`device-link-panel.tsx`) on page stand-ins, the person's sign-ins (`MySignIns`) the case's:
// what a link does and the button, or, opened to show one, a link made at once, one call; a press asks for a link at
// the page's origin and shows it in a field with Copy, until when it works and its QR code, then offers a new one,
// which replaces it (one call each); a link on a loopback address says to open it in another browser on this device and
// has no QR code, one at a host name doesn't; an expired link goes, a line saying so; a refusal shows its words under the button. Without a host name
// (`PublicBase`'s `host`) the plugins' parts at `device` (`PublicAddressParts`) come first, in their order, then the
// button making a link for another browser on this device, made only on a press also when opened to show one; with a
// host name, no part.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet, type EpochMs, invalid, ordered } from "@earendil-works/pi-roam/v1";
import {
	type PageStandIns,
	type PageStandInsOptions,
	pageStandIns,
	type StandIn,
	type StandInCall,
	standInRows,
} from "@earendil-works/pi-roam/v1/testing/page";
import { PublicAddressParts } from "@earendil-works/pi-roam/v1/web/things";
import { waitFor } from "@testing-library/dom";
import { MySignIn, MySignIns } from "../contract.ts";
import type { DeviceLinkStart } from "../contract.web.ts";
import { DeviceLinkPanel } from "../device-link-panel.tsx";
import { messages } from "../messages.ts";

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

/** The person's sign-ins: none listed (the panel shows none), `linkDevice` recorded and answered by the case. */
const ROWS = standInRows("my-sign-ins", ordered(MySignIn, { key: ["signIn"] }), []);

/** The person's sign-ins, as `ROWS` and the case's answers say. */
const SIGN_INS: StandIn = {
	serve: (host, calls) => {
		ROWS.serve(host);
		host.serve(MySignIns, (_params, _principal, self) => ({
			list: ROWS.list(self, "list").value,
			more: async () => null,
			revoke: async () => false,
			linkDevice: (args, ctx) =>
				calls.answer({ contract: "pi.sign-in.mine", params: {}, method: "linkDevice", args }, ctx),
		}));
	},
};

/** A link at `origin`, numbered `n`, expiring `expiresAt`. */
const link = (origin: string, n: number, expiresAt = (Date.now() + 10 * 60_000) as EpochMs) => ({
	url: `${origin}/_pi-roam/sign-in/link/#p.secret${n}`,
	expiresAt,
});

/**
 * The panel, opening as `start` says, on a page whose `linkDevice` calls `answer` answers (a throw refuses), the Pi's
 * host name and other plugins' facets as `more` says (by default a host name: links open from anywhere).
 */
async function opened(
	answer: (call: StandInCall) => unknown,
	start?: DeviceLinkStart,
	more: Pick<PageStandInsOptions, "publicHost" | "facets"> = { publicHost: "https://pi.example.com" },
): Promise<PageStandIns> {
	page = await pageStandIns(
		{
			// The plugin's own page facet: its texts, which a refusal's message names.
			builtIns: ["things", "sign-in"],
			serve: [SIGN_INS],
			answers: (call) => (call.method === "linkDevice" ? answer(call) : undefined),
			...more,
		},
		context,
	);
	page.render(<DeviceLinkPanel {...(start === undefined ? {} : { start })} />);
	if (start === undefined) await page.screen.findByText(/A one-time link signs one more browser or device in as you/);
	return page;
}

/** The origins the panel asked links at, in order. */
const asked = () =>
	page!.log.calls.flatMap(({ method, args }) =>
		method === "linkDevice" ? [(args as { readonly origin: string }).origin] : [],
	);

/** The link shown, once there. */
const shown = () =>
	waitFor(() => {
		const value = document.querySelector<HTMLInputElement>("[data-device-link-url]")?.value;
		assert.ok(value !== undefined);
		return value;
	});

/** Other plugins' parts: two at `device` (their order not the contribution's), one at `invite`. */
const PARTS = defineFacet((_host, self) =>
	self.contribute(PublicAddressParts, [
		{ slot: "device", part: "test-parts.second", order: 20, component: () => <p data-test-part="">Second</p> },
		{ slot: "invite", part: "test-parts.invite", order: 0, component: () => <p data-test-part="">Invite</p> },
		{ slot: "device", part: "test-parts.first", order: 10, component: () => <p data-test-part="">First</p> },
	]),
);

describe("Sign in another device", () => {
	it("asks for a link at the page's origin and shows it to copy and scan; a new one replaces it", async () => {
		let n = 0;
		const on = await opened(() => link("https://pi.example.com", ++n));
		await on.user.click(on.screen.getByRole("button", { name: "Sign in another device" }));
		assert.equal(await shown(), "https://pi.example.com/_pi-roam/sign-in/link/#p.secret1");
		assert.deepEqual(asked(), [window.location.origin]);
		await on.screen.findByText(
			/^Open this link on the other device before .+\. It works once; a new link replaces it\.$/,
		);
		assert.ok(document.querySelector("[data-device-link-copy]") !== null, "Copy");
		assert.ok(document.querySelector('[data-things-qr][aria-label="The sign-in link as a QR code"]') !== null, "QR");
		assert.ok(document.querySelector("[data-device-link-local]") === null, "reachable elsewhere: no note");
		await on.user.click(on.screen.getByRole("button", { name: "Make a new link" }));
		await waitFor(async () => assert.equal(await shown(), "https://pi.example.com/_pi-roam/sign-in/link/#p.secret2"));
		assert.equal(asked().length, 2, "one call a press");
		assert.deepEqual(on.errors, []);
	});

	it("opened to show a link, makes one at once, once (StrictMode's replayed mount makes none more)", async () => {
		let n = 0;
		const on = await opened(() => link("https://pi.example.com", ++n), "link");
		assert.equal(await shown(), "https://pi.example.com/_pi-roam/sign-in/link/#p.secret1");
		await on.screen.findByRole("button", { name: "Make a new link" });
		assert.deepEqual(asked(), [window.location.origin]);
		assert.deepEqual(on.errors, []);
	});

	it("says to open a link on a loopback address in another browser on this device, with no QR code", async () => {
		const on = await opened(() => link("http://127.0.0.1:4242", 1));
		await on.user.click(on.screen.getByRole("button", { name: "Sign in another device" }));
		await shown();
		await on.screen.findByText(/^Open this link in another browser on this device before .+\. It works once;/);
		assert.ok(document.querySelector("[data-device-link-local]") !== null);
		assert.ok(document.querySelector("[data-things-qr]") === null, "no QR code");
	});

	it("takes an expired link away, saying so", async () => {
		const on = await opened(() => link("https://pi.example.com", 1, (Date.now() - 1) as EpochMs));
		await on.user.click(on.screen.getByRole("button", { name: "Sign in another device" }));
		await on.screen.findByText("The link expired. Make a new one.");
		assert.ok(document.querySelector("[data-device-link-url]") === null, "no link");
		await on.screen.findByRole("button", { name: "Make a new link" });
	});

	it("shows a refusal's words under the button", async () => {
		const on = await opened(() => {
			throw invalid("args", "sign-in: no address", { message: messages.message("linkNoAddress") });
		});
		await on.user.click(on.screen.getByRole("button", { name: "Sign in another device" }));
		await on.screen.findByText(messages("linkNoAddress"));
		assert.ok(document.querySelector("[data-device-link-url]") === null, "no link");
	});

	it("puts the plugins' parts at `device` first, in their order, without a host name; none with one", async () => {
		const facets = [{ name: "test-parts", facet: PARTS }];
		const on = await opened(() => link("https://pi.example.com", 1), undefined, { facets });
		await waitFor(() =>
			assert.deepEqual(
				[...document.querySelectorAll("[data-device-link] [data-test-part], [data-device-link-make]")].map(
					(part) => part.textContent,
				),
				["First", "Second", "Sign in another browser on this device"],
			),
		);
		await on.close(context);
		page = undefined;
		await opened(() => link("https://pi.example.com", 1), undefined, {
			facets,
			publicHost: "https://pi.example.com",
		});
		assert.ok(document.querySelector("[data-test-part]") === null, "none with a host name");
	});

	it("without a host name, opened to show a link, makes none until pressed", async () => {
		const facets = [{ name: "test-parts", facet: PARTS }];
		const on = await opened(() => link("http://127.0.0.1:4242", 1), "link", { facets });
		await on.screen.findByText("Second");
		const make = await on.screen.findByRole("button", { name: "Sign in another browser on this device" });
		assert.deepEqual(asked(), [], "no link made at once");
		await on.user.click(make);
		assert.equal(await shown(), "http://127.0.0.1:4242/_pi-roam/sign-in/link/#p.secret1");
		assert.deepEqual(asked(), [window.location.origin]);
		assert.deepEqual(on.errors, []);
	});
});
