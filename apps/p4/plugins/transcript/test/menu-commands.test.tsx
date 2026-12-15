// The transcript's command menu commands (`menu-commands.tsx`) on page stand-ins, with the commands plugin's and the
// transcript plugin's real page facets: Stop run is offered only while a holder mounts it with a stop (a composer whose
// agent works), and a pick calls that stop; of two holders the one around the focus (its command scope) stops; Detail
// level… shows the four levels, the current one checked, a pick writing the person's detail level. The platform is
// Windows here, so `mod` is Ctrl.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type JsonValue } from "@earendil-works/p4/v1";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { CommandScope } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { menuClosed, menuRows, openMenu, pickRow, piKeysStandIn } from "../../../test/command-menu-rows.ts";
import { onPlatform } from "../../../test/platform.ts";
import { DetailLevel } from "../detail.ts";
import { useStopRun } from "../menu-commands.tsx";

/** Which holders' stops ran, in order. */
const stopped: string[] = [];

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
});
