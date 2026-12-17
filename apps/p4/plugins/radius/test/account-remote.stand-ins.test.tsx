// The Radius thing's remote access (`account-remote.tsx`) on page stand-ins, below its sign-in in Settings → Radius:
// refused by Radius (403, as the remote link reports it: `remoteNotEnabled`, "Radius answered 403"), the switch the
// owner turned on shows the status offline, trying again, and why in a notice; an Admin who is no owner reads the switch
// and the status and may not turn it. The owner names the Pi at Radius in place (Enter or Save; emptied, the device's
// name stands, its placeholder), the field showing the stored name once stored; an Admin who is no owner reads the
// name. The owner turning it on and off against the relay, online with the Pi's page at
// Radius, in a browser on the real server: `account-remote.test.ts` (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import type { PageStandIns } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { messages } from "../messages.ts";
import { AccountPart, accountPage, readOnly, remote, remoteName, remoteStatus } from "./account-stand-ins.tsx";

/** The remote access switch. */
const SWITCH = "[data-radius-remote]";

/** The Pi's name at Radius: the owner's field, or the row anyone else reads. */
const NAME = "[data-radius-remote-name]";

/** The name's Save. */
const SAVE = "[data-radius-remote-name-save]";

/** The status remote access shows. */
const status = () => document.querySelector<HTMLElement>("[data-radius-remote-status]")?.dataset.radiusRemoteStatus;

describe("the Radius thing's remote access", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("shows why Radius refused this Pi while it is offline, trying again", async () => {
		page = await accountPage({
			owner: true,
			// The server's answer: the switch on, the link refused (`remote-link.ts`, a 403's problem).
			answers: (call) => {
				if (call.method !== "setRemote") return undefined;
				remote.set(true);
				remoteStatus.set({
					status: "offline",
					problem: { message: messages.message("remoteNotEnabled"), details: "Radius answered 403" },
				});
				return null;
			},
		});
		page.render(<AccountPart />);
		await waitFor(() => assert.equal(status(), "off"));
		await page.user.click(document.querySelector<HTMLElement>(SWITCH)!);
		await waitFor(() => assert.equal(status(), "offline", "offline, trying again"));
		await waitFor(() =>
			assert.ok(document.querySelector('[data-radius-problem="remoteNotEnabled"]') !== null, "why, in a notice"),
		);
		assert.equal(document.querySelector(SWITCH)?.getAttribute("aria-checked"), "true", "the switch on");
		assert.deepEqual(
			page.log.calls.map(({ method, args }) => ({ method, args })),
			[{ method: "setRemote", args: { on: true } }],
			"one turn on",
		);
		assert.deepEqual(page.errors, []);
	});

	it("lets the owner name the Pi at Radius, and go back to the device's name", async () => {
		page = await accountPage({
			owner: true,
			answers: (call) => {
				if (call.method !== "setRemoteName") return undefined;
				const { name } = call.args as { name: string | null };
				remoteName.set({ chosen: name, device: "studio" });
				return null;
			},
		});
		page.render(<AccountPart />);
		const field = await waitFor(() => {
			const input = document.querySelector<HTMLInputElement>(NAME);
			assert.ok(input !== null && input.tagName === "INPUT", "the name's field");
			return input;
		});
		assert.equal(field.value, "", "no name given");
		assert.equal(field.placeholder, "studio", "the device's name stands");
		assert.ok(document.querySelector(SAVE) === null, "no Save while nothing changed");
		await page.user.type(field, " Desk {Enter}");
		await waitFor(() => assert.equal(field.value, "Desk", "the stored name"));
		await page.user.clear(field);
		await page.user.click(await waitFor(() => document.querySelector<HTMLElement>(SAVE)!));
		await waitFor(() => assert.equal(field.value, ""));
		assert.ok(document.querySelector(SAVE) === null, "no Save once stored");
		assert.deepEqual(
			page.log.calls.map(({ method, args }) => ({ method, args })),
			[
				{ method: "setRemoteName", args: { name: "Desk" } },
				{ method: "setRemoteName", args: { name: null } },
			],
			"trimmed, then none",
		);
		assert.deepEqual(page.errors, []);
	});

	it("shows an Admin who is no owner the switch, the status and the name, and lets them change neither", async () => {
		page = await accountPage({ owner: false });
		remoteName.set({ chosen: "Desk", device: "studio" });
		page.render(<AccountPart />);
		await waitFor(() => assert.equal(status(), "off"));
		const name = document.querySelector<HTMLElement>(NAME);
		assert.ok(name !== null && name.tagName !== "INPUT", "the name read only");
		assert.match(name.textContent ?? "", /Desk/);
		assert.ok(readOnly(SWITCH), "the switch read only");
		await page.user.click(document.querySelector<HTMLElement>(SWITCH)!);
		assert.equal(document.querySelector(SWITCH)?.getAttribute("aria-checked"), "false", "still off");
		assert.deepEqual(page.log.calls, [], "nothing asked");
		assert.deepEqual(page.errors, []);
	});
});
