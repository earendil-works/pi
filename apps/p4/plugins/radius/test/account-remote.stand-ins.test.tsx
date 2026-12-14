// The Radius thing's remote access (`account-remote.tsx`) on page stand-ins, below its sign-in in Settings → Radius:
// refused by Radius (403, as the remote link reports it: `remoteNotEnabled`, "Radius answered 403"), the switch the
// owner turned on shows the status offline, trying again, and why in a notice; an Admin who is no owner reads the switch
// and the status and may not turn it. The owner turning it on and off against the relay, online with the Pi's page at
// Radius, in a browser on the real server: `account-remote.test.ts` (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import type { PageStandIns } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { messages } from "../messages.ts";
import { AccountPart, accountPage, readOnly, remote, remoteStatus } from "./account-stand-ins.tsx";

/** The remote access switch. */
const SWITCH = "[data-radius-remote]";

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

	it("shows an Admin who is no owner the switch and the status, and lets them not turn it", async () => {
		page = await accountPage({ owner: false });
		page.render(<AccountPart />);
		await waitFor(() => assert.equal(status(), "off"));
		assert.ok(readOnly(SWITCH), "the switch read only");
		await page.user.click(document.querySelector<HTMLElement>(SWITCH)!);
		assert.equal(document.querySelector(SWITCH)?.getAttribute("aria-checked"), "false", "still off");
		assert.deepEqual(page.log.calls, [], "nothing asked");
		assert.deepEqual(page.errors, []);
	});
});
