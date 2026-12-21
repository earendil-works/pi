// The Radius thing's remote access (`account-remote.tsx`) on page stand-ins, below its sign-in in Settings → Radius:
// refused by Radius (403, as the remote link reports it: `remoteNotEnabled`, "Radius answered 403"), the switch the
// owner turned on shows the status offline, trying again, and why in a notice; an Admin who is no owner reads the switch
// and the status and may not turn it. The owner names the Pi at Radius in place (Enter or Save; Save stays visible).
// Validation counts code points after normalizing the line; emptied, the device's name stands as the placeholder.
// An Admin who is no owner reads the name. The owner turning it on and off against the relay, online with the Pi's page at
// Radius, in a browser on the real server: `account-remote.test.ts` (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { PageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { MAX_REMOTE_NAME_LENGTH } from "../contract.ts";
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
		const save = document.querySelector<HTMLButtonElement>(SAVE)!;
		assert.ok(save.disabled, "Save visible but disabled while unchanged");
		await page.user.type(field, " Desk {Enter}");
		await waitFor(() => assert.equal(field.value, "Desk", "the stored name"));
		await page.user.clear(field);
		await page.user.click(save);
		await waitFor(() => assert.ok(save.disabled, "Save disabled again once stored"));
		assert.equal(field.value, "");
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

	it("counts code points after collapsing spaces and controls, and submits only a changed name", async () => {
		const prefix = "a".repeat(MAX_REMOTE_NAME_LENGTH - 4);
		const stored = `${prefix} b 𐐀`;
		page = await accountPage({
			owner: true,
			answers: ({ method }) => {
				if (method !== "setRemoteName") return undefined;
				remoteName.set({ chosen: stored, device: "studio" });
				return null;
			},
		});
		page.render(<AccountPart />);
		const field = await page.screen.findByRole("textbox", { name: "Name" });
		await page.user.click(field);
		await page.user.paste(`  ${prefix}\u0007b\u200b   𐐀  `);
		const save = document.querySelector<HTMLButtonElement>(SAVE)!;
		assert.ok(!save.disabled, "63 code points after normalization");
		await page.user.keyboard("{Enter}");
		await waitFor(() => assert.equal((field as HTMLInputElement).value, stored));
		await page.user.clear(field);
		await page.user.paste(`${prefix}    b\u200b𐐀`);
		assert.ok(save.disabled, "equivalent to the stored name");
		await page.user.keyboard("{Enter}");
		assert.deepEqual(
			page.log.calls.map(({ args }) => args),
			[{ name: stored }],
		);
		assert.deepEqual(page.errors, []);
	});

	it("validates the name before submitting and keeps a failed edit for retry", async () => {
		let fail = true;
		page = await accountPage({
			owner: true,
			answers: ({ method }) => {
				if (method !== "setRemoteName") return undefined;
				if (fail) throw new Error("Could not rename this Pi.");
				remoteName.set({ chosen: "Desk", device: "studio" });
				return null;
			},
		});
		page.render(<AccountPart />);
		const field = await page.screen.findByRole("textbox", { name: "Name" });
		const save = document.querySelector<HTMLButtonElement>(SAVE)!;
		await page.user.type(field, "a".repeat(MAX_REMOTE_NAME_LENGTH + 1));
		await page.user.keyboard("{Enter}");
		assert.ok(save.disabled);
		assert.deepEqual(page.log.calls, []);
		await page.screen.findByText("Use at most 63 characters for the name.");
		await page.user.clear(field);
		await page.user.type(field, "Desk{Enter}");
		await page.screen.findByText("Could not rename this Pi.");
		assert.equal((field as HTMLInputElement).value, "Desk");
		assert.ok(!save.disabled);
		fail = false;
		await page.user.click(save);
		await waitFor(() => assert.ok(save.disabled));
		assert.ok(page.screen.queryByRole("alert") === null);
		assert.deepEqual(
			page.log.calls.map(({ args }) => args),
			[{ name: "Desk" }, { name: "Desk" }],
		);
		assert.deepEqual(page.errors, []);
	});

	it("keeps newer typing and the remote switch independent while a name is saving", async () => {
		const saving = Promise.withResolvers<null>();
		page = await accountPage({
			owner: true,
			answers: ({ method }) => {
				if (method === "setRemoteName") return saving.promise;
				if (method !== "setRemote") return undefined;
				remote.set(true);
				return null;
			},
		});
		page.render(<AccountPart />);
		const field = await page.screen.findByRole("textbox", { name: "Name" });
		const save = document.querySelector<HTMLButtonElement>(SAVE)!;
		await page.user.type(field, "Desk{Enter}");
		await waitFor(() => assert.equal(save.getAttribute("aria-busy"), "true"));
		await page.user.type(field, "top");
		await page.user.click(document.querySelector<HTMLElement>(SWITCH)!);
		await waitFor(() => assert.equal(document.querySelector(SWITCH)?.getAttribute("aria-checked"), "true"));
		remoteName.set({ chosen: "Desk", device: "studio" });
		saving.resolve(null);
		await waitFor(() => assert.notEqual(save.getAttribute("aria-busy"), "true"));
		assert.equal((field as HTMLInputElement).value, "Desktop");
		assert.ok(!save.disabled);
		assert.deepEqual(
			page.log.calls.map(({ method }) => method),
			["setRemoteName", "setRemote"],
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
