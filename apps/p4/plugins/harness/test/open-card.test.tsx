// The agents' `open` card (`open-card.tsx`) on page stand-ins: the thing is located as the reader from the session they
// read it in, so a guest of the session with no role where the thing lives (it comes down to the session from above)
// sees its card and an Open that goes to it in the session, from the call's details while it is live and from its
// arguments once its script settled. A thing in another session: `plugins/coding/test/session-things.test.ts`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { NotesKind } from "@earendil-works/p4/v1/notes";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, type StandInPlace } from "@earendil-works/p4/v1/testing/page";
import type { ToolCall } from "@earendil-works/p4/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { OPEN_CARD } from "../open-card.tsx";
import { OPEN_TOOL } from "../open-shown.ts";

const pi = ids.workspace("pi");
const p3 = ids.workspace("p3");
const session = ids.session("deploy-fix");
const plan = ids.thing("plan");

/** Kim is a guest of the session alone: inert at Pi and p3, where Plan lives (coming down to the session). */
const TREE: StandInPlace = {
	workspace: pi,
	kind: ids.kind("pi.things.pi"),
	name: "Root",
	ticks: "inert",
	children: [
		{
			workspace: p3,
			kind: ids.kind("pi.coding.project"),
			name: "p3",
			things: [{ thing: plan, kind: NotesKind.name, name: "Plan", ticks: ["read"] }],
			children: [{ workspace: session, kind: ids.kind("pi.sessions.session"), name: "Deploy fix", ticks: [] }],
		},
	],
};

/**
 * A done `open` of Plan for Anna: with its live details, or (settled in a script) its arguments and turn alone. The
 * details name Plan's home as entries written by an earlier `open` do: the card reads none of it.
 */
function call(details: boolean): ToolCall {
	return {
		name: OPEN_TOOL,
		toolCall: "c1",
		args: { kind: "object", value: { thing: plan } },
		status: "done",
		session,
		...(details
			? { details: { thing: plan, workspace: p3, to: { person: ids.person("anna"), name: "Anna" } } }
			: { turn: { kind: "person", person: ids.person("anna"), name: "Anna" } }),
		output: "",
		images: [],
		diagnostics: [],
	};
}

describe("the open card", () => {
	let page: PageStandIns | undefined;
	afterEach(async () => {
		await page?.close(context);
		page = undefined;
	});

	for (const details of [true, false])
		it(`shows a thing coming down to the session to its guest, Open going to it there (${details ? "live" : "settled"})`, async () => {
			page = await pageStandIns(
				{ as: { person: ids.person("kim"), name: "Kim" }, tree: TREE, builtIns: ["things"] },
				context,
			);
			const Result = OPEN_CARD.result!;
			page.render(<Result call={call(details)} inline={false} />);
			await waitFor(() =>
				assert.ok(document.querySelector("[data-things-shown], [data-things-shown-unavailable]") !== null),
			);
			const card = document.querySelector(`[data-things-shown="${plan}"]`);
			assert.ok(card !== null, "the card, not Not available");
			assert.ok(card.textContent?.startsWith("Plan") === true, card.textContent ?? "");
			assert.ok(card.textContent?.includes("shown to Anna") === true, card.textContent ?? "");
			const open = card.querySelector<HTMLAnchorElement>("[data-things-shown-open]")?.getAttribute("href") ?? "";
			assert.ok(open.startsWith(`/at/w/${session}/t/${plan}`), open);
			assert.deepEqual(page.errors, []);
		});
});
