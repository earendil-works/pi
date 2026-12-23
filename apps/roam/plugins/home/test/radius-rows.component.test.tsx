// Home's Radius rows (`radius-rows.tsx`) in a page, the Pi signed in to a stand-in Radius: opening this Pi from anywhere
// is a switch, off while remote access is off; the owner turning it on and off calls the Radius thing's `setRemote`, the
// switch following remote access. The first run's offer (`RemoteOffer`) is that switch's row alone, turning it on the same
// way, and nothing while the Pi is not signed in to Radius.
// roam-test: server test/radius-service.ts

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { idOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { RadiusAccount } from "@earendil-works/pi-roam/v1/radius";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useThing, useThings } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { signInToRadius } from "../../../test/radius-service.node.ts";
import { RadiusRows, RemoteOffer } from "../radius-rows.tsx";

/** The remote access switch. */
const SWITCH = "[data-home-remote]";

const checked = () => document.querySelector(SWITCH)?.getAttribute("aria-checked");

/** The owner's page, the Pi signed in to Radius. */
async function radiusPage() {
	const page = await componentPage({ builtIns: ["things"], as: "owner" });
	await signInToRadius();
	return page;
}

/** What the page called. */
const called = (page: ComponentPage) => page.calls.log.map(({ method, args }) => ({ method, args: args[0] }));

describe("Home's Radius rows", () => {
	it("turns opening this Pi from anywhere on and off with a switch, off at first", async () => {
		const page = await radiusPage();
		page.render(<RadiusRows pi={page.pi} />);
		await waitFor(() => assert.equal(checked(), "false", "off at first"));
		await page.user.click(document.querySelector<HTMLElement>(SWITCH)!);
		await waitFor(() => assert.equal(checked(), "true", "on"));
		await waitFor(() => assert.equal(document.querySelector(SWITCH)?.hasAttribute("data-disabled"), false));
		await page.user.click(document.querySelector<HTMLElement>(SWITCH)!);
		await waitFor(() => assert.equal(checked(), "false", "off again"));
		assert.deepEqual(called(page), [
			{ method: "setRemote", args: { on: true } },
			{ method: "setRemote", args: { on: false } },
		]);
	});

	it("asks in the first run with the switch's row alone, turning remote access on", async () => {
		const page = await radiusPage();
		page.render(<RemoteOffer pi={page.pi} />);
		await waitFor(() => assert.equal(checked(), "false", "off at first"));
		assert.equal(document.querySelectorAll("[data-home-remote-offer] > label").length, 1, "one row");
		await page.user.click(document.querySelector<HTMLElement>(SWITCH)!);
		await waitFor(() => assert.equal(checked(), "true", "on"));
		assert.deepEqual(called(page), [{ method: "setRemote", args: { on: true } }]);
	});

	it("asks nothing in the first run while the Pi is not signed in to Radius", async () => {
		const page = await componentPage({ builtIns: ["things"], as: "owner" });
		page.render(
			<>
				<RemoteOffer pi={page.pi} />
				<RadiusRows pi={page.pi} />
				<SignedOutRead pi={page.pi} />
			</>,
		);
		await page.screen.findByText("signed out");
		assert.ok(document.querySelector("[data-home-remote-offer]") === null, "no offer");
		assert.ok(document.querySelector(SWITCH) === null, "no switch");
	});
});

/** A line once the Radius thing reads signed out (one reference with the offer's). */
function SignedOutRead({ pi }: { readonly pi: WorkspaceId }) {
	const listed = useThings(pi, { from: "here" });
	const account =
		listed.kind === "ready" ? listed.rows.map((row) => idOf(RadiusAccount, row)).find(Boolean) : undefined;
	const hold = useThing(RadiusAccount, pi, account, ["account"]);
	return hold.kind === "ready" && hold.held.data.account.status === "signedOut" ? <output>signed out</output> : null;
}
