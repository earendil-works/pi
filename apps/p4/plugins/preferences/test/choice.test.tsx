// A preference's choice (`choice.tsx`, `PreferenceChoice`) on page stand-ins at a desktop's width: a pick goes out at
// once, and a later pick doesn't wait for it, also one back to the value shown; the latest pick's refusal alone shows
// under the row: a pick takes the refusal before it away, an earlier pick refused after a later one says nothing, and
// the latest one refused does.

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

/** Each pick's answer, held until the case settles it, by the value picked, in the order they came. */
let picks: Map<Letter, PromiseWithResolvers<void>>;

/** The choice at `a`, each pick held (`picks`). */
async function opened(): Promise<PageStandIns> {
	picks = new Map();
	page = await pageStandIns({ builtIns: ["things", "preferences"], viewport: DESKTOP }, context);
	page.render(
		<RowList>
			<PreferenceChoice
				data={{ "data-test-choice": "" }}
				description={undefined}
				label="Letter"
				onPick={(value: Letter) => {
					const answer = Promise.withResolvers<void>();
					picks.set(value, answer);
					return answer.promise;
				}}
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

/** Picks `value` from the choice's menu, then waits until it went out. */
async function pick(on: PageStandIns, value: Letter): Promise<void> {
	await on.user.click(await present("[data-test-choice]"));
	await on.user.click(await present(`[data-pick-option="${value}"]`));
	await waitFor(() => assert.ok(picks.has(value), `${value} went out`));
}

/** Refuses the pick of `value` with `message`, then waits until the choice drew its answer. */
async function refuse(on: PageStandIns, value: Letter, message: string): Promise<void> {
	on.rendered("PreferenceChoicePart");
	picks.get(value)!.reject(invalid("args", "test: refused", { message }));
	await waitFor(() => assert.ok(on.rendered("PreferenceChoicePart").length > 0, `${value}'s answer drawn`));
}

/** The refusal said under the row, `null` without one. */
const said = () => document.querySelector("[data-error-line]")?.textContent ?? null;

describe("a preference's choice", () => {
	it("says nothing of an earlier pick refused after a later one was saved", async () => {
		const on = await opened();
		await pick(on, "b");
		await pick(on, "c");
		picks.get("c")!.resolve();
		await refuse(on, "b", "B not saved.");
		assert.equal(said(), null);
		assert.deepEqual([...picks.keys()], ["b", "c"], "both picks went out, the later not waiting");
	});

	it("says the latest pick's refusal, whichever answers last", async () => {
		const on = await opened();
		await pick(on, "b");
		await pick(on, "c");
		await refuse(on, "c", "C not saved.");
		await refuse(on, "b", "B not saved.");
		assert.match(said() ?? "", /C not saved\./);
	});

	it("sends a pick back to the value shown while another pick is out", async () => {
		const on = await opened();
		await pick(on, "b");
		await pick(on, "a");
		assert.deepEqual([...picks.keys()], ["b", "a"], "the latest pick, the value shown, went out too");
	});

	it("takes a refusal away as the next pick goes out", async () => {
		const on = await opened();
		await pick(on, "b");
		await refuse(on, "b", "B not saved.");
		assert.match(said() ?? "", /B not saved\./);
		await pick(on, "c");
		await waitFor(() => assert.equal(said(), null, "gone while C is on its way"));
	});
});
