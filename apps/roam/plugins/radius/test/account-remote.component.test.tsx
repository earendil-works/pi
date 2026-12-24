// The Radius thing's remote access (`account-remote.tsx`) in a page of its own on the real server, signed in
// to a fake relay, below its sign-in in Settings → Radius:
// refused by Radius (403, as the remote link reports it: `remoteNotEnabled`, "Radius answered 403"), the switch the
// owner turned on shows the status offline, trying again, and why in a notice; an Admin who is no owner reads the switch
// and the status and may not turn it. The owner names the Pi at Radius in place (Enter or Save; Save stays visible).
// Validation counts code points after normalizing the line; emptied, the device's name stands as the placeholder.
// An Admin who is no owner reads the name. The owner turning it on and off against the relay, online with the Pi's page at
// Radius, in a browser on the real server: `account-remote.test.ts` (ERNDL-1768).
// roam-test: server plugins/radius/test/relay-fixture.ts

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fireEvent, waitFor } from "@testing-library/dom";
import { present } from "../../../test/world-page.tsx";
import { MAX_REMOTE_NAME_LENGTH, RadiusAccount } from "../contract.ts";
import { AccountPart, accountPage, callsOf, ownerElsewhere, readOnly } from "./account-world.tsx";
import { deviceName, relayRefuses, signedIn } from "./relay-case.node.ts";

/** The remote access switch. */
const SWITCH = "[data-radius-remote]";

/** The Pi's name at Radius: the owner's field, or the row anyone else reads. */
const NAME = "[data-radius-remote-name]";

/** The name's Save. */
const SAVE = "[data-radius-remote-name-save]";

/** Waits until remote access shows as `status`. */
const shows = (status: string) => present(`[data-radius-remote-status="${status}"]`);

/** The owner's page, its part drawn, remote access off. */
async function opened() {
	const { page, at } = await accountPage({ owner: true, signIn: signedIn });
	page.render(<AccountPart {...at} />);
	await shows("off");
	await page.loaded();
	const field = (await page.screen.findByRole("textbox", { name: "Name" })) as HTMLInputElement;
	const save = (await present(SAVE)) as HTMLButtonElement;
	return { page, at, field, save };
}

