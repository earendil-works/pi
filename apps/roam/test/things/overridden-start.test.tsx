// A make form's start from the thing it overrides (`src/things/overridden-start.ts`) in a page: a picked value
// that is `null` is a start like any other (kept once, no render loop), and a pick that may answer `undefined` is a
// type error, since `undefined` means no start yet. The forms that use it:
// `plugins/prompt/test/switches-form.test.tsx`.

import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SkillsKind } from "@earendil-works/pi-roam/v1/prompt";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useOverriddenStart } from "@earendil-works/pi-roam/v1/web";

/** The start as words: `null` for a picked null, `none` while there is none. */
function Start({ workspace, thing }: { readonly workspace: WorkspaceId; readonly thing: ThingId }) {
	const { start } = useOverriddenStart(
		SkillsKind,
		workspace,
		thing,
		USER,
		({ user }) => (user ? "on" : null),
		"first",
	);
	return <p data-start="">{start === undefined ? "none" : String(start)}</p>;
}

const USER = ["user"] as const;

/** Type tests: never run, only checked. */
export function typed(workspace: WorkspaceId, thing: ThingId) {
	// @ts-expect-error a pick may not answer `undefined`: that means no start yet
	useOverriddenStart(SkillsKind, workspace, thing, USER, ({ user }) => (user ? "on" : undefined), "first");
}

describe("a form's start from the thing it overrides", () => {
	// Astra, milestone 3: `undefined` was both "no start" and a picked value, and the form set it every render.
	it("keeps a picked null as its start", async () => {
		const page = await componentPage({ builtIns: [] });
		const skills = await page.make(SkillsKind, { name: "Skills" });
		const held = await page.host.get(SkillsKind.contract, { workspace: page.team, thing: skills }, context);
		await held.set!({ user: false }, context);
		held.release();
		page.render(<Start thing={skills} workspace={page.team} />);
		await page.screen.findByText("null");
	});
});
