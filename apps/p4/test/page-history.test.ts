// The page's history owner (`src/api/v1/web/page-history.ts`) on a recorded window (`RecordedWindow`): an idle owner
// moves at once; a traversal holds the moves asked after it until it committed, then they are made in the order asked;
// a replace asked during a traversal lands on the entry it goes to, after the replaces asked before it and ahead of a
// waiting push, also behind a second traversal waiting; two pushes during a traversal are both made; the person's
// traversal drops every waiting move, a stack's push told it was not made; a stack's push is told it was made once its
// operation ended, never earlier; a replace whose state reads nothing writes nothing; a write the browser refuses is
// reported, its asker told it was not made, nothing thrown; a navigation lets what `onNavigate` registered leave the
// sheets first, and is made as the step it answers (a push, or a replace of the stack's entry); a way back (`backTo`,
// the modal route's close) lets the sheets leave first, then traverses to the entry below where it is at the address
// asked, so Forward comes back, else replaces in place, never off the site, decided on the entry the page is at when it
// is made, nothing where it decides none; the owner never traverses to another document's entry (one from before a
// reload): a way back and a replace repeating that entry replace in place, no load; a replace's address made from the
// entry it is made on reads the entry a traversal on its way lands on, and its state is told that address; one owner
// per window, gone with it.

import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { RecordedWindow, turn } from "../src/api/v1/testing/page/recorded-window.ts";
import { historyOf, PageHistory, type Replacement, TRAVERSAL_WAIT } from "../src/api/v1/web/page-history.ts";
import { pageOf } from "../src/api/v1/web/route.ts";
import { collected } from "./until.ts";

const plain = () => ({});

/** A replace to `url`, its state `{}`. */
const to =
	(url: string): Replacement =>
	() => ({ url, state: {} });

/** A way back to the page under the modal route at the entry it is made on, its state `{}`. */
const toPage: Replacement = (here) => ({ url: pageOf(here), state: {} });

/** Makes the window's next `pushState` or `replaceState` throw as a browser refusing it does (WebKit, 100 in 10 s). */
function refusingOnce(window: RecordedWindow, call: "pushState" | "replaceState"): void {
	const real = window.history[call];
	window.history[call] = () => {
		window.history[call] = real;
		throw new DOMException(`Attempt to use history.${call}() more than 100 times per 10 seconds`, "SecurityError");
	};
}

/** Runs `fn` with `console.error` collected (the owner's reports), restored however it ends. */
async function reporting(fn: (reported: unknown[]) => Promise<void> | void): Promise<void> {
	const reported: unknown[] = [];
	const error = console.error;
	console.error = (...args: unknown[]) => reported.push(args[0]);
	try {
		await fn(reported);
	} finally {
		console.error = error;
	}
}

