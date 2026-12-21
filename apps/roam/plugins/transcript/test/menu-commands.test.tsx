// The transcript's command menu commands (`menu-commands.tsx`) on page stand-ins, with the commands plugin's and the
// transcript plugin's real page facets: Stop run is offered only while a holder mounts it with a stop (a composer whose
// agent works), and a pick calls that stop; of two holders the one around the focus (its command scope) stops; Detail
// level… shows the four levels, the current one checked, a pick writing the person's detail level; Compact context… is
// offered only while a holder mounts it with a compact (a composer whose reader has Configure), its one item compacting
// with the query typed as the instructions, none typed: none, a refusal handed to the holder, a second pick while one is out sent too. The platform is
// Windows here, so `mod` is Ctrl.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type JsonValue } from "@earendil-works/pi-roam/v1";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { CommandScope, useAction } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { menuClosed, menuRows, openMenu, pickRow, piKeysStandIn } from "../../../test/command-menu-rows.ts";
import { onPlatform } from "../../../test/platform.ts";
import { DetailLevel } from "../detail.ts";
import { useCompactContext, useStopRun } from "../menu-commands.tsx";

/** Which holders' stops ran, in order. */
const stopped: string[] = [];

/** The compactions asked, their arguments, in order. */
const compacted: unknown[] = [];

/** The refusals of compactions asked, in order. */
const refusals: string[] = [];

/**
 * A holder of a conversation whose reader may compact it (`configures`) or not, its compactions run through its own
 * action's `overlap` as the session composer's are; with `refuse`, every one is refused; with `gate`, each held open
 * until it settles.
 */
function Compacter(props: {
	readonly configures: boolean;
	readonly refuse?: string;
	/** Holds each compaction open until it settles. */
	readonly gate?: Promise<void>;
}) {
	const { configures, refuse, gate } = props;
	const { overlap } = useAction();
	useCompactContext(
		configures
			? (args) =>
					overlap(async () => {
						compacted.push(args);
						await gate;
						if (refuse !== undefined) throw new Error(refuse);
					})
			: undefined,
		(error) => refusals.push(error),
	);
	return <p />;
}

/** A holder of a run in a command scope of its own, with a button to focus; `working`: a stop is mounted. */
function Holder({ name, working }: { readonly name: string; readonly working: boolean }) {
	useStopRun(
		working
			? async () => {
					stopped.push(name);
				}
			: undefined,
	);
	return <button data-holder={name} type="button" />;
}

/** `Holder` in a scope of its own. */
function Scoped(props: { readonly name: string; readonly working: boolean }) {
	return (
		<CommandScope>
			<Holder {...props} />
		</CommandScope>
	);
}

function opened(): Promise<PageStandIns> {
	return pageStandIns(
		{
			builtIns: ["commands", "transcript", "mentions", "things", "preferences"],
			serve: [piKeysStandIn()],
		},
		context,
	);
}

/** Puts the focus on holder `name`'s button. */
async function focus(name: string): Promise<void> {
	const button = await waitFor(() => {
		const found = document.querySelector<HTMLElement>(`[data-holder="${name}"]`);
		assert.ok(found !== null, `holder ${name}`);
		return found;
	});
	button.focus();
}

/** The values the page's preference sets wrote for `name`, in order. */
function written(page: PageStandIns, name: string): readonly JsonValue[] {
	return page.log.calls.flatMap(({ contract, method, params, args }) =>
		contract === "pi.preferences.mine" && method === "set" && params.key === name
			? [(args as { readonly value: JsonValue }).value]
			: [],
	);
}

describe("the transcript's menu commands", () => {
	let page: PageStandIns | undefined;
	onPlatform("Win32");
	afterEach(async () => {
		const done = page;
		page = undefined;
		stopped.length = 0;
		compacted.length = 0;
		refusals.length = 0;
		try {
			assert.deepEqual(done?.errors, []);
		} finally {
			await done?.close(context);
		}
	});

	describe("Stop run", () => {
		it("is offered only while a run can be stopped, and stops the one around the focus", async () => {
			page = await opened();
			page.render(
				<>
					<Scoped name="idle" working={false} />
					<Scoped name="a" working />
					<Scoped name="b" working />
				</>,
			);
			await focus("idle");
			await openMenu(page, "Detail level…");
			assert.ok(!menuRows().includes("Stop run"), menuRows().join(", "));
			await page.user.keyboard("{Escape}");
			await waitFor(menuClosed);
			await focus("b");
			await openMenu(page, "Stop run");
			await pickRow(page, "Stop run");
			await waitFor(menuClosed);
			await waitFor(() => assert.deepEqual(stopped, ["b"]));
		});
	});

	describe("Detail level…", () => {
		it("shows the levels, the current one checked, and a pick writes the detail level", async () => {
			page = await opened();
			page.render(<p />);
			await openMenu(page, "Detail level…");
			await pickRow(page, "Detail level…");
			await waitFor(() => assert.equal(menuRows().length, 4));
			const levels = menuRows();
			await pickRow(page, levels[3]!);
			await waitFor(menuClosed);
			await waitFor(() => assert.deepEqual(written(page!, DetailLevel.name), [4]));
		});
	});

	describe("Compact context…", () => {
		it("is offered only where the reader may compact", async () => {
			page = await opened();
			page.render(<Compacter configures={false} />);
			await openMenu(page, "Detail level…");
			assert.ok(!menuRows().includes("Compact context…"), menuRows().join(", "));
		});

		it("compacts with the query as its instructions, none typed: none", async () => {
			page = await opened();
			page.render(<Compacter configures />);
			await openMenu(page, "Compact context…");
			await pickRow(page, "Compact context…");
			await pickRow(page, "Compact now");
			await waitFor(menuClosed);
			await openMenu(page, "Compact context…");
			await pickRow(page, "Compact context…");
			await page.user.type(document.querySelector<HTMLElement>("[data-command-menu] input")!, "the test names");
			await pickRow(page, "Compact with: the test names");
			await waitFor(menuClosed);
			await waitFor(() => assert.deepEqual(compacted, [{}, { instructions: "the test names" }]));
			assert.deepEqual(refusals, []);
		});

		it("a second pick while one is out reaches its holder too", async () => {
			const gate = Promise.withResolvers<void>();
			page = await opened();
			page.render(<Compacter configures gate={gate.promise} />);
			for (const _ of [1, 2]) {
				await openMenu(page, "Compact context…");
				await pickRow(page, "Compact context…");
				await pickRow(page, "Compact now");
				await waitFor(menuClosed);
			}
			await waitFor(() => assert.equal(compacted.length, 2, "both asked"));
			gate.resolve();
		});

		it("hands a refusal to its holder, the menu closed", async () => {
			page = await opened();
			page.render(<Compacter configures refuse="Nothing to compact yet" />);
			await openMenu(page, "Compact context…");
			await pickRow(page, "Compact context…");
			await pickRow(page, "Compact now");
			await waitFor(menuClosed);
			await waitFor(() => assert.equal(refusals.length, 1));
			assert.match(refusals[0]!, /Nothing to compact yet/);
		});
	});
});
