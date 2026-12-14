// A thing's renamable title and its Settings face's Rename row meeting in the scope around them (`title-scope.ts`,
// `ThingTitleScope`; the row in `thing-settings.tsx`'s Manage) on page stand-ins: the row shows only while a renamable
// title of the thing is in the scope (none for a face its host names without one, as a session's pane does, nor for a
// host's title outside every scope), and starts that title's edit: the host's `ThingTitle`, or the face's own head;
// Escape ends it. The browser case (the coding app's header): `plugins/coding/test/coding-app.test.ts`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, type StandInPlace } from "@earendil-works/p4/v1/testing/page";
import { Settings, ThingTitle } from "@earendil-works/p4/v1/web";
import { ThingTitleScope, useThingTitleScope } from "@earendil-works/p4/v1/web/things";
import { waitFor } from "@testing-library/dom";
import { BellKind } from "../../../test/plugins/hooks-probe/contract.ts";

const pi = ids.workspace("pi");
const team = ids.workspace("team");
const gong = ids.thing("gong", BellKind);

/** Pi > Team, holding a bell, the reader with every tick at Team (Rename, Move). */
const TREE: StandInPlace = {
	workspace: pi,
	kind: ids.kind("pi.things.pi"),
	name: "Root",
	children: [
		{
			workspace: team,
			kind: ids.kind("p4-test.place"),
			name: "Team",
			things: [{ thing: gong, kind: BellKind.name, name: "Gong", ticks: ["hear"] }],
		},
	],
};

const TARGET = { kind: "thing", workspace: team, thing: gong } as const;

/**
 * The gong's Settings face, titled by a host that draws `ThingTitle` in a scope around both (`"title"`), by one drawing
 * it with no scope (`"unscoped"`), by one that draws none, or its own.
 */
function Face({ host }: { readonly host: "title" | "unscoped" | "none" | "own" }) {
	const scope = useThingTitleScope();
	const face = (
		<>
			{host === "title" || host === "unscoped" ? (
				<header data-host-title="">
					<ThingTitle thing={gong} workspace={team} />
				</header>
			) : null}
			<Settings manage={MANAGE} target={TARGET} titled={host === "own" ? undefined : "host"} />
		</>
	);
	return host === "title" ? <ThingTitleScope.Provider value={scope}>{face}</ThingTitleScope.Provider> : face;
}

const MANAGE = ["move", "delete"] as const;

/** The Rename row, once it shows. */
function renameRow(): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>("[data-things-rename-start]");
		assert.ok(found !== null, "the Rename row");
		return found;
	});
}

describe("a thing's Rename row starts its title's edit in place", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("offers none where no renamable title of the thing shows", async () => {
		page = await pageStandIns({ tree: TREE, builtIns: ["things"] }, context);
		page.render(<Face host="none" />);
		await waitFor(() => assert.ok(document.querySelector("[data-things-move-open]") !== null, "Manage drew"));
		assert.ok(document.querySelector("[data-things-rename-start]") === null, "no Rename row without a title");
		assert.deepEqual(page.errors, []);
	});

	it("offers none for a host's title outside every scope", async () => {
		page = await pageStandIns({ tree: TREE, builtIns: ["things"] }, context);
		page.render(<Face host="unscoped" />);
		await waitFor(() => assert.ok(document.querySelector("[data-things-move-open]") !== null, "Manage drew"));
		await waitFor(() =>
			assert.ok(document.querySelector("[data-host-title] [data-things-rename-open]") !== null, "the title drew"),
		);
		assert.ok(document.querySelector("[data-things-rename-start]") === null, "no Rename row outside a scope");
		assert.deepEqual(page.errors, []);
	});

	it("starts the host's ThingTitle's edit, and Escape ends it", async () => {
		page = await pageStandIns({ tree: TREE, builtIns: ["things"] }, context);
		page.render(<Face host="title" />);
		await page.user.click(await renameRow());
		const field = await waitFor(() => {
			const found = document.querySelector<HTMLInputElement>("[data-host-title] [data-things-rename]");
			assert.ok(found !== null, "the header's title is a field");
			return found;
		});
		assert.equal(field.value, "Gong");
		assert.ok(document.activeElement === field, "the field has the focus");
		await page.user.keyboard("{Escape}");
		await waitFor(() =>
			assert.ok(document.querySelector("[data-host-title] [data-things-rename]") === null, "the title again"),
		);
		assert.deepEqual(page.errors, []);
	});

	it("starts the face's own head's edit where no host names it", async () => {
		page = await pageStandIns({ tree: TREE, builtIns: ["things"] }, context);
		page.render(<Face host="own" />);
		await page.user.click(await renameRow());
		await waitFor(() =>
			assert.ok(document.querySelector("[data-things-head] [data-things-rename]") !== null, "the head's field"),
		);
		assert.deepEqual(page.errors, []);
	});
});