describe("the page's history moves", () => {
	it("an idle owner pushes and replaces at once", () => {
		const window = new RecordedWindow([{ url: "/a" }]);
		const history = new PageHistory(window);
		history.push("/b", plain);
		assert.deepEqual(window.urls(), ["/a", "/b"], "pushed at once");
		history.replace(to("/c"));
		assert.deepEqual(window.urls(), ["/a", "/c"], "replaced at once");
		assert.deepEqual(window.calls, ["pushState", "replaceState"]);
	});

	it("a traversal holds the moves after it until it committed", async () => {
		const window = new RecordedWindow([{ url: "/a" }, { url: "/sheet" }]);
		const history = new PageHistory(window);
		history.traverse("e0");
		history.push("/child", plain);
		assert.deepEqual([window.urls(), window.url], [["/a", "/sheet"], "/sheet"], "not before the traversal landed");
		await turn();
		assert.deepEqual(window.urls(), ["/a", "/child"], "pushed from the entry the traversal landed on");
	});

	// Cristina, iOS Safari: after a sheet's close, ☰ and every link of the phone's bar did nothing.
	it("a traversal the browser never answers holds the moves after it for a while, not for good", () => {
		const window = new RecordedWindow([{ url: "/a" }, { url: "/sheet" }]);
		const pending = new Promise<never>(() => undefined);
		window.navigation.traverseTo = () => ({ committed: pending, finished: pending });
		const history = new PageHistory(window);
		mock.timers.enable({ apis: ["setTimeout"] });
		try {
			history.traverse("e0");
			let made = false;
			history.pushStack(plain, {
				made: () => {
					made = true;
				},
				notMade: () => undefined,
			});
			mock.timers.tick(TRAVERSAL_WAIT - 1);
			assert.equal(made, false, "held while the traversal may still commit");
			mock.timers.tick(1);
			assert.equal(made, true, "made once the wait is over");
		} finally {
			mock.timers.reset();
		}
	});

	it("a traversal to an entry the page no longer has holds nothing", () => {
		const window = new RecordedWindow([{ url: "/a" }, { url: "/sheet" }]);
		const history = new PageHistory(window);
		history.traverse("gone");
		history.push("/b", plain);
		assert.deepEqual(window.calls, ["pushState"], "no traversal asked, the push made at once");
	});

	// Astra, ERNDL-1271 polish round 2: two replaces during a close landed backwards.
	it("replaces asked during a traversal land on its entry in the order asked, ahead of a waiting push", async () => {
		for (const waiting of [false, true]) {
			// With `waiting`, the traversal to e0 waits behind one to e1 on its way.
			const window = new RecordedWindow([{ url: "/a" }, { url: "/a" }, { url: "/a" }]);
			const history = new PageHistory(window);
			if (waiting) history.traverse("e1");
			history.traverse("e0");
			history.push("/b", plain);
			history.replace(to("/a?v=1"));
			history.replace(to("/a?v=2"));
			for (let round = 0; round < 3; round++) await turn();
			assert.equal(window.entries[0]!.url, "/a?v=2", waiting ? "waiting" : "on its way");
			assert.deepEqual(window.urls(), ["/a?v=2", "/b"]);
		}
	});

	it("two pushes during a traversal are both made, in the order asked", async () => {
		const window = new RecordedWindow([{ url: "/a" }, { url: "/a" }]);
		const history = new PageHistory(window);
		history.traverse("e0");
		history.push("/first", plain);
		history.push("/second", plain);
		await turn();
		assert.deepEqual(window.urls(), ["/a", "/first", "/second"]);
	});

	// Astra, ERNDL-1271 polish round 1: Back during a wait pushed `/me` over Home and dropped Forward.
	it("the person's traversal drops every waiting move, a stack's push told it was not made", async () => {
		const window = new RecordedWindow([{ url: "/w" }, { url: "/home" }, { url: "/sheet" }]);
		const history = new PageHistory(window);
		let dropped = 0;
		history.traverse("e1");
		history.push("/me", plain);
		history.replace(to("/home?v=1"));
		history.pushStack(plain, {
			made: () => undefined,
			notMade: () => {
				dropped += 1;
			},
		});
		window.traverse(-2);
		for (let round = 0; round < 3; round++) await turn();
		assert.deepEqual([window.urls(), window.url, dropped], [["/w", "/home", "/sheet"], "/w", 1]);
	});

	// Astra, ERNDL-1271 follow-up round 2: a sheet showed on a landing that was not its push.
	it("tells a stack's push it was made once its operation ended, from the write itself", () => {
		const window = new RecordedWindow([{ url: "/a" }]);
		const history = new PageHistory(window);
		const seen: string[] = [];
		history.operation(() => {
			history.pushStack(plain, { made: () => seen.push("made"), notMade: () => seen.push("not made") });
			seen.push(`written: ${window.entries.length}`);
		});
		assert.deepEqual(seen, ["written: 2", "made"]);
	});

	it("a replace whose state reads nothing to write writes nothing", () => {
		const window = new RecordedWindow([{ url: "/a" }]);
		const history = new PageHistory(window);
		history.replace(() => undefined);
		assert.deepEqual(window.calls, [], "no write");
	});

	// Mario, ERNDL-1271: a write the browser refuses is reported, nothing more (only the owner touches navigation).
	it("a write the browser refuses is reported, its asker told it was not made; nothing is thrown", async () => {
		await reporting((reported) => {
			const window = new RecordedWindow([{ url: "/a" }]);
			const history = new PageHistory(window);
			refusingOnce(window, "pushState");
			const seen: string[] = [];
			history.pushStack(plain, { made: () => seen.push("made"), notMade: () => seen.push("not made") });
			assert.deepEqual([seen, reported.length, window.urls()], [["not made"], 1, ["/a"]]);
		});
	});

	it("a navigation lets the sheets leave first, then is made as the step they answer", () => {
		for (const step of ["push", "replace"] as const) {
			const window = new RecordedWindow([{ url: "/a" }, { url: "/a" }]);
			const history = new PageHistory(window);
			const order: string[] = [];
			history.onNavigate(() => {
				order.push("left");
				return step;
			});
			history.push("/b", () => {
				order.push("made");
				return {};
			});
			assert.deepEqual(
				[order, window.urls(), window.calls],
				[
					["left", "made"],
					step === "push" ? ["/a", "/a", "/b"] : ["/a", "/b"],
					[step === "push" ? "pushState" : "replaceState"],
				],
			);
		}
	});
});

