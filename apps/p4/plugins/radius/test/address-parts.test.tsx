// The Radius plugin's parts where a link works only on this device (`address-parts.tsx`) on page stand-ins: in "Sign in
// another device", for an owner, the Pi's Radius address (`PublicOrigin`'s `relay`) to open on the other device, with
// Copy and its QR code; without one, the link opening Global → Radius to turn remote access on, as under an invite link;
// nothing for a person who is no owner, also while the Pi has a Radius address.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, PI_WORKSPACE, PublicOrigin } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { useHeld, useThings, useWorkspace } from "@earendil-works/p4/v1/web";
import { RemoteDevicePart, RemoteOffer } from "../address-parts.tsx";
import { RadiusAccount } from "../contract.ts";
import { messages } from "../messages.ts";

const pi = ids.workspace("pi");
const account = ids.thing("radius", RadiusAccount);

/** The Pi's address at Radius. */
const RELAY = "https://pi-anna.relay.test";

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

/** The parts on a page signed in as Anna, an owner when `owner`, the Pi's Radius address `relay` (none: no address). */
async function opened(owner: boolean, relay?: string): Promise<PageStandIns> {
	page = await pageStandIns(
		{
			builtIns: ["things"],
			as: { person: ids.person("anna"), name: "Anna", owner },
			...(relay === undefined ? {} : { publicOrigin: relay, publicRelay: relay }),
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Pi",
				things: [{ thing: account, kind: RadiusAccount.name, name: "Radius connection", ticks: ["read"] }],
			},
		},
		context,
	);
	page.render(
		<>
			<div data-test-slot="device">
				<RemoteDevicePart />
			</div>
			<div data-test-slot="invite">
				<RemoteOffer />
			</div>
			<Held />
		</>,
	);
	return page;
}

/** What the parts hold (the public origins, Pi, its Radius things), held alike and marked once all are ready. */
function Held() {
	const origins = useHeld(PublicOrigin, {}, ["relay"]);
	const workspace = useWorkspace(PI_WORKSPACE, ["info"]);
	const listed = useThings(pi, { kind: RadiusAccount });
	const ready =
		origins.kind === "ready" &&
		origins.held.data.relay !== undefined &&
		workspace.kind === "ready" &&
		workspace.held.data.info.present &&
		listed.kind === "ready";
	return ready ? <span data-test-held="" /> : null;
}

/** Once everything the parts read is there. */
const settled = (on: PageStandIns) =>
	on.screen.findByText((_text, element) => element?.hasAttribute("data-test-held") === true);

describe("the Radius parts where a link works only on this device", () => {
	it("give an owner the Pi's Radius address to open on the other device, with Copy and its QR code", async () => {
		const on = await opened(true, RELAY);
		await on.screen.findByText(messages("remoteDeviceOpen"));
		const field = await on.screen.findByRole("textbox", { name: messages("remoteAddressLabel") });
		assert.equal((field as HTMLInputElement).value, RELAY);
		assert.ok(document.querySelector("[data-radius-device-copy]") !== null, "Copy");
		assert.ok(document.querySelector(`[data-things-qr][aria-label="${messages("remoteAddressQr")}"]`) !== null, "QR");
		assert.deepEqual(on.errors, []);
	});

	it("give an owner the link to turning remote access on without a Radius address, in both places", async () => {
		const on = await opened(true);
		await settled(on);
		for (const slot of ["device", "invite"]) {
			const link = document.querySelector(`[data-test-slot="${slot}"] [data-radius-remote-offer]`);
			assert.equal(link?.textContent, messages("turnOnRemote"), slot);
			assert.ok(link?.getAttribute("href")?.includes(account), slot);
		}
		assert.deepEqual(on.errors, []);
	});

	it("give anyone else nothing, also while the Pi has a Radius address", async () => {
		const on = await opened(false, RELAY);
		await settled(on);
		assert.equal(document.querySelector('[data-test-slot="device"]')?.childElementCount, 0);
		assert.equal(document.querySelector('[data-test-slot="invite"]')?.childElementCount, 0);
		assert.deepEqual(on.errors, []);
	});
});
