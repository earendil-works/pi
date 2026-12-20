// A preference's choice (`choice.tsx`, `PreferenceChoice`) on page stand-ins at a desktop's width: a pick goes out at
// once, and a later pick doesn't wait for it; the latest pick's refusal alone shows under the row, so an earlier pick
// refused after a later one was saved says nothing, and the latest one refused does.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, invalid } from "@earendil-works/p4/v1";
import { DESKTOP } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { RowList } from "@earendil-works/p4/v1/web";
import { PreferenceChoice } from "@earendil-works/p4/v1/web/preferences";
import { waitFor } from "@testing-library/dom";

/** The choice's values. */
type Letter = "a" | "b" | "c";

const OPTIONS: readonly { readonly value: Letter; readonly label: string }[] = [
	{ value: "a", label: "A" },
	{ value: "b", label: "B" },
	{ value: "c", label: "C" },
];

/** The value the choice shows: none of the picks changes it. */
const START: Letter = "a";

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

/** The choice at `a`, its picks answered by `answer` in the order they come. */
async function opened(answer: (value: string) => Promise<void>): Promise<PageStandIns> {
	page = await pageStandIns({ builtIns: ["things", "preferences"], viewport: DESKTOP }, context);
	page.render(
		<RowList>
			<PreferenceChoice
				data={{ "data-test-choice": "" }}
				description={undefined}
				label="Letter"
				onPick={(value: Letter) => answer(value)}
				options={OPTIONS}
				value={START}
			/>
		</RowList>,
	);
	return page;
}

/** The element `selector` names, once it is there. */
const present = (selector: string) =>
	waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, selector);
		return found;
	});

/** Picks `value` from the choice's menu, then waits until the menu closed. */
async function pick(on: PageStandIns, value: string): Promise<void> {
	await on.user.click(await present("[data-test-choice]"));
	await on.user.click(await present(`[data-pick-option="${value}"]`));
	await waitFor(() => assert.ok(document.querySelector("[data-pick-option]") === null, "the menu closed"));
}

/** A refusal of a pick, in the preference's words. */
const REFUSED = () => invalid("args", "test: refused", { message: "Not saved." });

describe("a preference's choice", () => {
	it("says nothing of an earlier pick refused after a later one was saved", async () => {
		const first = Promise.withResolvers<void>();
		const answers = [first.promise, Promise.resolve()];
		const on = await opened(() => answers.shift()!);
		await pick(on, "b");
		await pick(on, "c");
		first.reject(REFUSED());
		await new Promise((settled) => setTimeout(settled, 50));
		assert.ok(document.querySelector("[data-error-line]") === null, "no refusal said");
		assert.deepEqual(on.errors, []);
	});

	it("says the latest pick's refusal under the row", async () => {
		const picked: string[] = [];
		const on = await opened(async (value) => {
			picked.push(value);
			throw REFUSED();
		});
		await pick(on, "b");
		await waitFor(() => assert.deepEqual(picked, ["b"], "picked"));
		await waitFor(() => assert.ok(document.querySelector("[data-error-line]") !== null, "the refusal said"));
		assert.deepEqual(on.errors, []);
	});
});
