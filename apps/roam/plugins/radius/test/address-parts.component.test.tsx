// The Radius plugin's parts where a link works only on this device (`address-parts.tsx`) in a page of its own
// on the real server, signed in to a fake relay: in "Sign in another device", for an owner while
// remote access is online, the Pi's page in Radius (`remoteStatus`' `url`) to open on the other device, with Copy and
// its QR code; while it is off and the Pi signed in, in both places, Turn on remote access, which calls `setRemote` and
// says it connects, then (in "Sign in another device") gives the page once online; signed out, under a lock fixing the
// switch, or online with no page known, the link opening the Radius thing's Settings, in both places; nothing for an
// Admin who is no owner, also while remote access is online.
// roam-test: server plugins/radius/test/relay-fixture.ts

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useThing, useWatch } from "@earendil-works/pi-roam/v1/web";
import { ORGANIZATION } from "../../../test/radius-names.ts";
import { present } from "../../../test/world-page.tsx";
import { RemoteDevicePart, RemoteOffer } from "../address-parts.tsx";
import { RadiusAccount } from "../contract.ts";
import { messages } from "../messages.ts";
import { type AccountAt, type AccountOptions, accountPage, callsOf, ownerElsewhere } from "./account-world.tsx";
import { noShell, relayHolds, relayRefuses, signedIn } from "./relay-case.node.ts";
import { SHELL } from "./relay-names.ts";

/** The parts' page, drawn: for the Pi's owner, or an Admin who is none; signed in and unlocked unless given. */
async function opened(
	owner: boolean,
	options: Pick<AccountOptions, "signIn" | "locked"> = { signIn: signedIn },
): Promise<{ readonly page: ComponentPage; readonly at: AccountAt }> {
	const { page, at } = await accountPage({ owner, ...options });
	page.render(
		<>
			<div data-test-slot="device">
				<RemoteDevicePart />
			</div>
			<div data-test-slot="invite">
				<RemoteOffer />
			</div>
			<StatusRead {...at} />
		</>,
	);
	return { page, at };
}

/** Remote access's status beside the parts' (one reference), marked with it once read. */
function StatusRead({ workspace, thing }: AccountAt) {
	const hold = useThing(RadiusAccount, workspace, thing, []);
	const status = useWatch(hold.kind === "ready" ? hold.held.can.manage?.remoteStatus : undefined);
	if (status === undefined) return null;
	return <output data-test-status={status.status} data-test-url={status.status === "online" ? status.url : null} />;
}

/** Once the status read is `status`, and what follows from it drawn. */
async function read(page: ComponentPage, status: string): Promise<void> {
	await present(`[data-test-status="${status}"]`);
	await page.loaded();
}

/** The offer link in `slot`, if drawn. */
const offerIn = (slot: string) => document.querySelector(`[data-test-slot="${slot}"] [data-radius-remote-offer]`);

/** Turn on remote access in `slot`, if drawn. */
const turnOnIn = (slot: string) =>
	document.querySelector<HTMLElement>(`[data-test-slot="${slot}"] [data-radius-remote-on]`);

/** Waits for `selector` in `slot`. */
const drawn = (slot: string, selector: string) => present(`[data-test-slot="${slot}"] ${selector}`);

/** Waits for the offer link in both places, opening the Radius thing's Settings, and no Turn on beside it. */
async function linksInBoth({ thing }: AccountAt, why: string): Promise<void> {
	for (const slot of ["device", "invite"]) {
		const link = await drawn(slot, "[data-radius-remote-offer]");
		assert.equal(link.textContent, messages("turnOnRemote"));
		assert.ok(link.getAttribute("href")?.includes(thing), slot);
		assert.ok(turnOnIn(slot) === null, `${why}: no Turn on in ${slot}`);
	}
	assert.ok(document.querySelector("[data-radius-device-address]") === null, "no page");
}

/** The Pi's page in Radius the part shows. */
async function pageShown(page: ComponentPage): Promise<void> {
	await page.screen.findByText(messages("remoteDeviceOpen"));
	const field = await page.screen.findByRole("textbox", { name: messages("remoteAddressLabel") });
	const url = (await present("[data-test-status='online']")).dataset.testUrl ?? "";
	assert.ok(url.startsWith(`${SHELL}/pi/${ORGANIZATION}/`), url);
	assert.equal((field as HTMLInputElement).value, url, "the Pi's own page");
}

describe("the Radius parts where a link works only on this device", () => {
	it("give an owner the Pi's page in Radius while remote access is online, with Copy and its QR code", async () => {
		const { page, at } = await opened(true);
		await ownerElsewhere(at, "setRemote", { on: true });
		await pageShown(page);
		await present("[data-radius-device-copy]");
		await present(`[data-things-qr][aria-label="${messages("remoteAddressQr")}"]`);
		assert.ok(offerIn("device") === null, "no offer beside it");
	});

	it("turn remote access on in place for an owner while it is off, in both places, then give the page", async () => {
		const { page } = await opened(true);
		await read(page, "off");
		for (const slot of ["device", "invite"]) {
			assert.equal((await drawn(slot, "[data-radius-remote-on]")).textContent, messages("turnOnRemote"));
			await drawn(slot, "[data-radius-remote-turn-on]");
			assert.ok(offerIn(slot) === null, `${slot}: no link`);
		}
		await relayHolds(true);
		await page.user.click(await drawn("device", "[data-radius-remote-on]"));
		await drawn("device", "[data-radius-remote-connecting]");
		await drawn("invite", "[data-radius-remote-connecting]");
		assert.deepEqual(callsOf(page), [{ method: "setRemote", args: { on: true } }]);
		await relayHolds(false);
		await pageShown(page);
	});

	it("give an owner the link to Global → Radius signed out, in both places", async () => {
		const { page, at } = await opened(true, {});
		await read(page, "off");
		await linksInBoth(at, "signed out");
	});

	it("give an owner the link to Global → Radius under a lock fixing the switch, in both places", async () => {
		const { page, at } = await opened(true, { signIn: signedIn, locked: { remote: false } });
		await read(page, "off");
		await linksInBoth(at, "locked");
	});

	it("give an owner the link to Global → Radius online with no page known, in both places", async () => {
		await noShell();
		const { page, at } = await opened(true);
		await ownerElsewhere(at, "setRemote", { on: true });
		await read(page, "online");
		await linksInBoth(at, "online");
	});

	it("give an owner the link to Global → Radius offline, in both places", async () => {
		await relayRefuses(503);
		const { page, at } = await opened(true);
		await ownerElsewhere(at, "setRemote", { on: true });
		await read(page, "offline");
		await linksInBoth(at, "offline");
	});

	it("give an Admin who is no owner nothing, also while remote access is online", async () => {
		const { page, at } = await opened(false);
		await ownerElsewhere(at, "setRemote", { on: true });
		await read(page, "online");
		assert.equal(document.querySelector('[data-test-slot="device"]')?.childElementCount, 0);
		assert.equal(document.querySelector('[data-test-slot="invite"]')?.childElementCount, 0);
	});
});
