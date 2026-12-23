// Cases that fail in every place a case can have (`test/component-tests.test.ts`): each titled `red …` must be red, each
// `green …` green, whatever ran before, in this page or one opened since, in this order or another. With
// `must-fail-b.tsx` in the same page, which has suites and cases of the same titles.
import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { closePage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { Theme } from "@earendil-works/pi-roam/v1/web/chrome";
import { late, says } from "./late.node.ts";

it("red first", () => assert.fail("first"));

it("red twin", () => assert.fail("the first of two of one title"));
it("green twin", () => {});
it("red twin", () => assert.fail("the second of two of one title"));

describe("a suite", () => {
	/** What `before` set up: in every page the suite runs in. */
	let setUp = 0;
	let around = 0;
	before(async () => {
		setUp += 1;
		await says("the suite is set up");
	});
	beforeEach(() => {
		around += 1;
	});
	afterEach(() => {
		around -= 1;
	});
	after(async () => {
		setUp -= 1;
		await says("the suite is taken down");
	});

	it("skipped before it", { skip: true }, () => assert.fail("runs though skipped"));
	it("green has its hooks", () => assert.deepEqual([setUp, around], [1, 1]));
	it("red has its hooks", () => assert.deepEqual([setUp, around], [0, 0]));

	it("green leaves a row nothing takes back", async () => {
		const page = await componentPage({ as: "owner" });
		const theme = await page.host.get(MyPreferences, { key: Theme.name }, context);
		await theme.set({ version: Theme.version, value: "dark" }, context);
		theme.release();
	});
	it("green has its hooks on a new page", () => assert.deepEqual([setUp, around], [1, 1]));
	it("red on a new page", () => assert.fail("on a new page"));

	it("red hangs", { timeout: 1000 }, () => new Promise(() => {}));
	it("red given up before its page is there", { timeout: 100 }, () => {
		sessionStorage.setItem("given up", "1");
		return new Promise(() => {});
	});
	it("green finds nothing of it", () => assert.equal(sessionStorage.getItem("given up"), null));
	it("red after one that hung", () => assert.fail("after a hang"));
	it("green after one that hung", () => assert.deepEqual([setUp, around], [1, 1]));

	describe("inside", () => {
		it("red in a suite of a suite", () => assert.fail("inside"));
	});
});

describe("before() fails", () => {
	before(() => {
		throw new Error("no set-up");
	});
	it("red without its set-up", () => {});
});

describe("what a case leaves behind", () => {
	it("red by a rejection after its last wait", () => {
		void Promise.resolve().then(() => assert.fail("nobody waits for this"));
	});
	it("red by an error of its page", async () => {
		await componentPage({ builtIns: [] });
		console.error("the view said no");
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
	it("red by a call to the test process under way", async () => {
		await componentPage({ builtIns: [] });
		void late("never waited for");
	});
	it("green with an error it expects", async () => {
		await componentPage({ builtIns: [], expectErrors: "this case's" });
		console.error("expected");
	});
});

describe("a page kept past its case", () => {
	let kept: Awaited<ReturnType<typeof componentPage>>;
	it("green keeps it", async () => {
		kept = await componentPage({ builtIns: [] });
		const mine = await componentPage({ builtIns: [] });
		await assert.rejects(kept.things.children(mine.pi), /the case "green keeps it" has ended/);
		for (const use of [
			() => kept.things.renameWorkspace({ workspace: mine.team, name: "Theirs" }),
			() => kept.setRole("viewer"),
			() => kept.setViewport({ width: 390, height: 844, phone: true }),
			() => kept.user.keyboard("x"),
		])
			await assert.rejects(use, /the case "green keeps it" has ended/);
		assert.equal((await mine.things.children(mine.pi)).find((each) => each.workspace === mine.team)?.name, "Team");
	});
});

it("red last", () => assert.fail("last"));
