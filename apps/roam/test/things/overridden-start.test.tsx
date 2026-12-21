// A make form's start from the thing it overrides (`src/things/overridden-start.ts`) on page stand-ins: a picked value
// that is `null` is a start like any other (kept once, no render loop), and a pick that may answer `undefined` is a
// type error, since `undefined` means no start yet. The forms that use it:
// `plugins/prompt/test/switches-form.test.tsx`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { constant, BACKGROUND_CONTEXT as context, type ThingId } from "@earendil-works/pi-roam/v1";
import { SkillsKind } from "@earendil-works/pi-roam/v1/prompt";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn } from "@earendil-works/pi-roam/v1/testing/page";
import { useOverriddenStart } from "@earendil-works/pi-roam/v1/web";

const pi = ids.workspace("pi");
const skills = ids.thing("skills", SkillsKind);

/** The start as words: `null` for a picked null, `none` while there is none. */
function Start({ thing }: { readonly thing: ThingId }) {
	const { start } = useOverriddenStart(SkillsKind, pi, thing, USER, ({ user }) => (user ? "on" : null), "first");
	return <p data-start="">{start === undefined ? "none" : String(start)}</p>;
}

const USER = ["user"] as const;

/** Type tests: never run, only checked. */
export function typed(thing: ThingId) {
	// @ts-expect-error a pick may not answer `undefined`: that means no start yet
	useOverriddenStart(SkillsKind, pi, thing, USER, ({ user }) => (user ? "on" : undefined), "first");
}

describe("a form's start from the thing it overrides", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	// Astra, milestone 3: `undefined` was both "no start" and a picked value, and the form set it every render.
	it("keeps a picked null as its start", async () => {
		page = await pageStandIns(
			{
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Pi",
					things: [{ thing: skills, kind: SkillsKind.name, name: "Skills", ticks: ["read"] }],
				},
				serve: [
					standIn(SkillsKind, ({ answer }) => ({
						user: () => constant(false),
						project: () => constant(true),
						set: (args, ctx) => answer("set", args, ctx),
					})),
				],
			},
			context,
		);
		page.render(<Start thing={skills} />);
		await page.screen.findByText("null");
		assert.deepEqual(page.errors, []);
	});
});
