// The Radius plugin's parts where a link works only on this device (`address-parts.tsx`) on page stand-ins
// (`account-stand-ins.tsx`: Pi with the Radius thing, Manage on it): in "Sign in another device", for an owner while
// remote access is online, the Pi's page in Radius (`remoteStatus`' `url`) to open on the other device, with Copy and
// its QR code; otherwise (off, connecting, online with no page known) the link opening the Radius thing's Settings to
// turn remote access on, as under an invite link; nothing for an Admin who is no owner, also while remote access is
// online.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { PageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { useThing, useWatch } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { RemoteDevicePart, RemoteOffer } from "../address-parts.tsx";
import { RadiusAccount } from "../contract.ts";
import { messages } from "../messages.ts";
import { account, accountPage, pi, remoteStatus } from "./account-stand-ins.tsx";

/** The Pi's page in Radius. */
const PAGE = "https://radius.example/pi/example/0aeb3d47";

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

/** The parts on a page for Anna, Pi's owner, or Kim, an Admin who is no owner. */
async function opened(owner: boolean): Promise<PageStandIns> {
	page = await accountPage({ owner });
	page.render(
		<>
			<div data-test-slot="device">
				<RemoteDevicePart />
			</div>
			<div data-test-slot="invite">
				<RemoteOffer />
			</div>
			<StatusRead />
		</>,
	);
	return page;
}

/** Remote access's status beside the parts' (one reference), marked with it once read. */
function StatusRead() {
	const hold = useThing(RadiusAccount, pi, account, []);
	const status = useWatch(hold.kind === "ready" ? hold.held.can.manage?.remoteStatus : undefined);
	return status === undefined ? null : <output data-test-status={status.status} />;
}

/** Once the status read is `status`. */
const read = (on: PageStandIns, status: string) =>
	on.screen.findByText((_text, element) => element?.getAttribute("data-test-status") === status);

/** The offer link in `slot`, if drawn. */
const offerIn = (slot: string) => document.querySelector(`[data-test-slot="${slot}"] [data-radius-remote-offer]`);

describe("the Radius parts where a link works only on this device", () => {
	it("give an owner the Pi's page in Radius while remote access is online, with Copy and its QR code", async () => {
		const on = await opened(true);
		remoteStatus.set({ status: "online", url: PAGE });
		await on.screen.findByText(messages("remoteDeviceOpen"));
		const field = await on.screen.findByRole("textbox", { name: messages("remoteAddressLabel") });
		assert.equal((field as HTMLInputElement).value, PAGE);
		assert.ok(document.querySelector("[data-radius-device-copy]") !== null, "Copy");
		assert.ok(document.querySelector(`[data-things-qr][aria-label="${messages("remoteAddressQr")}"]`) !== null, "QR");
		assert.ok(offerIn("device") === null, "no offer beside it");
		assert.deepEqual(on.errors, []);
	});

	it("give an owner the link to turning remote access on otherwise, in both places", async () => {
		const on = await opened(true);
		for (const status of [{ status: "off" }, { status: "online", url: null }] as const) {
			remoteStatus.set(status);
			await read(on, status.status);
			for (const slot of ["device", "invite"]) {
				const link = await waitFor(() => {
					const found = offerIn(slot);
					assert.ok(found !== null, `${status.status}: ${slot}`);
					return found;
				});
				assert.equal(link.textContent, messages("turnOnRemote"));
				assert.ok(link.getAttribute("href")?.includes(account), slot);
			}
			assert.ok(document.querySelector("[data-radius-device-address]") === null, "no page");
		}
		assert.deepEqual(on.errors, []);
	});

	it("give an Admin who is no owner nothing, also while remote access is online", async () => {
		const on = await opened(false);
		remoteStatus.set({ status: "online", url: PAGE });
		await read(on, "online");
		assert.equal(document.querySelector('[data-test-slot="device"]')?.childElementCount, 0);
		assert.equal(document.querySelector('[data-test-slot="invite"]')?.childElementCount, 0);
		assert.deepEqual(on.errors, []);
	});
});