describe("the Radius thing's remote access", () => {
	it("shows why Radius refused this Pi while it is offline, trying again", async () => {
		await relayRefuses(403);
		const { page } = await opened();
		await page.user.click(await present(SWITCH));
		await shows("offline");
		const problem = await present('[data-radius-problem="remoteNotEnabled"]');
		await page.user.click(await present('[data-radius-problem="remoteNotEnabled"] button'));
		await waitFor(() => assert.match(problem.textContent ?? "", /Radius answered 403/, "why, in a notice"));
		assert.equal(document.querySelector(SWITCH)?.getAttribute("aria-checked"), "true", "the switch on");
		assert.deepEqual(callsOf(page), [{ method: "setRemote", args: { on: true } }], "one turn on");
	});

	it("lets the owner name the Pi at Radius, and go back to the device's name", async () => {
		const { page, field, save } = await opened();
		assert.equal(field.value, "", "no name given");
		assert.equal(field.placeholder, await deviceName(), "the device's name stands");
		assert.ok(save.disabled, "Save visible but disabled while unchanged");
		await page.user.type(field, " Desk ");
		await page.user.keyboard("{Enter}");
		await waitFor(() => assert.equal(field.value, "Desk", "the stored name"));
		await page.loaded();
		await page.user.clear(field);
		await page.user.click(save);
		await waitFor(() => assert.equal(callsOf(page).length, 2));
		await waitFor(() => assert.ok(save.disabled, "Save disabled again once stored"));
		await page.loaded();
		assert.equal(field.value, "");
		assert.deepEqual(
			callsOf(page),
			[
				{ method: "setRemoteName", args: { name: "Desk" } },
				{ method: "setRemoteName", args: { name: null } },
			],
			"trimmed, then none",
		);
	});

	it("counts code points after collapsing spaces and controls, and submits only a changed name", async () => {
		const prefix = "a".repeat(MAX_REMOTE_NAME_LENGTH - 4);
		const stored = `${prefix} b 𐐀`;
		const { page, field, save } = await opened();
		// Set, not typed: the browser's keyboard drops a control character, which a paste can bring.
		fireEvent.change(field, { target: { value: `  ${prefix}\u0007b\u200b   𐐀  ` } });
		field.focus();
		assert.ok(!save.disabled, "63 code points after normalization");
		await page.user.keyboard("{Enter}");
		await waitFor(() => assert.equal(field.value, stored));
		await page.loaded();
		await page.user.clear(field);
		await page.user.type(field, `${prefix}    b\u200b𐐀`);
		assert.ok(save.disabled, "equivalent to the stored name");
		await page.user.keyboard("{Enter}");
		await page.loaded();
		assert.deepEqual(callsOf(page), [{ method: "setRemoteName", args: { name: stored } }]);
	});

	it("validates the name before submitting and keeps a failed edit for retry", async () => {
		const { page, field, save } = await opened();
		page.calls.refuse(RadiusAccount.contract, "setRemoteName", new Error("Could not rename this Pi."));
		await page.user.type(field, "a".repeat(MAX_REMOTE_NAME_LENGTH + 1));
		await page.user.keyboard("{Enter}");
		assert.ok(save.disabled);
		await page.screen.findByText("Use at most 63 characters for the name.");
		assert.deepEqual(callsOf(page), []);
		await page.user.clear(field);
		await page.user.type(field, "Desk");
		await page.user.keyboard("{Enter}");
		await page.screen.findByText("Could not rename this Pi.");
		assert.equal(field.value, "Desk");
		assert.ok(!save.disabled);
		await page.user.click(save);
		await waitFor(() => assert.ok(save.disabled));
		await page.loaded();
		assert.ok(page.screen.queryByRole("alert") === null);
		const named = { method: "setRemoteName", args: { name: "Desk" } };
		assert.deepEqual(callsOf(page), [named, named]);
	});

	it("keeps newer typing and the remote switch independent while a name is saving", async () => {
		const { page, field, save } = await opened();
		const saving = page.calls.hold(RadiusAccount.contract, "setRemoteName");
		await page.user.type(field, "Desk");
		await page.user.keyboard("{Enter}");
		await saving.made;
		await waitFor(() => assert.equal(save.getAttribute("aria-busy"), "true"));
		await page.user.keyboard("{End}top");
		await page.user.click(await present(SWITCH));
		await waitFor(() => assert.equal(document.querySelector(SWITCH)?.getAttribute("aria-checked"), "true"));
		saving.release();
		await waitFor(() => assert.notEqual(save.getAttribute("aria-busy"), "true"));
		await page.loaded();
		assert.equal(field.value, "Desktop");
		assert.ok(!save.disabled);
		assert.deepEqual(
			callsOf(page).map(({ method }) => method),
			["setRemoteName", "setRemote"],
		);
	});

	it("shows an Admin who is no owner the switch, the status and the name, and lets them change neither", async () => {
		const { page, at } = await accountPage({
			owner: false,
			signIn: signedIn,
			before: async (at) => void (await ownerElsewhere(at, "setRemoteName", { name: "Desk" })),
		});
		page.render(<AccountPart {...at} />);
		await shows("off");
		await page.loaded();
		const name = await present(NAME);
		assert.notEqual(name.tagName, "INPUT", "the name read only");
		assert.match(name.textContent ?? "", /Desk/);
		assert.ok(readOnly(SWITCH), "the switch read only");
		await page.user.click(await present(SWITCH));
		await page.loaded();
		assert.equal(document.querySelector(SWITCH)?.getAttribute("aria-checked"), "false", "still off");
		assert.deepEqual(callsOf(page), [], "nothing asked");
	});
});
