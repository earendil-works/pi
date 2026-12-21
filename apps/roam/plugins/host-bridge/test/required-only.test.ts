// The host bridge on a Pi with only the built-ins the base can't run without (`REQUIRED_BUILT_INS`), in Chromium (only
// when asked: `PI_ROAM_BROWSER_TESTS=1` with `CHROMIUM_BIN`): an app's window uncovers with no optional plugin. Signed out,
// the page's head carries the bridge's signed-out script, which says `signedOut` before `ready` to an app naming
// `signIn` and `ready` alone to one that doesn't; signed in, the bridge says `hello` and `ready`. One Pi for the file:
// each case opens a browser of its own.

import assert from "node:assert/strict";
import { after, afterEach, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, type Browser, DESKTOP } from "@earendil-works/pi-roam/v1/testing";
import { onlyBuiltIns, REQUIRED_BUILT_INS } from "../../../test/support.ts";
import { AppPage, areas } from "./app-page.ts";
import { appBrowser } from "./fixture-pages.ts";
import { BUILDS, type TestPi, testPi } from "./test-pi.ts";

describe("the bridge with only the plugins Pi can't run without", { skip: BROWSER_SKIP }, () => {
	// Signed in as the owner (its own browser), for the signed-in case.
	let pi: TestPi;
	// A browser with no sign-in, framed as an app's window, for the signed-out cases.
	let app: Browser | undefined;

	before(async () => {
		pi = await testPi(context, onlyBuiltIns(...REQUIRED_BUILT_INS));
	}, BUILDS);

	after(async () => {
		await pi?.close(context);
	});

	afterEach(async () => {
		await app?.close();
		app = undefined;
	});

	/** What the signed-out page said to an app whose `hello` names `capabilities`, once it said `ready`. */
	const signedOutSays = async (capabilities: string) => {
		app = await appBrowser();
		await app.open(`${pi.origin}/?capabilities=${capabilities}`);
		await app.wait(`window.__sent.some((m) => m.kind === "ready")`);
		await app.wait(`document.querySelector(".pi-roam-signed-out") !== null`);
		return (await app.evaluate<{ readonly kind: string }[]>("window.__sent")).map(({ kind }) => kind);
	};

	it("signed out, says signedOut before ready to an app naming signIn", async () => {
		assert.deepEqual(await signedOutSays("signIn"), ["hello", "signedOut", "ready"]);
	});

	it("signed out, says ready alone to an app not naming signIn", async () => {
		assert.deepEqual(await signedOutSays("pointer"), ["hello", "ready"]);
	});

	it("signed in, says hello and ready to the app", async () => {
		const page = new AppPage(pi);
		await page.open(areas(DESKTOP.width));
		await page.ready();
		assert.deepEqual(
			(await page.sent()).map(({ kind }) => kind),
			["hello", "ready"],
		);
	});
});
