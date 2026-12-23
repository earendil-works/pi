// Things · N (`session-things.tsx`) in a page: a session holding a note and its own agent thing (fixed), below a project
// whose Session defaults come down to it, and a crew with its fixed badge. The button counts what lives there
// but its fixed parts, whatever their kind ("Things · 1"); the page asks the management listing for
// what lives there only (`from: "here"`), so nothing coming down from above reaches it (page audit round 2, coding-2
// M2: the whole listing was sent and filtered on the page). On the coding app's page (`test/coding-page.tsx`), at a
// phone's width and a desktop's, over a real session: a script calling
// `open` for the reader (written as Durable writes it, step by step) shows its card as a row of its own after the
// script's, while it runs and once it settled (an item card: "Plan", "Shown", Open), at the same row; a thing
// the reader isn't let in on reads "Showed something", "Not available", no Open; Things · N in a placed frame's header
// (`test/plugins/coding-frame-probe`) counts the session's things but its fixed parts (its agent thing) and lists them as
// Settings does, a popover on a desktop and a sheet on a phone. The "+" lists only unopened things.
// Settings, its own path, lists a place's fixed part of another kind (a crew's badge).
// In a browser on the real server: `session-things.test.ts` (ERNDL-1768).

// roam-test: plugins test/plugins/transcript-answer test/plugins/fixed-probe

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { at, codingPage, written } from "../../../test/coding-page.tsx";
import codingFrameProbe from "../../../test/plugins/coding-frame-probe/web.tsx";
import { Crew } from "../../../test/plugins/fixed-probe/contract.ts";
import fixedProbe from "../../../test/plugins/fixed-probe/web.tsx";
import { absent, BY, gone, present } from "../../../test/world-page.tsx";
import { CodingApp } from "../contract.ts";
import { SessionThings, useSessionThings } from "../session-things.tsx";
import { pathTo, press } from "./app-page.ts";

/** Things · N as the frame draws it: none while there is nothing to list. */
function Things({ session }: { readonly session: SessionId }) {
	const things = useSessionThings(session);
	return things.kind === "loading" || (things.kind === "ready" && things.rows.length === 0) ? null : (
		<SessionThings session={session} things={things} />
	);
}

describe("Things · N", () => {
	it("counts what lives in the session but its fixed parts, asking only for what lives there", async () => {
		const { page, deployFix, crew } = await codingPage(
			{ facets: [{ name: "fixed-probe", facet: fixedProbe }] },
			async ({ pi, p3, deployFix, thing, place }) => {
				// p3 has its Defaults, which come down to the session.
				await thing(DocumentKind, "Plan", deployFix);
				const crew = await place("Crew", pi, Crew);
				await thing(DocumentKind, "Rota", crew);
				return { crew, address: pathTo([pi, p3], "/settings") };
			},
		);
		await present("[data-things-settings]");
		/** The holds of `place`'s management listing: what each asks for. */
		const listings = (place: WorkspaceId) =>
			page.frames
				.holds()
				.filter((hold) => hold.contract.includes("managed") && hold.params.includes(place))
				.map((hold) => JSON.parse(hold.params).from);
		// The session's fixed part is its agent thing; the crew's a badge.
		for (const place of [deployFix, crew]) {
			page.render(<Things key={place} session={sessionOf(place)} />);
			const button = () => page.screen.queryByRole("button")?.textContent;
			await waitFor(() => assert.equal(button(), "Things · 1"));
			await page.loaded();
			assert.equal(button(), "Things · 1");
			assert.deepEqual(listings(place), ["here"], "the listing of what lives there, nothing from above");
			page.render(null);
			await gone("[data-coding-things]");
		}
	});
});

/** Makes a document `name` in `workspace` while the page shows. */
const made = (page: ComponentPage, workspace: WorkspaceId, name: string) =>
	page.things.make({ kind: DocumentKind.name, workspace, name, input: {}, by: BY });

/** The text of the open card of `thing`. */
function card(thing: string): string | undefined {
	return document.querySelector(`[data-things-shown='${thing}']`)?.textContent ?? undefined;
}

/**
 * Deploy fix's page at `viewport` for a Participant of Pi, with Plan in it and Secret in a place out of their sight, its
 * conversation written into, the open card drawn.
 */
async function deployFix(viewport: Viewport) {
	const opened = await codingPage(
		// The harness plugin's page facet draws the `open` card.
		{ viewport, as: "outsider", conversations: true, builtIns: ["harness"] },
		async ({ pi, p3, deployFix, thing, place, role }) => {
			await role(pi, "participant");
			const vault = await place("Vault", pi);
			await role(vault, "none");
			return {
				plan: await thing(DocumentKind, "Plan", deployFix),
				secret: await thing(DocumentKind, "Secret", vault),
				address: at([pi, p3, deployFix]),
			};
		},
	);
	await present("[data-transcript]");
	const { page } = opened;
	const reader = { kind: "person", person: page.person, name: page.name } as const;
	return { ...opened, reader, writes: await written(page, opened.deployFix) };
}

