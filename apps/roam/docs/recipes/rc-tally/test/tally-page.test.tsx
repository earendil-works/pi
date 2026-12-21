// The tally's page parts on page stand-ins: the goal's field follows the goal another person sets once nothing typed is
// unsent, writes nothing on a focus and blur alone, and writes a value typed back to the goal while the write before is
// out; the seen mark's hook hands back a refused write's words. Run
// with `node --conditions=source --import @earendil-works/pi-roam/v1/testing/page --test ./test/tally-page.test.tsx`.
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { useThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import type { ReactNode } from "react";
import { TallyKind } from "../contract.ts";
import { useMarkSeen } from "../seen.ts";
import { SETTINGS_READ, TallySettings } from "../tally-settings.tsx";

const pi = ids.workspace("pi");
const tally = ids.thing("t1", TallyKind);

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

/**
 * The page with the tally in Pi (the reader holds Read and Edit), its goal `goal`, every `setGoal` taken (the first one
 * once `first` resolves, when given).
 */
async function opened(
	node: ReactNode,
	goal: ReturnType<typeof standInValue<number>>,
	first?: Promise<void>,
): Promise<PageStandIns> {
	let goals = 0;
	page = await pageStandIns(
		{
			builtIns: ["things", "transcript", "mentions", "preferences"],
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Pi",
				things: [{ thing: tally, kind: TallyKind.name, name: "Visits", ticks: ["read", "edit"] }],
			},
			serve: [
				standIn(TallyKind, ({ self, answer }) => ({
					count: () => standInValue(0).watch(self),
					goal: () => goal.watch(self),
					counted: () => self.events<{ count: number }>(),
					add: (args, ctx) => answer("add", args, ctx),
					setGoal: async ({ goal: next }) => {
						goals += 1;
						if (goals === 1) await first;
						goal.set(next);
						return null;
					},
				})),
			],
		},
		context,
	);
	page.render(node);
	return page;
}

/** The Settings part, held as its host holds it. */
function Settings() {
	const hold = useThing(TallyKind, pi, tally, SETTINGS_READ);
	return hold.kind === "ready" ? (
		<TallySettings held={hold.held} readOnly={false} kept={null} route={NO_ROUTE} thing={tally} workspace={pi} />
	) : null;
}

/** A part's route: none. */
const NO_ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };

/** The goal's field. */
const field = () => document.querySelector<HTMLInputElement>("[data-tally-goal]");

/** The goal writes the page made, by value. */
const setGoals = (on: PageStandIns) =>
	on.log.calls.filter(({ method }) => method === "setGoal").map(({ args }) => (args as { goal: number }).goal);

describe("the goal's field", () => {
	// Round 1 page audit (recipes): an uncontrolled field kept showing 2 after another set 3, and a focus and blur alone
	// wrote the 2 back over it.
	it("follows a goal set elsewhere once nothing typed is unsent, and writes nothing on a blur alone", async () => {
		const goal = standInValue<number>(1);
		const on = await opened(<Settings />, goal);
		await waitFor(() => assert.equal(field()?.value, "1"));
		await on.user.clear(field()!);
		await on.user.type(field()!, "2");
		await on.user.tab(); // blur: written
		await waitFor(() => assert.deepEqual(setGoals(on), [2]));
		goal.set(3); // another person's goal
		await waitFor(() => assert.equal(field()?.value, "3", "the goal as it is now"));
		await on.user.click(field()!);
		await on.user.tab();
		assert.deepEqual(setGoals(on), [2], "a focus and blur alone write nothing");
	});

	// Astra, ERNDL-1793 round 2: typed back to the goal while the write before was out, the revert sent nothing.
	it("writes a value typed back to the goal while the write before is out (a revert)", async () => {
		const goal = standInValue<number>(1);
		const first = Promise.withResolvers<void>();
		const on = await opened(<Settings />, goal, first.promise);
		try {
			await waitFor(() => assert.equal(field()?.value, "1"));
			await on.user.type(field()!, "2");
			await on.user.tab();
			await waitFor(() => assert.deepEqual(setGoals(on), [12]));
			await on.user.click(field()!);
			await on.user.keyboard("{End}{Backspace}");
			await on.user.tab();
			await waitFor(() => assert.deepEqual(setGoals(on), [12, 1], "the revert went, after the first"));
		} finally {
			first.resolve();
		}
		assert.deepEqual(on.errors, []);
	});
});

/** A component reporting a count seen on the tally in `workspace`, drawing the hook's error. */
function Seen({ workspace }: { readonly workspace: WorkspaceId }) {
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
		// A workspace id longer than the mark's write takes: its schema refuses the call, as a server refuses one.
		const refused = "w".repeat(101) as WorkspaceId;
		const on = await opened(<Seen workspace={refused} />, standInValue<number>(0));
		await on.user.click(await on.screen.findByRole("button", { name: "seen" }));
		await waitFor(() =>
			assert.notEqual(document.querySelector<HTMLElement>("[data-seen-error]")?.dataset.seenError ?? "", ""),
		);
	});
});