describe("no two entries in a row show one address", () => {
	it("a navigation to where the page is makes no entry: it renews the current one in place", () => {
		const window = new RecordedWindow([{ url: "/a" }, { url: "/w/s?app=x" }]);
		const history = new PageHistory(window);
		history.push("/w/s?app=x", () => ({ key: "new" }));
		assert.deepEqual([window.urls(), window.calls], [["/a", "/w/s?app=x"], ["replaceState"]]);
		assert.deepEqual(window.entries[1]!.state, { key: "new" }, "the navigation's state: a new screen");
		history.push("/w/s?app=y", plain);
		assert.deepEqual(window.urls(), ["/a", "/w/s?app=x", "/w/s?app=y"], "another query is another address");
	});

	// Page audit round 2 (base-web P6): `[A, A+stack]`, the stack closing, a navigation to A before the close landed was
	// pushed on A once it landed: `[A, A]`, and the next Back showed A again.
	it("a navigation asked during a traversal to where it lands renews that entry; one elsewhere is pushed", async () => {
		const window = new RecordedWindow([{ url: "/a" }, { url: "/a" }]);
		const history = new PageHistory(window);
		history.traverse("e0");
		history.push("/a", () => ({ key: "new" }));
		await turn();
		// The stack's entry stays ahead, for Forward (the sheets pass it); no entry is pushed over A.
		assert.deepEqual(
			[window.urls(), window.index, window.calls],
			[["/a", "/a"], 0, ["traverseTo e0", "replaceState"]],
			"renewed in place, no entry pushed",
		);
		assert.deepEqual(window.entries[0]!.state, { key: "new" }, "the navigation's state: a new screen");
		history.traverse("e0");
		history.push("/b", plain);
		await turn();
		assert.deepEqual(window.urls(), ["/a", "/b"]);
	});

	it("a replace that repeats the entry below is made, then the page goes back to that entry", async () => {
		const window = new RecordedWindow([{ url: "/w/s" }, { url: "/w/s/-/~side/files" }]);
		const history = new PageHistory(window);
		history.replace(to("/w/s"));
		assert.deepEqual([window.url, window.index], ["/w/s", 1], "replaced at once");
		await turn();
		assert.deepEqual(
			[window.index, window.calls],
			[0, ["replaceState", "traverseTo e0"]],
			"then back to the entry below",
		);
	});

	it("a replace keeping its address (a stack of sheets' entry over its base) or giving another one moves nothing more", async () => {
		const window = new RecordedWindow([{ url: "/a" }, { url: "/a" }]);
		const history = new PageHistory(window);
		history.replace(to("/a"));
		history.replace(to("/b"));
		await turn();
		assert.deepEqual(
			[window.urls(), window.index, window.calls],
			[["/a", "/b"], 1, ["replaceState", "replaceState"]],
		);
	});
});

