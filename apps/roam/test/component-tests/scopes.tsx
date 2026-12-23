// What of a case reaches no other (`test/component-tests.test.ts`): work it left in the test process, what its origin
// stores, files on the server; an error of the server while it ran is its failure.
// And a press reaches what it is meant for, or fails its case.
import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { ask, leaveBehind, leaveFiles, port, serverError } from "./late.node.ts";

it("green leaves work in the test process", async () => {
	await leaveBehind();
});
it("green finds that work refused its server", async () => {
	assert.equal(await ask(), 'caseServer: the case "green leaves work in the test process" has ended');
});

it("green leaves what an origin stores", async () => {
	await componentPage({ builtIns: [], address: "/inner/view" });
	// biome-ignore lint/suspicious/noDocumentCookie: the plain cookies a view may leave
	document.cookie = "left=1; path=/";
	// biome-ignore lint/suspicious/noDocumentCookie: as above, one of a path (the page was loaded below it)
	document.cookie = "leftBelow=1; path=/_pi-roam";
	assert.deepEqual(document.cookie.split("; ").sort(), ["left=1", "leftBelow=1"]);
	await caches.open("left");
	localStorage.setItem("left", "1");
	await new Promise<void>((resolve) => {
		const opening = indexedDB.open("left");
		opening.onsuccess = () => {
			opening.result.close();
			resolve();
		};
	});
});
it("green finds none of it", async () => {
	await componentPage({ builtIns: [], address: "/inner/view" });
	assert.deepEqual(
		[document.cookie, await caches.keys(), localStorage.length, (await indexedDB.databases()).length],
		["", [], 0, 0],
	);
});

let left = 0;
it("green leaves files on the server", async () => {
	left = await leaveFiles();
	sessionStorage.setItem("port", String(left));
});
it("green gets another server", async () => {
	assert.notEqual(await port(), left);
});

it("red by an error of the server", async () => {
	await serverError();
});
it("green after it", () => {});

it("green presses what slides in where it comes to rest", async () => {
	const page = await componentPage({ builtIns: [] });
	const button = document.body.appendChild(document.createElement("button"));
	const slide = button.animate([{ transform: "translateX(600px)" }, { transform: "none" }], {
		duration: 400,
		easing: "steps(4)",
	});
	const pressed: string[] = [];
	button.addEventListener("click", () => pressed.push(slide.playState));
	await page.user.click(button);
	button.remove();
	assert.deepEqual(pressed, ["finished"]);
});
it("red by a press that lands elsewhere", async () => {
	const page = await componentPage({ builtIns: [] });
	const button = document.body.appendChild(document.createElement("button"));
	// Away as the press comes: at the first sign of the mouse.
	window.addEventListener("pointermove", () => button.style.setProperty("translate", "500px 300px"), { once: true });
	try {
		await page.user.click(button);
	} finally {
		button.remove();
	}
});
