// The bridge without Mentions (`web.tsx`), in Chromium (only when asked: `PI_ROAM_BROWSER_TESTS=1` with `CHROMIUM_BIN`), on
// Pi Roam's real server: the handshake's object reads no other plugin's registry, so a Pi without Mentions still
// uncovers an app's window; a drag offers none without Mentions, Mentions' files once it came, none once it went, and
// them again once it is back, through the bridge's own drag reader, the bridge staying the one it started.

import assert from "node:assert/strict";
import { cp, rename } from "node:fs/promises";
import { basename, join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP, within } from "@earendil-works/pi-roam/v1/testing";
import { AppPage, areas } from "./app-page.ts";
import { BUILDS, type TestPi, testPi } from "./test-pi.ts";

/** The checkout's Mentions plugin, which the drag's case copies. */
const MENTIONS = fileURLToPath(new URL("../../mentions/", import.meta.url));

describe("the bridge without Mentions", { skip: BROWSER_SKIP }, () => {
	let pi: TestPi;
	let app: AppPage;

	before(async () => {
		pi = await testPi(context, ["mentions"]);
		app = new AppPage(pi);
	}, BUILDS);

	after(async () => {
		await pi?.close(context);
	});

	it("says hello and ready to the app", async () => {
		await app.open(areas(DESKTOP.width));
		await app.ready();
		assert.deepEqual(
			(await app.sent()).map(({ kind }) => kind),
			["hello", "ready"],
		);
	});
});

describe("a drag's mention files across Mentions coming, going and coming back", { skip: BROWSER_SKIP }, () => {
	// The built-ins without Mentions; a copy of Mentions alone goes into the owner's plugin folder and out of it (the
	// owner's root: a plugin gone from it is no failure), so only that copy builds at an apply.
	let pi: TestPi;
	let app: AppPage;

	before(async () => {
		pi = await testPi(context, ["mentions"]);
		app = new AppPage(pi);
	}, BUILDS);

	after(async () => {
		await pi?.close(context);
	});

	/**
	 * A page expression: a drag of a file mention starting on the page, answering the names of the files the page
	 * offered its app for it (`null`: no offer).
	 */
	const drag = () => {
		// The Pi's workspace, as the suites' page names it (`/w/<pi>/settings`).
		const from = pi.page.split("/")[2];
		return `(() => {
			const before = window.__sent.length;
			const transfer = new DataTransfer();
			transfer.setData("application/x-pi-mentions+json", JSON.stringify({
				origin: location.origin,
				from: ${JSON.stringify(from)},
				mentions: [{ kind: "mention", type: "pi.files.file", subject: { machine: "m1", path: "/home/anna/notes.md" }, label: "notes.md" }],
			}));
			document.body.dispatchEvent(new DragEvent("dragstart", { dataTransfer: transfer, bubbles: true }));
			const offer = window.__sent.slice(before).find((message) => message.kind === "drag");
			return offer === undefined ? null : offer.files.map((file) => file.name);
		})()`;
	};

	/** Where the copy of Mentions waits while it isn't in the owner's plugin folder. */
	const away = () => join(pi.server.dataDir, "mentions-away");

	/** Applies once the watcher saw the owner's plugin folder change (a plugin gone or come). */
	const applied = async () => {
		await until(pi.server.plugins, (state) => state.set, within("the change seen", context));
		await pi.server.apply(context);
	};

	it(
		"offers none without Mentions, the mention's file once it came, none once it went, the file again once back, with one bridge",
		BUILDS,
		async () => {
			await app.open(areas(DESKTOP.width), DESKTOP, { capabilities: ["pointer", "fileDrag"] });
			await app.ready();
			assert.equal(await pi.browser.evaluate(drag()), null);

			// Installed as one of Pi's own plugins (it is named `pi.mentions`), into the root of them.
			await cp(MENTIONS, join(pi.server.shippedRoot, "mentions"), {
				recursive: true,
				filter: (path) => basename(path) !== "test",
			});
			await applied();
			// The page takes the apply's scripts after the apply answered.
			await pi.browser.wait(`${drag()}?.[0] === "notes.md"`);
			await rename(join(pi.server.shippedRoot, "mentions"), away());
			await applied();
			await pi.browser.wait(`${drag()} === null`);
			await rename(away(), join(pi.server.shippedRoot, "mentions"));
			await applied();
			await pi.browser.wait(`${drag()}?.[0] === "notes.md"`);

			const kinds = (await app.sent()).map(({ kind }) => kind);
			assert.equal(kinds.filter((kind) => kind === "hello").length, 1, "one bridge throughout");
			assert.ok(!kinds.includes("bye"));
		},
	);
});
