// The invite page's side of the host bridge (`link-page.ts`, `HELD_BRIDGE`) in Chromium (only when asked:
// `PI_ROAM_BROWSER_TESTS=1` with `CHROMIUM_BIN`), framed by the host-bridge plugin's stand-in for the Radius shell: the
// page says `hello` at once and `ready` only once it shows something (a refusal, the name form), never while it only
// redeems; a redemption that opens a place says `bye` before the place's page says its own `hello`.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, INVITE_PATH } from "@earendil-works/pi-roam/v1";
import {
	BROWSER_SKIP,
	owner as machineOwner,
	Place,
	TEST_PLACES,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { ShellPage } from "../../host-bridge/test/shell-page.ts";
import { BUILDS, type TestPi, testPi } from "../../host-bridge/test/test-pi.ts";

describe("an invite link's page in the Radius shell", { skip: BROWSER_SKIP }, () => {
	let pi: TestPi;
	let shell: ShellPage;

	before(async () => {
		pi = await testPi(context, [], [TEST_PLACES]);
		shell = await ShellPage.start(pi, context);
	}, BUILDS);

	after(async () => {
		await shell?.close();
		await pi?.close(context);
	});

	it("says hello at once and ready only once a refusal shows, to the shell's hello", async () => {
		await shell.openShell(`${INVITE_PATH}#nope.nope`);
		await shell.frameWait(
			`document.getElementById("status")?.textContent === "This link is used up or isn't a valid invite link."`,
		);
		assert.deepEqual(await shell.order(), ["frame hello"], "no ready before the shell's hello");
		await pi.browser.evaluate("__hello()");
		await shell.posted(`m.kind === "ready"`);
		assert.deepEqual(await shell.order(), ["frame hello", "shell hello 1", "frame ready"]);
	});

	/** A several-use link into a new place under Pi, made by the owner. */
	const invite = (name: string) =>
		pi.server.host.root(async (ctx) => {
			const store = await thingsStore(pi.server.host, ctx);
			const by = { kind: "person", person: (await machineOwner(pi.server, ctx)).person } as const;
			const place = await store.makeWorkspace({ kind: Place.name, workspace: store.pi, name, input: {}, by }, ctx);
			return (await store.createInvite({ workspace: place, role: "editor", by }, ctx)).link;
		}, context);

	/** What the frame said, in order, until the place's page said its `hello`. */
	const untilThePlaceGreets = async () => {
		await pi.browser.wait(
			`window.__got.filter(({ from, data }) => from === "frame" && data.message.kind === "hello").length === 2`,
		);
		const frame = (await shell.order()).filter((entry) => entry.startsWith("frame "));
		return frame.slice(0, frame.indexOf("frame hello", 1) + 1);
	};

	it("says no ready while a browser signed in redeems, then bye before the place's page greets", async () => {
		const link = await invite("Family");
		// The redemption answers late, so the shell's `hello` reaches the page while it redeems.
		await shell.withFrameScript(
			"const fetchNow = window.fetch; window.fetch = (...args) => new Promise((done) => setTimeout(done, 500)).then(() => fetchNow(...args));",
			async () => {
				await shell.openShell(`${INVITE_PATH}#${link}`);
				await pi.browser.evaluate("window.__autoHello = true; __hello()");
				assert.deepEqual(await untilThePlaceGreets(), ["frame hello", "frame bye", "frame hello"]);
			},
		);
	});

	// Last: it forgets the browser's sign-in.
	it("is ready with a newcomer's name form, then says bye before the place's page greets", async () => {
		const link = await invite("Club");
		await pi.browser.open(`${pi.origin}/_pi-roam/signed-in`);
		await pi.browser.evaluate("localStorage.clear()");
		await shell.openShell(`${INVITE_PATH}#${link}`);
		await pi.browser.evaluate("window.__autoHello = true; __hello()");
		await shell.frameWait(`!document.getElementById("join").hidden`);
		await shell.posted(`m.kind === "ready"`);
		await shell.inFrame(
			`document.getElementById("name").value = "Leo"; document.querySelector("#join button").click(); true`,
		);
		assert.deepEqual(await untilThePlaceGreets(), ["frame hello", "frame ready", "frame bye", "frame hello"]);
	});
});