for (const viewport of [PHONE, DESKTOP]) {
	const form = viewport.phone ? "phone" : "desktop";

	describe(`open on a session's page (${form})`, () => {
		it(`shows the card after the script, live and settled at the same row, with Open (${form})`, async () => {
			const { plan, reader, writes } = await deployFix(viewport);
			await writes.shown({ call: "s1", things: [plan], to: reader, step: "start" }, context);
			// Running: the live row, its card not drawn until the call is done.
			await present("[data-transcript-shown]");
			await writes.shown({ call: "s1", things: [plan], to: reader, step: "end" }, context);
			await waitFor(() => {
				assert.ok(card(plan)?.includes("Shown"), "Shown");
				assert.ok(card(plan)?.startsWith("Plan"), "named Plan");
			});
			await present(`[data-things-shown='${plan}'] [data-things-shown-open]`);
			const row = () =>
				document.querySelector<HTMLElement>("[data-transcript-shown]")?.closest<HTMLElement>("[data-row-key]")
					?.dataset.rowKey;
			const live = row();
			assert.ok(live !== undefined, "the card's row");
			// Settled: the script's result there, no slot of it left.
			await writes.shown({ call: "s1", things: [plan], to: reader, step: "settle" }, context);
			await writes.answer({ text: "Shown to you." }, context);
			await waitFor(() =>
				assert.ok(document.querySelector("[data-transcript]")?.textContent?.includes("Shown to you."), "settled"),
			);
			assert.equal(row(), live, "the same row once settled");
			assert.ok(card(plan)?.includes("Shown") && card(plan)?.startsWith("Plan"), "the card as it was");
		});

		it(`names nothing to a reader not let in on the thing (${form})`, async () => {
			// A thing of no place the reader is in: where it lives and the session both refuse.
			const { page, secret, reader, writes } = await deployFix(viewport);
			for (const step of ["start", "end", "settle"] as const)
				await writes.shown({ call: "s2", things: [secret], to: reader, step }, context);
			const unavailable = await present("[data-things-shown-unavailable]");
			assert.ok(
				unavailable.textContent?.includes("Showed something") && unavailable.textContent.includes("Not available"),
				unavailable.textContent ?? "",
			);
			await page.loaded();
			assert.ok(absent("[data-things-shown-open]"), "no Open");
		});
	});

	describe(`Things · N (${form})`, () => {
		it(`counts and lists the session's things in Things · N (${form})`, async () => {
			const { page, deployFix } = await codingPage(
				{ viewport, facets: [{ name: "coding-frame-probe", facet: codingFrameProbe }] },
				({ pi, p3 }) => ({ address: pathTo([pi, p3], "?app=roam-coding-frame-probe.app") }),
			);
			await present("[data-coding-session-header]");
			// None yet (the session's agent thing doesn't count): no button.
			await page.loaded();
			assert.ok(absent("[data-coding-things]"), "no Things · N");
			const plan = await made(page, deployFix, "Plan");
			const two = await made(page, deployFix, "Plan two");
			await waitFor(() =>
				assert.equal(document.querySelector("[data-coding-things]")?.textContent, "Things · 2", "Things · 2"),
			);
			await press(page, "[data-coding-session-header] [data-coding-things]");
			// Two documents: one row as Settings groups them, folding open in place to both.
			await press(page, "[data-coding-things-list] [data-things-kind-group]");
			await present(`[data-coding-things-list] [data-things-kind-item='${plan}']`);
			await present(`[data-coding-things-list] [data-things-kind-item='${two}']`);
			await press(page, `[data-things-row-more='${plan}']`);
			await present(`[data-things-thing-sheet='${plan}']`);
		});
	});

	describe(`a place's Settings in the coding app (${form})`, () => {
		it(`lists a place's fixed part of another kind in Settings (Things · N leaves fixed parts out) (${form})`, async () => {
			await codingPage(
				{ viewport, facets: [{ name: "fixed-probe", facet: fixedProbe }] },
				async ({ pi, place }) => ({
					address: pathTo([pi, await place("Crew", pi, Crew)], `/-/~settings?app=${CodingApp}`),
				}),
			);
			await waitFor(() =>
				assert.ok(
					[...document.querySelectorAll("[data-things-list] [data-things-row]")].some((row) =>
						row.textContent?.includes("Badge"),
					),
					"the badge listed",
				),
			);
		});
	});

	describe(`Session things in + (${form})`, () => {
		it("keeps the session's things in order, leaving out open tabs until closed", async () => {
			// A Participant of Pi: nothing to make, so an empty "+" doesn't show.
			const { page, deployFix } = await codingPage(
				{ viewport, as: "outsider" },
				async ({ pi, p3, deployFix, role }) => {
					await role(pi, "participant");
					return { address: at([pi, p3, deployFix]) };
				},
			);
			await present("[data-coding-session]");
			await page.loaded();
			assert.ok(absent("[data-coding-add]"), "no side entries or session things yet");
			const plan = await made(page, deployFix, "Plan");
			const two = await made(page, deployFix, "Document two");
			const item = (thing: string) => `[data-coding-add-thing='${thing}']`;
			async function list(first: string, ...rest: string[]) {
				await press(page, "[data-coding-add]");
				const row = await present(item(first));
				if (viewport.phone) assert.ok(page.screen.getByRole("dialog", { name: "Add" }).contains(row));
				assert.ok(page.screen.queryByText("Things here") === null);
				// The two were made one after the other: the second may still be on its way.
				await waitFor(() =>
					assert.deepEqual(
						[...document.querySelectorAll<HTMLElement>("[data-coding-add-thing]")].map(
							(row) => row.dataset.codingAddThing,
						),
						[first, ...rest],
						"only unopened things in session order",
					),
				);
			}
			async function pick(thing: string) {
				await press(page, item(thing));
				await present(`[data-coding-area='thing:${thing}']`);
				await gone("[data-coding-add-menu]");
			}
			await list(plan, two);
			await pick(plan);
			await list(two);
			await pick(two);
			await gone("[data-coding-add]");
			const close = viewport.phone ? "data-coding-chip-close" : "data-pane-close";
			await press(page, `[${close}='thing:${two}']`);
			await present("[data-coding-add]");
			await press(page, `[${close}='thing:${plan}']`);
			await list(plan, two);
		});
	});
}
