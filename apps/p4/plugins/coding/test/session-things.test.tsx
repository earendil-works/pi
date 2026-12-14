// Things · N (`session-things.tsx`) on page stand-ins: a session holding a note, its own agent thing (fixed) and a fixed
// part of another kind, below a project whose Session defaults come down to it. The button counts what lives in the
// session but its fixed parts, whatever their kind ("Things · 1"); the page asks the session's management listing for
// what lives there only (`from: "here"`), so nothing coming down from above reaches it (page audit round 2, coding-2
// M2: the whole listing was sent and filtered on the page).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/p4/v1";
import { SessionDefaultsKind, SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { Project } from "../contract.ts";
import { SessionThings, useSessionThings } from "../session-things.tsx";

const pi = ids.workspace("pi");
const p3 = ids.workspace("p3");
const fix = ids.workspace("fix");
const session = fix as string as SessionId;

let page: PageStandIns | undefined;

afterEach(async () => {
	await page?.close(context);
	page = undefined;
});

/** Things · N as the frame draws it: none while there is nothing to list. */
function Things() {
	const things = useSessionThings(session);
	return things.kind === "ready" && things.rows.length === 0 ? null : (
		<SessionThings session={session} things={things} />
	);
}

describe("Things · N", () => {
	it("counts what lives in the session but its fixed parts, asking only for what lives there", async () => {
		page = await pageStandIns(
			{
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Root",
					children: [
						{
							workspace: p3,
							kind: Project.name,
							name: "p3",
							things: [
								{
									thing: ids.thing("defaults"),
									kind: SessionDefaultsKind.name,
									name: "Defaults",
									ticks: ["read"],
								},
							],
							children: [
								{
									workspace: fix,
									kind: SessionWorkspace.name,
									name: "Deploy fix",
									things: [
										{
											thing: ids.thing("plan"),
											kind: ids.kind("pi.notes.notes"),
											name: "Plan",
											ticks: ["read"],
										},
										{
											thing: ids.thing("agent"),
											kind: ids.kind("pi.sessions.agent"),
											name: "Agent",
											fixed: true,
											ticks: ["read"],
										},
										{
											thing: ids.thing("badge"),
											kind: ids.kind("p4-test-fixed-probe.badge"),
											name: "Badge",
											fixed: true,
											ticks: ["read"],
										},
									],
								},
							],
						},
					],
				},
				builtIns: ["things"],
				address: `/w/${pi}/${p3}/${fix}`,
			},
			context,
		);
		page.render(<Things />);
		await waitFor(() => assert.equal(page!.screen.queryByRole("button")?.textContent, "Things · 1"));
		const listings = page.frames
			.holds()
			.filter((hold) => hold.contract.includes("managed") && hold.params.includes(fix));
		assert.deepEqual(
			listings.map((hold) => JSON.parse(hold.params).from),
			["here"],
			"the session's listing of what lives there, nothing from above",
		);
		assert.deepEqual(page.errors, []);
	});
});
