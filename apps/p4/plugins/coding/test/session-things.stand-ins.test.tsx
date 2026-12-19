// Things · N (`session-things.tsx`) on page stand-ins: a session holding a note, its own agent thing (fixed) and a fixed
// part of another kind, below a project whose Session defaults come down to it. The button counts what lives in the
// session but its fixed parts, whatever their kind ("Things · 1"); the page asks the session's management listing for
// what lives there only (`from: "here"`), so nothing coming down from above reaches it (page audit round 2, coding-2
// M2: the whole listing was sent and filtered on the page). On the coding app's page (`coding-stand-ins.tsx`), at a
// phone's width and a desktop's, its conversation Durable's own (`test/conversation-stand-in.ts`): a script calling
// `open` for the reader (written as Durable writes it, step by step) shows its card as a row of its own after the
// script's, while it runs and once it settled (an item card: "Plan", "Shown", Open), at the same row; a thing
// the reader isn't let in on reads "Showed something", "Not available", no Open; Things · N in a placed frame's header
// (`test/plugins/coding-frame-probe`) counts the session's things but its fixed parts (its agent thing) and lists them as
// Settings does, a popover on a desktop and a sheet on a phone; the recall button beside "+" offers the same things,
// each while it isn't open, a pick opening it in the area; Settings, its own path, lists a place's fixed part of another kind (a crew's badge).
// In a browser on the real server: `session-things.test.ts` (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf } from "@earendil-works/p4/v1";
import { DocumentKind } from "@earendil-works/p4/v1/markdown-documents";
import { SessionDefaultsKind, SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { DESKTOP, ids, PHONE } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { agentRow } from "../../../test/agent-stand-in.ts";
import { at, codingStandIns, DEPLOY_FIX, P3, PI, sessionModels } from "../../../test/coding-stand-ins.tsx";
import { type ConversationStandIn, conversationStandIn } from "../../../test/conversation-stand-in.ts";
import { pathTo } from "../../../test/page-tools.ts";
import codingFrameProbe from "../../../test/plugins/coding-frame-probe/web.tsx";
import { CodingApp, Project } from "../contract.ts";
import { SessionThings, useSessionThings } from "../session-things.tsx";

const pi = ids.workspace("pi");
const p3 = ids.workspace("p3");
const fix = ids.workspace("fix");
const session = sessionOf(fix);

let page: PageStandIns | undefined;
let conversations: ConversationStandIn | undefined;

afterEach(async () => {
	// The harness closes also when the page's close throws (its errors), after the page.
	const previous = conversations;
	conversations = undefined;
	try {
		await page?.close(context);
	} finally {
		page = undefined;
		await previous?.close(context);
	}
});

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

/** Things · N as the frame draws it: none while there is nothing to list. */
function Things() {
	const things = useSessionThings(session);
	return things.kind === "loading" || (things.kind === "ready" && things.rows.length === 0) ? null : (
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
											kind: ids.kind("pi.markdown-documents.document"),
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

/** A document named Plan in Deploy fix. */
const plan = ids.thing("plan", DocumentKind);
const PLAN = { thing: plan, kind: DocumentKind.name, name: "Plan", ticks: ["read"] };
/** The reader, Anna, as a turn's author. */
const ANNA = { kind: "person", person: ids.person("anna"), name: "Anna" } as const;

/** Deploy fix's page at `viewport` with `things` in it, its conversation written into, the open card drawn. */
async function deployFix(viewport: typeof PHONE, things: readonly (typeof PLAN)[]): Promise<PageStandIns> {
	conversations = await conversationStandIn(sessionOf(DEPLOY_FIX), context);
	page = await codingStandIns(
		{
			address: at([PI, P3, DEPLOY_FIX]),
			viewport,
			conversations: [conversations],
			serve: [sessionModels()],
			// The harness plugin's page facet draws the `open` card.
			builtIns: ["harness"],
			thingsInDeployFix: things,
		},
		context,
	);
	await present("[data-transcript]");
	return page;
}

/** The text of the open card of `thing`. */
function card(thing: string): string | undefined {
	return document.querySelector(`[data-things-shown='${thing}']`)?.textContent ?? undefined;
}

for (const viewport of [PHONE, DESKTOP]) {
	const form = viewport.phone ? "phone" : "desktop";

	describe(`open on a session's page (${form})`, () => {
		it(`shows the card after the script, live and settled at the same row, with Open (${form})`, async () => {
			await deployFix(viewport, [PLAN]);
			const { writes } = conversations!;
			await writes.shown({ call: "s1", things: [plan], to: ANNA, step: "start" }, context);
			// Running: the live row, its card not drawn until the call is done.
			await present("[data-transcript-shown]");
			await writes.shown({ call: "s1", things: [plan], to: ANNA, step: "end" }, context);
			await waitFor(() => {
				assert.ok(card(plan)?.includes("Shown"), "Shown");
				assert.ok(card(plan)?.startsWith("Plan"), "named Plan");
			});
			await present(`[data-things-shown='${plan}'] [data-things-shown-open]`);
			const row = document
				.querySelector<HTMLElement>("[data-transcript-shown]")
				?.closest<HTMLElement>("[data-row-key]")?.dataset.rowKey;
			assert.ok(row !== undefined, "the card's row");
			await writes.shown({ call: "s1", things: [plan], to: ANNA, step: "settle" }, context);
			// Settled: the same row, named from its arguments and its turn's author.
			await waitFor(() =>
				assert.equal(
					document.querySelector("[data-transcript-shown]")?.closest<HTMLElement>("[data-row-key]")?.dataset
						.rowKey,
					row,
					"the same row once settled",
				),
			);
			assert.ok(card(plan)?.includes("Shown") && card(plan)?.startsWith("Plan"), "the card as it was");
			assert.deepEqual(page!.errors, []);
		});

		it(`names nothing to a reader not let in on the thing (${form})`, async () => {
			await deployFix(viewport, []);
			// A thing of no place the reader is in: where it lives and the session both refuse.
			const secret = ids.thing("secret", DocumentKind);
			for (const step of ["start", "end", "settle"] as const)
				await conversations!.writes.shown({ call: "s2", things: [secret], to: ANNA, step }, context);
			const unavailable = await present("[data-things-shown-unavailable]");
			assert.ok(
				unavailable.textContent?.includes("Showed something") && unavailable.textContent.includes("Not available"),
				unavailable.textContent ?? "",
			);
			assert.ok(document.querySelector("[data-things-shown-open]") === null, "no Open");
			assert.deepEqual(page!.errors, []);
		});
	});

	describe(`Things · N (${form})`, () => {
		it(`counts and lists the session's things in Things · N (${form})`, async () => {
			page = await codingStandIns(
				{
					address: pathTo([PI, P3], "?app=p4-coding-frame-probe.app"),
					viewport,
					facets: [{ name: "coding-frame-probe", facet: codingFrameProbe }],
				},
				context,
			);
			await present("[data-coding-session-header]");
			// None yet (the session's agent thing doesn't count): no button.
			assert.ok(document.querySelector("[data-coding-things]") === null, "no Things · N");
			const two = ids.thing("two", DocumentKind);
			page.behavior.setThings(DEPLOY_FIX, [
				agentRow(DEPLOY_FIX),
				PLAN,
				{ thing: two, kind: DocumentKind.name, name: "Plan two", ticks: ["read"] },
			]);
			await waitFor(() =>
				assert.equal(document.querySelector("[data-coding-things]")?.textContent, "Things · 2", "Things · 2"),
			);
			await page.user.click(await present("[data-coding-session-header] [data-coding-things]"));
			// Two documents: one row as Settings groups them, folding open in place to both.
			await page.user.click(await present("[data-coding-things-list] [data-things-kind-group]"));
			await present(`[data-coding-things-list] [data-things-kind-item='${plan}']`);
			await present(`[data-coding-things-list] [data-things-kind-item='${two}']`);
			await page.user.click(await present(`[data-things-row-more='${plan}']`));
			await present(`[data-things-thing-sheet='${plan}']`);
			assert.deepEqual(page.errors, []);
		});
	});

	describe(`a place's Settings in the coding app (${form})`, () => {
		it(`lists a place's fixed part of another kind in Settings (Things · N leaves fixed parts out) (${form})`, async () => {
			// A crew with its fixed badge (as `test/plugins/fixed-probe` makes one).
			const crew = ids.workspace("crew");
			page = await codingStandIns(
				{
					address: pathTo([PI, crew], `/-/~settings?app=${CodingApp}`),
					viewport,
					inPi: [
						{
							workspace: crew,
							kind: ids.kind("p4-test-fixed-probe.crew"),
							name: "Crew",
							things: [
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
				context,
			);
			await waitFor(() =>
				assert.ok(
					[...document.querySelectorAll("[data-things-list] [data-things-row]")].some((row) =>
						row.textContent?.includes("Badge"),
					),
					"the badge listed",
				),
			);
			assert.deepEqual(page.errors, []);
		});
	});

	describe(`the recall button beside + (${form})`, () => {
		it("offers the session's things but its fixed parts while not open, a pick opening it in the area", async () => {
			page = await codingStandIns({ address: at([PI, P3, DEPLOY_FIX]), viewport }, context);
			await present("[data-coding-session]");
			// None yet (the session's agent thing doesn't count): no button.
			assert.ok(document.querySelector("[data-coding-recall]") === null, "no recall button");
			const two = ids.thing("two", DocumentKind);
			page.behavior.setThings(DEPLOY_FIX, [
				agentRow(DEPLOY_FIX),
				PLAN,
				{ thing: two, kind: DocumentKind.name, name: "Document two", ticks: ["read"] },
			]);
			await waitFor(() =>
				assert.equal(
					document.querySelector("[data-coding-recall]")?.getAttribute("aria-label"),
					"2 things not shown",
				),
			);
			if (!viewport.phone) {
				await page.user.hover(await present("[data-coding-recall]"));
				await waitFor(() =>
					assert.equal(document.querySelector("[data-coding-recall-tip]")?.textContent, "2 things not shown"),
				);
			}
			await page.user.click(await present("[data-coding-recall]"));
			await present(`[data-coding-recall-menu] [data-coding-recall-item='${plan}']`);
			const agent = agentRow(DEPLOY_FIX).thing;
			assert.ok(
				document.querySelector(`[data-coding-recall-item='${agent}']`) === null,
				"the agent thing (fixed) left out",
			);
			await page.user.click(await present(`[data-coding-recall-item='${plan}']`));
			await waitFor(() =>
				assert.equal(
					document.querySelector<HTMLElement>("[data-coding-area]")?.dataset.codingArea,
					`thing:${plan}`,
				),
			);
			// Open now: no longer offered; the other one still is.
			await waitFor(() =>
				assert.equal(
					document.querySelector("[data-coding-recall]")?.getAttribute("aria-label"),
					"1 thing not shown",
				),
			);
			await page.user.click(await present("[data-coding-recall]"));
			await present(`[data-coding-recall-menu] [data-coding-recall-item='${two}']`);
			assert.ok(document.querySelector(`[data-coding-recall-item='${plan}']`) === null, "Plan open, not offered");
			await page.user.click(await present(`[data-coding-recall-item='${two}']`));
			await waitFor(() => assert.ok(document.querySelector("[data-coding-recall]") === null, "all open"));
			assert.deepEqual(page.errors, []);
		});
	});
}
