// The shared switch parts' hook (`switches-form.tsx`, `useSwitches`) on page stand-ins: its answer is one object while
// the two switches stay, across renders of its component (the `@` and `/` sources report again only when it changes),
// and a new one when a switch turns. The parts in a browser on the real server: `skills-form.test.ts`,
// `templates-form.test.ts`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { constant, BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/p4/v1/testing/page";
import { useThing } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";
import { SkillsKind } from "../contract.ts";
import type { Switches } from "../offered.ts";
import { useSwitches } from "../switches-form.tsx";

const pi = ids.workspace("pi");
const skills = ids.thing("skills", SkillsKind);

/** A reading of the switches each render, into `seen`; a button that renders the component again. */
function Reader({ seen }: { readonly seen: (Switches | undefined)[] }) {
	const hold = useThing(SkillsKind, pi, skills, []);
	const switches = useSwitches(hold.kind === "ready" ? hold.held.can.read : undefined);
	const [renders, setRenders] = useState(0);
	seen.push(switches);
	return (
		<button onClick={() => setRenders(renders + 1)} type="button">
			{`render ${renders}`}
		</button>
	);
}

describe("useSwitches", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("answers one object while the switches stay, a new one when one turns", async () => {
		const user = standInValue<boolean>(true);
		page = await pageStandIns(
			{
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Pi",
					things: [{ thing: skills, kind: SkillsKind.name, name: "Skills", ticks: ["read"] }],
				},
				serve: [
					standIn(SkillsKind, ({ self, answer }) => ({
						user: () => user.watch(self),
						project: () => constant(true),
						set: (args, ctx) => answer("set", args, ctx),
					})),
				],
			},
			context,
		);
		const seen: (Switches | undefined)[] = [];
		page.render(<Reader seen={seen} />);
		await waitFor(() => assert.ok(seen.at(-1) !== undefined));
		const first = seen.at(-1);
		await page.user.click(page.screen.getByRole("button"));
		await page.screen.findByText("render 1");
		assert.equal(seen.at(-1), first, "the same answer across a render that changed no switch");
		user.set(false);
		await waitFor(() => assert.deepEqual(seen.at(-1), { user: false, project: true }));
		assert.notEqual(seen.at(-1), first);
		assert.deepEqual(page.errors, []);
	});
});
