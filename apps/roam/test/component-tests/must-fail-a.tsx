// Cases that fail in every place a case can have (`test/component-tests.test.ts`): each titled `red …` must be red, each
// `green …` green, whatever ran before and in whatever order. With `must-fail-b.tsx` in the same run, which has suites
// and cases of the same titles.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { closePage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { Theme } from "@earendil-works/pi-roam/v1/web/chrome";
import { waitFor } from "@testing-library/dom";
import { late } from "./late.node.ts";

/** A member of a workspace read and never used: its page warns of that. */
const INFO = ["info"] as const;

it("red first", () => assert.fail("first"));

it("red twin", () => assert.fail("the first of two of one title"));
it("green twin", () => {});
it("red twin", () => assert.fail("the second of two of one title"));

/** What this file counts in its own memory: each case's page has it anew. */
let cases = 0;

describe("a suite", () => {
	let around = 0;
	beforeEach(() => {
		cases += 1;
		around += 1;
	});
	afterEach(() => {
		around -= 1;
	});

	it("skipped before it", { skip: true }, () => assert.fail("runs though skipped"));
	it.skip("skipped too", () => assert.fail("runs though skipped"));
	it("green has its hooks", () => assert.deepEqual([cases, around], [1, 1]));
	it("red has its hooks", () => assert.deepEqual([cases, around], [0, 0]));

	it("green leaves a row nothing takes back", async () => {
		const page = await componentPage({ as: "owner" });
		const theme = await page.host.get(MyPreferences, { key: Theme.name }, context);
		await theme.set({ version: Theme.version, value: "dark" }, context);
		theme.release();
	});
	it("green has its hooks on a new server", () => assert.deepEqual([cases, around], [1, 1]));
	it("red on a new server", () => assert.fail("on a new server"));

	it("red hangs", { timeout: 300 }, () => new Promise(() => {}));
	it("red after one that hung", () => assert.fail("after a hang"));
	it("green after one that hung", () => assert.deepEqual([cases, around], [1, 1]));

	describe("inside", () => {
		it("red in a suite of a suite", () => assert.fail("inside"));
	});
});

describe("a hook that fails", () => {
	describe("before", () => {
		beforeEach(() => {
			throw new Error("no set-up");
		});
		it("red without its set-up", () => {});
	});
	describe("after", () => {
		afterEach(() => {
			console.error("said by the hook");
		});
		it("red by what its hook reports", () => {});
	});
	describe("after, late", () => {
		afterEach(() => {
			void Promise.resolve().then(() => assert.fail("nobody waits for the hook's"));
		});
		it("red by what its hook leaves", () => {});
	});
});

describe("what a hook leaves under way", () => {
	describe("afterEach", () => {
		afterEach(() => {
			void waitFor(() => assert.fail("never"));
		});
		it("red by its suite's hook", () => {});
	});
	it("red as its signal aborts", (t) => {
		t.signal.addEventListener("abort", () => {
			void waitFor(() => assert.fail("never"));
		});
	});
	it("red by a hook in its hook", (t) => {
		t.after(() => t.after(() => assert.fail("the inner one")));
	});
	it("red by a hook with a callback", (t) => {
		t.after(((_context: unknown, _done: () => void) => {}) as () => void);
	});
	it("green with hooks in their order", (t) => {
		const ran: number[] = [];
		t.after(() => ran.push(1));
		t.after(() => assert.deepEqual(ran, [1]));
	});
	it("red by its own", (t) => {
		t.after(() => {
			void waitFor(() => assert.fail("never"));
		});
	});
});

