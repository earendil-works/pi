// The page's history owner (`src/api/v1/page-history.ts`) on a recorded window (`recorded-window.ts`): an idle owner
// moves at once; a move that leaves an entry waits while a menu is registered and until the page was painted after it
// changed (two frames, the paint pinned frame by frame); moves run in the order asked, a traversal holding the ones
// after it until it committed; a replace runs at once, also with a menu open, and after a pending or started traversal
// (in the order asked, before a pending push); the newest push wins, a menu opening (also again while closing) drops a
// pending push, the person's traversal drops every pending move and closes the menus on screen; a menu's registration
// answers its release even when a callback it caused throws; a push or a replace the browser refuses is dropped and
// reported, at once or at its turn, the moves after it still run; a navigation closes the registered menus and what `onNavigate` registered, before its push;
// one owner per window, gone with it.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { historyOf, PageHistory } from "../src/api/v1/page-history.ts";
import { RecordedWindow, turn } from "./recorded-window.ts";
import { collected } from "./until.ts";

const plain = () => ({});

describe("the page's history moves", () => {
	it("an idle owner pushes and replaces at once", () => {
		const window = new RecordedWindow([{ url: "/a" }]);
		const history = new PageHistory(window);
		history.push("/b", plain);
		history.replace("/c", plain);
		assert.deepEqual(window.urls(), ["/a", "/c"]);
	});

	// Astra, ERNDL-1271 polish round 1: removing the menu's paint wait passed every case; this pins it frame by frame.
	it("a push waits while a menu is on screen, then until a frame without it was painted", () => {
		const window = new RecordedWindow([{ url: "/a" }]);
		const history = new PageHistory(window);
		let open = true;
		const release = history.popup(() => {
			open = false;
		});
		window.paint();
		history.push("/me", plain);
		assert.equal(open, false, "the navigation closed the menu");
		window.paint(4);
		assert.deepEqual(window.urls(), ["/a"], "the menu still closing (registered): nothing moves");
		release();
		window.paint(1);
		assert.deepEqual(window.urls(), ["/a"], "the frame without the menu not painted yet");
		window.paint(1);
		assert.deepEqual(window.urls(), ["/a", "/me"]);
	});

	it("each move changes the page: the next push waits until it was painted", () => {
		const window = new RecordedWindow([{ url: "/a" }]);
		const history = new PageHistory(window);
		history.push("/b", plain);
		history.traverse("e0");
		history.push("/c", plain);
		assert.deepEqual(window.urls(), ["/a", "/b"]);
	});

	it("a traversal holds the moves after it until it committed", async () => {
		const window = new RecordedWindow([{ url: "/a" }, { url: "/sheet" }]);
		const history = new PageHistory(window);
		history.traverse("e0");
		history.push("/child", plain);
		await turn();
		assert.equal(window.url, "/a");
		window.paint();
		assert.deepEqual(window.urls(), ["/a", "/child"], "pushed from the entry the traversal landed on");
	});

	it("a replace runs at once with a menu open, and after a pending traversal, before a pending push", async () => {
		const window = new RecordedWindow([{ url: "/a" }, { url: "/a" }]);
		const history = new PageHistory(window);
		const release = history.popup(() => undefined);
		history.replace("/a?v=1", plain);
		assert.equal(window.url, "/a?v=1", "a replace leaves no entry behind");
		release();
		window.paint();
		history.traverse("e0");
		history.push("/b", plain);
		history.replace("/a?v=2", plain);
		assert.equal(window.url, "/a?v=1", "not on the entry being left");
		window.paint();
		await turn();
		assert.deepEqual(window.urls(), ["/a?v=2", "/a?v=1"], "on the entry landed on, before the push");
		window.paint();
		assert.deepEqual(window.urls(), ["/a?v=2", "/b"]);
	});

	// Astra, ERNDL-1271 polish round 2: two replaces during a close landed backwards.
	it("replaces asked during a traversal run after it in the order asked, pending or started", async () => {
		for (const started of [false, true]) {
			const window = new RecordedWindow([{ url: "/a" }, { url: "/a" }]);
			const history = new PageHistory(window);
			if (!started) history.changed();
			history.traverse("e0");
			history.push("/b", plain);
			history.replace("/a?v=1", plain);
			history.replace("/a?v=2", plain);
			window.paint();
			await turn();
			assert.equal(window.entries[0]!.url, "/a?v=2", started ? "started" : "pending");
			window.paint();
			assert.deepEqual(window.urls(), ["/a?v=2", "/b"]);
		}
	});

	// Astra, ERNDL-1271 polish round 2: a menu reopened during its closing animation kept its pick.
	it("a menu registered again while still registered drops a pending push; the gate stays shut", () => {
		const window = new RecordedWindow([{ url: "/a" }]);
		const history = new PageHistory(window);
		const release = history.popup(() => undefined);
		history.push("/me", plain);
		release();
		const again = history.popup(() => undefined);
		window.paint(4);
		assert.deepEqual(window.urls(), ["/a"], "dropped, and nothing moves while it is registered");
		again();
		window.paint();
		assert.deepEqual(window.urls(), ["/a"]);
	});

	// Astra, ERNDL-1271 polish round 2: an open menu followed the browser's Back onto another page.
	it("the person's traversal closes the menus on screen", () => {
		const window = new RecordedWindow([{ url: "/" }, { url: "/w" }]);
		const history = new PageHistory(window);
		let open = true;
		history.popup(() => {
			open = false;
		});
		window.traverse(-1);
		assert.equal(open, false);
	});

	it("the newest push wins; a menu opening drops a pending push", () => {
		const window = new RecordedWindow([{ url: "/a" }]);
		const history = new PageHistory(window);
		history.changed();
		history.push("/old", plain);
		history.push("/new", plain);
		window.paint();
		assert.deepEqual(window.urls(), ["/a", "/new"]);
		history.push("/me", plain);
		// Astra, ERNDL-1271 polish round 1: the account menu reopened while its pick waited.
		const release = history.popup(() => undefined);
		release();
		window.paint();
		assert.deepEqual(window.urls(), ["/a", "/new"]);
	});

	it("the person's traversal drops every pending move, a push's wait for its paint too", async () => {
		const window = new RecordedWindow([{ url: "/w" }, { url: "/home" }], 0);
		const history = new PageHistory(window);
		history.changed();
		history.push("/me", plain);
		// Astra, ERNDL-1271 polish round 1: Back during a pick's wait pushed `/me` over Home and dropped Forward.
		window.traverse(1);
		window.paint();
		await turn();
		assert.deepEqual([window.urls(), window.url], [["/w", "/home"], "/home"]);
		let after = "";
		history.pushSheet(plain, {
			painted: () => {
				after = "painted";
			},
			dropped: () => {
				after = "dropped";
			},
		});
		window.traverse(-1);
		window.paint();
		assert.equal(after, "dropped", "pushed, then left before it was painted");
	});

	// Astra, ERNDL-1271 polish round 5: a callback thrown during a menu's registration lost the release.
	it("returns a menu's release even when a callback its registration caused throws", async () => {
		const window = new RecordedWindow([{ url: "/a" }]);
		const history = new PageHistory(window);
		const error = console.error;
		console.error = () => undefined;
		try {
			history.changed();
			history.pushSheet(plain, {
				painted: () => undefined,
				dropped: () => {
					throw new Error("a dropped opener failed");
				},
			});
			const release = history.popup(() => undefined);
			release();
			history.push("/done", plain);
			window.paint(4);
			assert.equal(window.url, "/done");
		} finally {
			console.error = error;
		}
	});

	// Opus, ERNDL-1271 polish round 6: a route push refused at its turn stopped the moves after it.
	it("a push the browser refuses is dropped and reported; the moves after it still run", async () => {
		const window = new RecordedWindow([{ url: "/a" }, { url: "/b" }]);
		const history = new PageHistory(window);
		const reported: unknown[] = [];
		const error = console.error;
		console.error = (...args: unknown[]) => reported.push(args[0]);
		const real = window.history.pushState;
		window.history.pushState = () => {
			window.history.pushState = real;
			throw new DOMException(
				"Attempt to use history.pushState() more than 100 times per 10 seconds",
				"SecurityError",
			);
		};
		try {
			history.changed();
			history.push("/refused", plain);
			history.traverse("e0");
			window.paint();
			await turn();
			assert.deepEqual([window.urls(), window.url, reported.length], [["/a", "/b"], "/a", 1]);
		} finally {
			console.error = error;
			window.history.pushState = real;
		}
	});

	// Opus, ERNDL-1271 polish round 7: a replace refused at its turn stopped the queue, its error unhandled.
	it("a replace the browser refuses is dropped and reported, at once or at its turn; the push behind it still runs", async () => {
		const window = new RecordedWindow([{ url: "/a" }, { url: "/b" }]);
		const history = new PageHistory(window);
		const reported: unknown[] = [];
		const error = console.error;
		console.error = (...args: unknown[]) => reported.push(args[0]);
		const unhandled: unknown[] = [];
		const onUnhandled = (rejection: unknown) => unhandled.push(rejection);
		process.on("unhandledRejection", onUnhandled);
		const real = window.history.replaceState;
		const refusing = () => {
			window.history.replaceState = () => {
				window.history.replaceState = real;
				throw new DOMException(
					"Attempt to use history.replaceState() more than 100 times per 10 seconds",
					"SecurityError",
				);
			};
		};
		try {
			refusing();
			history.replace("/b?refused", plain);
			refusing();
			history.traverse("e0");
			history.replace("/a?v=1", plain);
			history.push("/c", plain);
			for (let round = 0; round < 3; round++) {
				window.paint(4);
				await turn();
			}
			assert.deepEqual([window.urls(), reported.length, unhandled.length], [["/a", "/c"], 2, 0]);
		} finally {
			console.error = error;
			process.off("unhandledRejection", onUnhandled);
			window.history.replaceState = real;
		}
	});

	it("a navigation closes what onNavigate registered first, then pushes", () => {
		const window = new RecordedWindow([{ url: "/a" }]);
		const history = new PageHistory(window);
		const order: string[] = [];
		history.onNavigate(() => {
			order.push("closed");
			history.traverse("e0");
		});
		history.push("/b", () => {
			order.push("pushed");
			return {};
		});
		assert.deepEqual(order, ["closed", "pushed"]);
	});
});

describe("each window's history owner", () => {
	it("is one per window, and goes with its window", async () => {
		let window: RecordedWindow | undefined = new RecordedWindow([{ url: "/a" }]);
		assert.equal(historyOf(window), historyOf(window));
		const refs = [new WeakRef(window), new WeakRef(historyOf(window))];
		window = undefined;
		assert.ok(await collected(refs), "the owner outlives its window");
	});
});
