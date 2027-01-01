// The section that puts Pi on the device the person holds (`me-this-device.tsx`), for each way its browser may have
// (which one a browser has: `this-device.test.ts`): the browser's own prompt as a button, kept by the head script from
// before the section drew, one press each, then that it is done, or the menu's line once the person closed it; the
// menu's line alone without one. The button gone, the focus is on the section's heading. On an iPhone it is the sign-in
// plugin's (`plugins/sign-in/test/home-screen-button.test.tsx`).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { useRef } from "react";
import { present } from "../../../test/world-page.tsx";
import { INSTALL_PROMPT, INSTALL_PROMPT_SCRIPT } from "../install-prompt-head.ts";
import { ThisDevice } from "../me-this-device.tsx";
import type { DeviceWay } from "../this-device.ts";

/** The section under its heading, as the modal route draws it. */
function Section({ way }: { readonly way: DeviceWay }) {
	const heading = useRef<HTMLHeadingElement>(null);
	return (
		<>
			<h3 ref={heading} tabIndex={-1}>
				Section
			</h3>
			<ThisDevice heading={heading} way={way} />
		</>
	);
}

/** Whether the focus is on the section's heading, as what had it went. */
const isHeadingFocused = () => document.activeElement?.textContent === "Section";

/** The section drawn for `way`. */
async function drawn(way: DeviceWay) {
	const page = await componentPage({ builtIns: ["things", "sign-in"] });
	page.render(<Section way={way} />);
	await present("[data-this-device]");
	await page.loaded();
	return page;
}

/** The browser offers its prompt, which the person answers with `outcome` after `meanwhile`: how often it was opened. */
function offer(outcome: "accepted" | "dismissed", meanwhile?: () => void): { opened: number } {
	const counted = { opened: 0 };
	const event = new Event("beforeinstallprompt", { cancelable: true });
	Object.assign(event, {
		prompt: async () => {
			counted.opened++;
			meanwhile?.();
			return { outcome };
		},
	});
	dispatchEvent(event);
	assert.ok(event.defaultPrevented, "the browser shows no bar of its own");
	return counted;
}

const shownText = () => document.querySelector("[data-this-device]")?.textContent ?? "";

describe("Pi on this device", () => {
	// As the page's head does, before anything else.
	beforeEach(() => new Function(INSTALL_PROMPT_SCRIPT)());

	afterEach(() => {
		delete (window as unknown as Record<string, unknown>)[INSTALL_PROMPT];
	});

	it("opens the browser's prompt, offered before the section drew, and says that it is done", async () => {
		const counted = offer("accepted");
		const page = await drawn("android");
		assert.ok(document.querySelector("[data-this-device-menu]") === null, "no menu beside the button");
		await page.user.click(page.screen.getByRole("button", { name: "Add to home screen" }));
		await present("[data-this-device-done]");
		assert.equal(shownText(), "Pi is on your home screen.");
		await waitFor(() => assert.ok(isHeadingFocused(), "the focus on the heading"));
		assert.equal(counted.opened, 1);
	});

	it("says where the menu has it once the person closed the prompt, and offers the browser's next one", async () => {
		const page = await drawn("chrome");
		await page.screen.findByText(/choose Install Pi Roam\.$/);
		const first = offer("dismissed");
		await page.user.click(await page.screen.findByRole("button", { name: "Open Pi as an app" }));
		await page.screen.findByText(/choose Install Pi Roam\.$/);
		assert.ok(page.screen.queryByRole("button") === null, "an offer is good once");
		await waitFor(() => assert.ok(isHeadingFocused(), "the focus on the heading"));
		const next = offer("accepted");
		await page.user.click(await page.screen.findByRole("button", { name: "Open Pi as an app" }));
		await present("[data-this-device-done]");
		assert.deepEqual([first.opened, next.opened], [1, 1]);
	});

	it("keeps an offer the browser makes while the first one is open, and drops one once Pi is installed another way", async () => {
		const page = await drawn("chrome");
		offer("dismissed", () => offer("accepted"));
		await page.user.click(await page.screen.findByRole("button", { name: "Open Pi as an app" }));
		await waitFor(() => assert.ok(isHeadingFocused(), "the first is over"));
		await page.screen.findByRole("button", { name: "Open Pi as an app" });
		dispatchEvent(new Event("appinstalled"));
		await page.screen.findByText(/choose Install Pi Roam\.$/);
	});

	for (const [way, line] of [
		["android", /choose Add to Home screen\.$/],
		["edge", /choose Install this site as an app\.$/],
	] as const) {
		it(`without a prompt says how (${way})`, async () => {
			const page = await drawn(way);
			assert.match(shownText(), line);
			assert.ok(page.screen.queryByRole("button") === null, "no button");
		});
	}
});