describe("what a case leaves under way", () => {
	it("red by a rejection after its last wait", () => {
		void Promise.resolve().then(() => assert.fail("nobody waits for this"));
	});
	it("red by a rejection in a while", () => {
		void new Promise((_resolve, reject) => setTimeout(() => reject(new Error("late")), 80));
	});
	it("red by an interval", () => {
		setInterval(() => {}, 1000);
	});
	it("red by a frame to come", () => {
		requestAnimationFrame(() => assert.fail("in the next frame"));
	});
	it("red by an idle moment to come", () => {
		requestIdleCallback(() => assert.fail("in an idle moment"));
	});
	it("red by keys still going out", async () => {
		const page = await componentPage({ builtIns: [] });
		void page.user.keyboard("x".repeat(16_000));
	});
	it("green gets none of them", async () => {
		const field = document.body.appendChild(document.createElement("input"));
		field.focus();
		await new Promise((resolve) => setTimeout(resolve, 200));
		assert.equal(field.value, "");
	});
	it("red hangs with keys going out", { timeout: 1300 }, async () => {
		const page = await componentPage({ builtIns: [] });
		await page.user.keyboard("x".repeat(24_000));
	});
	it("green after a hang gets none of them", async () => {
		const field = document.body.appendChild(document.createElement("input"));
		field.focus();
		await new Promise((resolve) => setTimeout(resolve, 200));
		assert.equal(field.value, "");
	});
	it("green leaves a tab open", async () => {
		const page = await componentPage({ builtIns: [] });
		const open = document.body.appendChild(document.createElement("button"));
		open.textContent = "Open";
		let tab: Window | null = null;
		open.onclick = () => {
			tab = window.open("about:blank", "tab");
		};
		await page.user.click(open);
		(tab as unknown as { eval(code: string): void }).eval(
			"window.addEventListener('storage', ({ key }) => { if (key === 'said') localStorage.setItem('heard', '') })",
		);
	});
	it("green hears nothing of that tab", async () => {
		localStorage.setItem("said", "");
		await new Promise((resolve) => setTimeout(resolve, 150));
		assert.equal(localStorage.getItem("heard"), null);
	});
	it("red by a call made as it ends", () => {
		void scheduler.postTask(() => late("after its end"), { priority: "user-blocking" });
	});
	it("red by a call the test process hasn't heard of yet", () => {
		// A page's calls and its report travel apart: this one never arrives, as one overtaken by the report.
		globalThis.__piCall = () => {};
		void scheduler.postTask(() => late("overtaken"), { priority: "user-blocking" });
	});
	it("red by a call made after its report", () => {
		// The harness's last look at the page: by then the report is made.
		const { __piTests: harness } = globalThis as unknown as { readonly __piTests: { leftBehind(): unknown } };
		const { leftBehind } = harness;
		harness.leftBehind = () => {
			void late("after its report");
			return leftBehind();
		};
	});
	it("green with a timer cleared", () => {
		clearTimeout(setTimeout(() => {}, 1000));
	});
	it("red by a wait for what never comes", async () => {
		await componentPage({ builtIns: [] });
		void waitFor(() => assert.fail("never"));
	});
	it("red by a query for what another case draws", async () => {
		const page = await componentPage({ builtIns: [] });
		void page.screen.findByText("only in the next").then(() => assert.fail("found the other's"));
	});
	it("green draws it", async () => {
		const page = await componentPage({ builtIns: [] });
		page.render(<p>only in the next</p>);
		await page.screen.findByText("only in the next");
	});
	it("red by a press nobody waits for", async () => {
		const page = await componentPage({ builtIns: [] });
		void page.user.click(document.body);
	});
	it("red with the mouse held", async () => {
		const page = await componentPage({ builtIns: [] });
		await page.user.mouse.move({ x: 10, y: 10 });
		await page.user.mouse.down();
	});
	it("green with the mouse released", async () => {
		const page = await componentPage({ builtIns: [] });
		await page.user.mouse.move({ x: 10, y: 10 });
		await page.user.mouse.down("right");
		await page.user.mouse.up();
	});
	it("red with a key held", async () => {
		const page = await componentPage({ builtIns: [] });
		await page.user.keyboard("{Shift>}");
	});
	it("green after a case that left a key held", async () => {
		const page = await componentPage({ builtIns: [] });
		const pressed = new Promise<boolean>((resolve) =>
			document.addEventListener("click", ({ shiftKey }) => resolve(shiftKey), { once: true }),
		);
		await page.user.click(document.documentElement);
		assert.equal(await pressed, false);
	});
	it("red by a call to the test process", async () => {
		await componentPage({ builtIns: [] });
		void late("never waited for");
	});
	it("red by an error of its page", async () => {
		await componentPage({ builtIns: [] });
		console.error("the view said no");
	});
	it("red by what its page warns of", async () => {
		const page = await componentPage({ builtIns: [] });
		function Unused() {
			return <p>{useWorkspace(page.team, INFO).kind}</p>;
		}
		page.render(<Unused />);
		await page.screen.findByText("ready");
	});
	it("red by an error after its page closed", async () => {
		await componentPage({ builtIns: [] });
		await closePage();
		console.error("too late");
	});
	it("red by an assertion though errors are expected", async () => {
		await componentPage({ builtIns: [], expectErrors: "this case's" });
		console.error("expected");
		void Promise.resolve().then(() => assert.fail("no expected error"));
	});
	it("red by a second page, whatever either expects", async () => {
		await componentPage({ builtIns: [] });
		await closePage();
		await componentPage({ builtIns: [], expectErrors: "the second's alone" });
	});
	it("green with an error it expects", async () => {
		await componentPage({ builtIns: [], expectErrors: "this case's" });
		console.error("expected");
	});
});

describe("a call refused or held", () => {
	const theme = async (page: Awaited<ReturnType<typeof componentPage>>) =>
		page.host.get(MyPreferences, { key: Theme.name }, context);

	it("green refused before the page makes it", async () => {
		const page = await componentPage({ as: "owner", builtIns: [] });
		const mine = await theme(page);
		page.calls.refuse(MyPreferences, "set", new Error("not now"));
		await new Promise((resolve) => setTimeout(resolve, 30));
		await assert.rejects(mine.set({ version: Theme.version, value: "dark" }, context), /not now/);
		mine.release();
	});
	it("red refused and never made", async () => {
		const page = await componentPage({ builtIns: [] });
		page.calls.refuse(MyPreferences, "set", new Error("not now"));
	});
	it("red held and never made", async () => {
		const page = await componentPage({ builtIns: [] });
		page.calls.hold(MyPreferences, "set");
	});
});

describe("a limit of its own", () => {
	it("green within it, past its half", { timeout: 1500 }, async () => {
		await new Promise((resolve) => setTimeout(resolve, 800));
	});
	it("red over it", { timeout: 300 }, async () => {
		await new Promise((resolve) => setTimeout(resolve, 700));
	});
});

it("red last", () => assert.fail("last"));