describe("a way back (the modal route's close)", () => {
	it("traverses to the entry below where it is at the address asked, so Forward comes back", async () => {
		const window = new RecordedWindow([{ url: "/a" }, { url: "/a?modal=x.y" }]);
		const history = new PageHistory(window);
		history.backTo(toPage);
		await turn();
		assert.deepEqual([window.index, window.calls], [0, ["traverseTo e0"]], "back, nothing written");
		window.traverse(1);
		assert.equal(window.url, "/a?modal=x.y", "Forward comes back to the entry left");
	});

	it("replaces in place where the entry below is another address, or there is none: never off the site", () => {
		for (const entries of [[{ url: "/b" }, { url: "/a?modal=x.y" }], [{ url: "/a?modal=x.y" }]]) {
			const window = new RecordedWindow(entries);
			const history = new PageHistory(window);
			history.backTo((here, state) => ({ url: pageOf(here), state: { state, url: pageOf(here) } }));
			assert.deepEqual(
				[window.url, window.calls, window.entries.at(-1)!.state],
				["/a", ["replaceState"], { state: null, url: "/a" }],
				entries.map(({ url }) => url).join(" "),
			);
		}
	});

	it("is decided on the entry the page is at when it is made, after a traversal on its way", async () => {
		const window = new RecordedWindow([{ url: "/a" }, { url: "/a?modal=x.y" }, { url: "/a?modal=x.y" }]);
		const history = new PageHistory(window);
		history.traverse("e1");
		history.backTo(toPage);
		for (let round = 0; round < 2; round++) await turn();
		assert.deepEqual([window.index, window.calls], [0, ["traverseTo e1", "traverseTo e0"]]);
	});

	it("moves nothing where it decides no way back", () => {
		const window = new RecordedWindow([{ url: "/a" }, { url: "/a?modal=x.y" }]);
		new PageHistory(window).backTo(() => undefined);
		assert.deepEqual([window.index, window.calls], [1, []]);
	});

	// Review round 2 (A, lower priority): a link to the page under the modal route from an open sheet left Back reopening
	// it.
	it("lets the sheets leave first, as a navigation to where the page is", () => {
		const window = new RecordedWindow([{ url: "/a" }, { url: "/a?modal=x.y" }]);
		const history = new PageHistory(window);
		const told: boolean[] = [];
		history.onNavigate((here) => {
			told.push(here);
			return "stay";
		});
		history.backTo(toPage);
		assert.deepEqual(told, [true], "told it goes where the page is");
	});
});

// Review round 2 (A.4): Close after a reload traversed to the entry from before it, loading the page anew.
describe("an entry of another document (one from before a reload)", () => {
	it("a way back never traverses there: it replaces in place", async () => {
		const window = new RecordedWindow([{ url: "/a", sameDocument: false }, { url: "/a?modal=x.y" }]);
		const history = new PageHistory(window);
		history.backTo(toPage);
		await turn();
		assert.deepEqual([window.urls(), window.index, window.calls], [["/a", "/a"], 1, ["replaceState"]]);
	});

	it("a replace repeating it makes no traversal", async () => {
		const window = new RecordedWindow([{ url: "/w/s", sameDocument: false }, { url: "/w/s/-/~side/files" }]);
		const history = new PageHistory(window);
		history.replace(to("/w/s"));
		await turn();
		assert.deepEqual([window.index, window.calls], [1, ["replaceState"]]);
	});
});

describe("a replace's address made from the entry it is made on", () => {
	it("reads the entry a traversal on its way lands on, and its state is told the address", async () => {
		const window = new RecordedWindow([{ url: "/a" }, { url: "/a?modal=x.y" }]);
		const history = new PageHistory(window);
		const told: (string | undefined)[] = [];
		history.backTo(toPage);
		// A correction asked while the close is on its way: made on the entry it lands on, so it brings no modal route back.
		history.replace((here) => {
			const url = `${pageOf(here)}${pageOf(here).includes("?") ? "&" : "?"}app=z.app`;
			told.push(url);
			return { url, state: {} };
		});
		await turn();
		assert.deepEqual([window.urls(), window.index, told], [["/a?app=z.app", "/a?modal=x.y"], 0, ["/a?app=z.app"]]);
	});

	it("keeps the entry's own address where it makes it so", () => {
		const window = new RecordedWindow([{ url: "/a" }]);
		const history = new PageHistory(window);
		history.replace((here) => ({ url: here, state: { kept: true } }));
		assert.deepEqual([window.url, window.entries[0]!.state], ["/a", { kept: true }]);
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
