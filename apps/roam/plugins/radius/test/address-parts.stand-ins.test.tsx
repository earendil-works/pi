// The Radius plugin's parts where a link works only on this device (`address-parts.tsx`) on page stand-ins
// (`account-stand-ins.tsx`: Pi with the Radius thing, Manage on it): in "Sign in another device", for an owner while
// remote access is online, the Pi's page in Radius (`remoteStatus`' `url`) to open on the other device, with Copy and
// its QR code; while it is off and the Pi signed in, in both places, Turn on remote access, which calls `setRemote` and
// says it connects, then (in "Sign in another device") gives the page once online; signed out, under a lock fixing the
// switch, or online with no page known, the link opening the Radius thing's Settings, in both places; nothing for an
// Admin who is no owner, also while remote access is online.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { PageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { useThing, useWatch } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { RemoteDevicePart, RemoteOffer } from "../address-parts.tsx";
import { RadiusAccount, type RemoteStatus } from "../contract.ts";
import { messages } from "../messages.ts";
import { type AccountOptions, account, accountPage, pi, remote, remoteStatus } from "./account-stand-ins.tsx";

/** The Pi's page in Radius. */
const PAGE = "https://radius.example/pi/example/0aeb3d47";

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

/** The parts on a page for Anna, Pi's owner, or Kim, an Admin who is no owner; signed in and unlocked unless given. */
async function opened(owner: boolean, options: Omit<AccountOptions, "owner"> = {}): Promise<PageStandIns> {
	page = await accountPage({ owner, ...options });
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

/** Turn on remote access in `slot`, if drawn. */
const turnOnIn = (slot: string) =>
	document.querySelector<HTMLElement>(`[data-test-slot="${slot}"] [data-radius-remote-on]`);

/** Whether `selector` is drawn in `slot`. */
const drawn = (slot: string, selector: string) =>
	document.querySelector(`[data-test-slot="${slot}"] ${selector}`) !== null;

/** Waits for the offer link in both places, opening the Radius thing's Settings, and no Turn on beside it. */
async function linksInBoth(why: string): Promise<void> {
	for (const slot of ["device", "invite"]) {
		const link = await waitFor(() => {
			const found = offerIn(slot);
			assert.ok(found !== null, `${why}: ${slot}`);
			return found;
		});
		assert.equal(link.textContent, messages("turnOnRemote"));
		assert.ok(link.getAttribute("href")?.includes(account), slot);
		assert.ok(turnOnIn(slot) === null, `${why}: no Turn on in ${slot}`);
	}
	assert.ok(document.querySelector("[data-radius-device-address]") === null, "no page");
}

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

	it("turn remote access on in place for an owner while it is off, in both places, then give the page", async () => {
		const answered: { on: boolean }[] = [];
		const on = await opened(true, {
			answers: (call) => {
				if (call.method !== "setRemote") return undefined;
				answered.push(call.args as { on: boolean });
				remote.set(true);
				remoteStatus.set({ status: "connecting" });
				return null;
			},
		});
		await read(on, "off");
		for (const slot of ["device", "invite"]) {
			await waitFor(() => assert.ok(turnOnIn(slot) !== null, slot));
			assert.equal(turnOnIn(slot)?.textContent, messages("turnOnRemote"));
			assert.ok(drawn(slot, "[data-radius-remote-turn-on]"), `${slot}: what it does`);
			assert.ok(offerIn(slot) === null, `${slot}: no link`);
		}
		await on.user.click(turnOnIn("device")!);
		await waitFor(() => assert.ok(drawn("device", "[data-radius-remote-connecting]"), "connecting"));
		assert.ok(drawn("invite", "[data-radius-remote-connecting]"), "connecting under the invite link");
		assert.deepEqual(answered, [{ on: true }]);
		remoteStatus.set({ status: "online", url: PAGE });
		await on.screen.findByText(messages("remoteDeviceOpen"));
		assert.deepEqual(on.errors, []);
	});

	it("give an owner the link to Global → Radius signed out, in both places", async () => {
		const on = await opened(true, {
			account: { status: "signedOut" },
		});
		await read(on, "off");
		await linksInBoth("signed out");
		assert.deepEqual(on.errors, []);
	});

	it("give an owner the link to Global → Radius under a lock fixing the switch, in both places", async () => {
		const on = await opened(true, { locked: ["remote"] });
		await read(on, "off");
		await linksInBoth("locked");
		assert.deepEqual(on.errors, []);
	});

	it("give an owner the link to Global → Radius online with no page known, and offline, in both places", async () => {
		const on = await opened(true);
		const statuses: RemoteStatus[] = [
			{ status: "online", url: null },
			{ status: "offline", problem: { message: messages.message("unreachable"), details: "Radius answered 503" } },
		];
		for (const status of statuses) {
			remoteStatus.set(status);
			await read(on, status.status);
			await linksInBoth(status.status);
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
