// What a component test's failures look like (`test/component-tests.test.ts` runs this file and reads what it prints).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { Theme } from "@earendil-works/pi-roam/v1/web/chrome";
import { waitFor } from "@testing-library/dom";

function Greeting() {
	return <p data-greeting="">Hello</p>;
}

/** The document's marks a case left for the next. */
const left = () => [document.title, document.cookie, localStorage.length];

describe("a component test", () => {
	it("fails an assertion", async () => {
		const page = await componentPage({ builtIns: [] });
		page.render(<Greeting />);
		await waitFor(() => assert.ok(document.querySelector("[data-greeting]") !== null));
		assert.deepEqual([document.querySelector("[data-greeting]")?.textContent], ["Goodbye"]);
	});

	it("reports an error of its page", async () => {
		const page = await componentPage({ builtIns: [] });
		page.render(<Greeting />);
		console.error("the view said no");
	});

	it("crashes a view", async () => {
		const page = await componentPage({ builtIns: [] });
		const Crashing = () => {
			throw new Error("no such row");
		};
		page.render(<Crashing />);
		await waitFor(() => assert.ok(document.querySelector("[data-never]") !== null));
	});

	it("fails to start", async () => {
		document.title = "left";
		// biome-ignore lint/suspicious/noDocumentCookie: a mark for the next case.
		document.cookie = "left=1; path=/";
		await componentPage({
			builtIns: [],
			address: () => {
				throw new Error("no address");
			},
		});
	});

	it("finds nothing of the case that failed to start", async () => {
		const page = await componentPage({ builtIns: [] });
		assert.deepEqual(left(), ["Component tests", "", 0]);
		assert.equal((await page.things.children(page.pi)).length, 1, "its own Team alone");
	});

	it("hangs", { timeout: 2000 }, async () => {
		const page = await componentPage({ builtIns: [] });
		page.render(<Greeting />);
		await waitFor(() =>
			assert.deepEqual([document.querySelector("[data-greeting]")?.textContent], ["Goodbye"], "the other greeting"),
		);
	});

	it("runs after one that hung", async () => {
		console.log("printed by the page", 1);
		const page = await componentPage({ builtIns: [] });
		page.render(<Greeting />);
		await page.screen.findByText("Hello");
	});

	it("leaves a row nothing takes back", async () => {
		const page = await componentPage({ as: "owner" });
		const theme = await page.host.get(MyPreferences, { key: Theme.name }, context);
		await theme.set({ version: Theme.version, value: "dark" }, context);
		theme.release();
	});

	it("finds no such row", async () => {
		const page = await componentPage({ as: "owner" });
		const theme = await page.host.get(MyPreferences, { key: Theme.name }, context);
		assert.notDeepEqual(theme.current.value.value, "dark");
		theme.release();
	});
});
