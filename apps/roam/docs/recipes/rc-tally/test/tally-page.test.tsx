// The tally's page parts in a page of a real browser on a real Pi: the goal's field follows the goal another person sets
// once nothing typed is unsent, writes nothing on a focus and blur alone, and writes a value typed back to the goal while
// the write before is out; the seen mark's hook hands back a refused write's words. Run with
// `node --conditions=source --import @earendil-works/pi-roam/v1/testing/register --test ./test/tally-page.test.tsx`.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type WorkspaceId, withTicks } from "@earendil-works/pi-roam/v1";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import type { TallyId } from "../contract.ts";
import { TallyKind } from "../contract.ts";
import { useMarkSeen } from "../seen.ts";
import { SETTINGS_READ, TallySettings } from "../tally-settings.tsx";

/** The Settings part, held as its host holds it. */
function Settings({ workspace, tally }: { readonly workspace: WorkspaceId; readonly tally: TallyId }) {
	const hold = useThing(TallyKind, workspace, tally, SETTINGS_READ);
	return hold.kind === "ready" ? (
		<TallySettings
			held={hold.held}
			readOnly={false}
			kept={null}
			route={NO_ROUTE}
			thing={tally}
			workspace={workspace}
		/>
	) : null;
}

/** A part's route: none. */
const NO_ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };

/** The goal's field. */
const field = () => document.querySelector<HTMLInputElement>("[data-tally-goal]");

/** The goal writes the page made, by value. */
const setGoals = (page: ComponentPage) =>
	page.calls.log.filter(({ method }) => method === "setGoal").map(({ args }) => (args[0] as { goal: number }).goal);

/** An Editor's page with the Settings part of a tally whose goal is 1. */
async function opened() {
	const page = await componentPage();
	const tally = await page.make(TallyKind);
	const held = withTicks(
		await page.host.get(TallyKind.contract, { workspace: page.team, thing: tally }, context),
		"edit",
	);
	assert.ok(held !== undefined, "an Editor may set the goal");
	await held.setGoal({ goal: 1 }, context);
	page.render(<Settings tally={tally} workspace={page.team} />);
	await waitFor(() => assert.equal(field()?.value, "1"));
	const written = setGoals(page).length;
	return {
		page,
		setGoal: (goal: number) => held.setGoal({ goal }, context),
		typed: () => setGoals(page).slice(written),
	};
}

describe("the goal's field", () => {
	// Round 1 page audit (recipes): an uncontrolled field kept showing 2 after another set 3, and a focus and blur alone
	// wrote the 2 back over it.
	it("follows a goal set elsewhere once nothing typed is unsent, and writes nothing on a blur alone", async () => {
		const { page, setGoal, typed } = await opened();
		await page.user.clear(field()!);
		await page.user.type(field()!, "2");
		await page.user.tab(); // blur: written
		await waitFor(() => assert.deepEqual(typed(), [2]));
		await page.loaded();
		await setGoal(3); // as another person's page would
		await waitFor(() => assert.equal(field()?.value, "3", "the goal as it is now"));
		await page.user.click(field()!);
		await page.user.tab();
		await page.loaded();
		assert.deepEqual(typed(), [2, 3], "a focus and blur alone write nothing");
	});

	// Astra, ERNDL-1793 round 2: typed back to the goal while the write before was out, the revert sent nothing.
	it("writes a value typed back to the goal while the write before is out (a revert)", async () => {
		const { page, typed } = await opened();
		const first = page.calls.hold(TallyKind, "setGoal");
		await page.user.click(field()!);
		await page.user.keyboard("{End}2");
		await page.user.tab();
		await first.made;
		await page.user.click(field()!);
		await page.user.keyboard("{End}{Backspace}");
		await page.user.tab();
		await waitFor(() => assert.deepEqual(typed(), [12, 1], "the revert went, after the first"));
		first.release();
		await page.loaded();
	});
});

/** A component reporting a count seen on `tally` in `workspace`, drawing the hook's error. */
function Seen({ workspace, tally }: { readonly workspace: WorkspaceId; readonly tally: TallyId }) {
	const { onShown, error } = useMarkSeen(workspace, tally);
	return (
		<button data-seen-error={error ?? ""} onClick={() => onShown(5)} type="button">
			seen
		</button>
	);
}

describe("the seen mark", () => {
	// Page audit round 2 (recipes P2): the hook's action error had no way out, so a refused write showed nowhere.
	it("hands back a refused write's words", async () => {
		const page = await componentPage();
		const tally = await page.make(TallyKind);
		// A workspace id longer than the mark's write takes: its schema refuses the call.
		page.render(<Seen tally={tally} workspace={"w".repeat(101) as WorkspaceId} />);
		await page.user.click(await page.screen.findByRole("button", { name: "seen" }));
		await waitFor(() =>
			assert.notEqual(document.querySelector<HTMLElement>("[data-seen-error]")?.dataset.seenError ?? "", ""),
		);
	});
});
