// The onboarding app's shell (`onboarding-app.tsx`, `frame.tsx`) drawn by the page host at home in a page of its own,
// on the owner's real Pi and progress (`tour-world.tsx`): a person who isn't an owner told so; the address with no track opening
// the coding track at what a Pi is made of (no first screen); a track alone corrected in place to where its owner left it (its first step when new or finished); Next
// and Back history steps (the arrows too, Right only while Next is pressable, both the field's while typing), each step reached recorded on the server, never the end (its final press is the step view's);
// a thing step's hero in its slot until its sentence could be read, then the step's control in its place, Next waiting
// until then, and placed once (Back, then Next, shows it in place); Next pressable at once on a step with nothing to
// make, waiting on a gated one (a provider and a model, the session) until it holds; a step past a gate that doesn't
// hold gone back to in place; a talking step with no head. Home's lockup and building logo are plain
// parts of the case's own here (Home's own tests draw them).

// roam-test: plugins src/api/v1/testing/faux-model-provider

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { componentOf, homePath, PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import { BuildingLogo, type BuildingLogoProps, Hero, type HeroProps } from "@earendil-works/pi-roam/v1/web/home";
import { AttachDrop, TranscriptDock } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { type ReactNode, useEffect } from "react";
import { present } from "../../../test/world-page.tsx";
import { Onboarding, OnboardingApp } from "../contract.ts";
import type { TourStep } from "../steps.ts";
import { tourPage } from "./tour-world.tsx";

/** Where the tour is at `piece`, at home. */
function at(...piece: string[]): string {
	return homePath(piece, OnboardingApp);
}

/** The page: what its address shows, drawn by the page host (as the chrome's frame draws it). */
function Page() {
	return <PageView current page={usePageView()} />;
}

/** Home's lockup as a plain header. */
function HeroProbe({ heroRef }: HeroProps) {
	return <header data-hero="" ref={heroRef} />;
}

/** Home's building logo as a plain canvas, built at once (as with reduced motion). */
function BuildingLogoProbe({ built, onBuilt }: BuildingLogoProps) {
	useEffect(() => onBuilt(), [onBuilt]);
	return <canvas data-building={built ? "built" : "builds"} />;
}

/** What the page shows: the frame's step, whether it talks, the head's heading, the card's words, its slot, its Next. */
function shown() {
	const next = document.querySelector<HTMLButtonElement>("[data-tour-next]");
	const frame = document.querySelector<HTMLElement>("[data-tour-frame]");
	return {
		frame: frame?.dataset.tourFrame ?? null,
		talking: frame?.dataset.talking !== undefined,
		heading: document.querySelector("[data-tour-heading]")?.textContent ?? null,
		card: document.querySelector<HTMLElement>("[data-tour-card]")?.dataset.tourCard ?? null,
		sentence: document.querySelector("[data-tour-sentence]")?.textContent ?? null,
		caption: document.querySelector("[data-tour-caption]")?.textContent ?? null,
		slot: document.querySelector<HTMLElement>("[data-tour-slot]")?.dataset.tourSlot ?? null,
		next: next === null ? "none" : next.disabled ? "waits" : "goes",
	};
}

/** The calls the tour made on the owner's onboarding since `before`, method and arguments. */
const onboardingCalls = (page: ComponentPage, before: number) =>
	page.calls.log
		.slice(before)
		.filter(({ contract }) => contract === Onboarding.name)
		.map(({ method, args }) => [method, ...args]);

/** What the tour asked of the owner's onboarding since `before`, each once: `<method> <step>`. */
const asked = (page: ComponentPage, before: number) => [
	...new Set(
		onboardingCalls(page, before).map(([method, args]) =>
			[method, (args as { readonly step?: TourStep }).step ?? ""].join(" ").trim(),
		),
	),
];

/** Waits until the tour shows `step`'s card with its Next as `next` says, where it says. */
const shows = (step: TourStep, next?: "goes" | "waits" | "none") =>
	waitFor(() => {
		const now = shown();
		assert.deepEqual([now.card, next === undefined ? undefined : now.next], [step, next]);
	});

describe("the onboarding app's shell", () => {
	/**
	 * The page at `address` for an owner (or not), a provider and a model there unless said; the owner left the coding
	 * track at `left`, its session made (`session`), and finished it, where the case says so.
	 */
	async function opened(
		address: string,
		{
			left,
			session: made = false,
			finished = false,
			owner = true,
			provider = true,
			model = true,
		}: {
			left?: TourStep;
			session?: boolean;
			finished?: boolean;
			owner?: boolean;
			provider?: boolean;
			model?: boolean;
		} = {},
	) {
		const { page } = await tourPage(
			{
				as: owner ? "owner" : "viewer",
				provider: provider ? "OpenRouter" : null,
				model: owner && model,
				builtIns: ["things", "home", "transcript", "preferences", "onboarding"],
				components: [
					// The title bar's items in place: the chrome's bar is no part of this page.
					componentOf(TitleBarItem, ({ children }: { readonly children: ReactNode }) => children),
					componentOf(Hero, HeroProbe, { replaces: true }),
					componentOf(BuildingLogo, BuildingLogoProbe, { replaces: true }),
					// The chat's frame as its children: the transcript plugin's parts are their own tests'.
					componentOf(AttachDrop, ({ children }: { readonly children: ReactNode }) => children, {
						replaces: true,
					}),
					componentOf(TranscriptDock, ({ children }: { readonly children: ReactNode }) => children, {
						replaces: true,
					}),
				],
			},
			async () => ({ address }),
		);
		let session: WorkspaceId | undefined;
		if (left !== undefined || made) {
			const mine = await page.host.get(Onboarding, {}, context);
			if (made) session = await mine.open({ track: "coding" }, context);
			if (left !== undefined) await mine.reach({ track: "coding", step: left }, context);
			if (finished) await mine.finish({ track: "coding" }, context);
		}
		const before = page.calls.log.length;
		page.render(<Page />);
		return { page, session, before };
	}

	it("tells a person who isn't an owner that only owners take the tour", async () => {
		const { page } = await opened(at(), { owner: false });
		await page.screen.findByText("Only owners can take this tour.");
		await page.loaded();
		assert.ok(document.querySelector("[data-tour-frame]") === null, "no tour");
	});

	it("opens the coding track at what a Pi is made of in place of the first screen", async () => {
		const { page } = await opened(at());
		await shows("things");
		assert.deepEqual(page.moves, [
			{ kind: "replace", to: at("coding") },
			{ kind: "replace", to: at("coding", "things") },
		]);
	});

	it("fills a track alone in place: where its owner left it", async () => {
		const { page } = await opened(at("coding"), { left: "tools" });
		await shows("tools");
		assert.deepEqual(page.moves.at(-1), { kind: "replace", to: at("coding", "tools") });
	});

	it("fills a track alone in place: the first step when finished", async () => {
		const { page } = await opened(at("coding"), { left: "anywhere", finished: true });
		await shows("things");
		assert.deepEqual(page.moves.at(-1), { kind: "replace", to: at("coding", "things") });
	});

	it("steps with Next and Back, and records each step reached on the server", async () => {
		const { page, before } = await opened(at("coding", "places"), { left: "places" });
		await shows("places", "goes");
		assert.equal(shown().sentence, "Things live in places. Global is your first.");
		await page.loaded();
		const moves = page.moves.length;
		await page.user.click(await present("[data-tour-next]"));
		await shows("session");
		await page.loaded();
		// The same object throughout: it says the session step before it says this one again.
		const mine = await page.host.get(Onboarding, {}, context);
		await waitFor(() => assert.equal(mine.tracks.value[0]?.step, "session", "the server has the step reached"));
		await page.user.click(await present("[data-tour-back]"));
		await shows("places");
		assert.deepEqual(page.moves.slice(moves), [
			{ kind: "push", to: at("coding", "session") },
			{ kind: "push", to: at("coding", "places") },
		]);
		// The session step makes the track's session on arrival (its view's `openSession`): an `open` among them.
		await waitFor(() =>
			assert.deepEqual(
				onboardingCalls(page, before).filter(([method]) => method === "reach"),
				[
					["reach", { track: "coding", step: "session" }],
					["reach", { track: "coding", step: "places" }],
				],
			),
		);
		await waitFor(() => assert.equal(mine.tracks.value[0]?.step, "places", "the server has it"));
	});

	it("steps with the arrows, Right only while Next is pressable, and leaves them to a text field", async () => {
		const { page } = await opened(at("coding", "places"), { left: "places" });
		// The session step's session, still being made while the case is on that step.
		const open = page.calls.hold(Onboarding, "open");
		await shows("places", "goes");
		// Typing: the arrows are the field's.
		const field = document.body.appendChild(document.createElement("input"));
		field.focus();
		await page.user.keyboard("{ArrowRight}");
		await page.user.keyboard("{ArrowLeft}");
		assert.equal(shown().card, "places");
		field.remove();
		document.body.focus();
		await page.user.keyboard("{ArrowRight}");
		// The session step waits on its session: Right goes nowhere there.
		await shows("session", "waits");
		await open.made;
		await page.user.keyboard("{ArrowRight}");
		assert.equal(shown().card, "session");
		await page.user.keyboard("{ArrowLeft}");
		await shows("places");
		open.release();
	});

	it("records the last step reached but no end: the track's final press records that", async () => {
		const { page, before } = await opened(at("coding", "anywhere"), { left: "make", session: true });
		// A step written twice on arrival is one write: StrictMode replays the effect.
		await waitFor(() => assert.deepEqual(asked(page, before), ["reach anywhere"], "anywhere reached"));
		await page.loaded();
		assert.deepEqual(asked(page, before), ["reach anywhere"], "only reached");
		assert.equal(shown().next, "none", "no Next on the last step");
	});

	it("shows a thing step's hero until its sentence could be read, then its control in the slot, Next pressable all along", async () => {
		await opened(at("coding", "skills"));
		await shows("skills");
		assert.deepEqual([shown().slot, shown().next, shown().caption], ["hero", "goes", null]);
		assert.ok(document.querySelector('[data-tour-hero="skills"]') !== null, "the hero");
		// "Skills give your agents know-how.": five words, 2.5 s to read.
		await waitFor(() => assert.equal(shown().slot, "placed"));
		assert.equal(shown().next, "goes");
		assert.ok(shown().caption?.startsWith("Each skill is a folder"), "its caption once placed");
		assert.ok(document.querySelector("[data-tour-hero]") === null, "the hero gone into the box");
	});

	it("lets Next go on at once from a step with nothing to make", async () => {
		await opened(at("coding", "places"));
		await shows("places", "goes");
	});

	it("keeps Next waiting on the session step until the session is live", async () => {
		const { page } = await opened(at("coding", "session"));
		const open = page.calls.hold(Onboarding, "open");
		await open.made;
		await shows("session", "waits");
		open.release();
		await shows("session", "goes");
	});

	it("keeps Next waiting on the provider step while no provider is connected", async () => {
		const { page } = await opened(at("coding", "provider"), { provider: false });
		await shows("provider", "waits");
		await page.loaded();
		assert.equal(shown().next, "waits");
	});

	it("keeps Next waiting on the provider step while no model is chosen", async () => {
		const { page } = await opened(at("coding", "provider"), { model: false });
		await shows("provider", "waits");
		await page.loaded();
		assert.equal(shown().next, "waits");
	});

	it("lets Next go on from the provider step once a provider and a model are chosen", async () => {
		await opened(at("coding", "provider"));
		await shows("provider", "goes");
	});

	it("goes back in place to the first step whose gate doesn't hold: a step is reached only through it", async () => {
		const { page } = await opened(at("coding", "tools"), { model: false });
		await shows("provider", "waits");
		assert.deepEqual(page.moves.at(-1), { kind: "replace", to: at("coding", "provider") });
	});

	it("places a thing once: Back, then Next shows it in the box, its hero not again", async () => {
		const { page } = await opened(at("coding", "skills"));
		await waitFor(() => assert.equal(shown().slot, "hero"));
		await waitFor(() => assert.equal(shown().slot, "placed"));
		await page.user.click(await present("[data-tour-back]"));
		await shows("agents");
		assert.equal(shown().slot, "placed", "a step before the furthest: in place");
		await page.user.click(await present("[data-tour-next]"));
		await shows("skills");
		assert.equal(shown().slot, "placed", "placed already: no hero");
		assert.ok(document.querySelector("[data-tour-hero]") === null, "no hero again");
	});

	it("talks on the make step once the session is live: no head, no card and no Next, only the session", async () => {
		const { page } = await opened(at("coding", "make"), { left: "make", session: true });
		await waitFor(() => assert.ok(shown().talking, "talking"));
		await page.loaded();
		assert.deepEqual([shown().sentence, shown().next], [null, "none"]);
		// The frame keeps the head's room, unseen (`data-tour-room-head`): no head shows.
		assert.ok(document.querySelector("[data-hero]:not([data-tour-room-head] *)") === null, "no head");
	});

	it("ends in the phone: the bar's End the tour opens the session in Coding and records the end", async () => {
		const { page, session, before } = await opened(at("coding", "anywhere"), { left: "anywhere", session: true });
		await present("[data-tour-phone] [data-tour-sheet] [data-tour-card]");
		const end = page.screen.getByRole("link", { name: "End the tour" });
		assert.equal(shown().next, "none");
		assert.ok(document.querySelector("[data-tour-back]") === null, "no Back");
		assert.match(end.getAttribute("href") ?? "", new RegExp(session!));
		await page.user.click(end);
		await waitFor(() => assert.ok(asked(page, before).includes("finish"), "finished"));
		const mine = await page.host.get(Onboarding, {}, context);
		await waitFor(() => assert.equal(mine.tracks.value[0]?.finished, true, "the server has it"));
	});

	it("ends in Coding on Escape at the last step once asked, recording the end", async () => {
		const { page, session, before } = await opened(at("coding", "anywhere"), { left: "anywhere", session: true });
		await present("[data-tour-phone]");
		await page.user.keyboard("{Escape}");
		await page.user.click(await page.screen.findByRole("button", { name: "Leave" }));
		// Where it goes, by the move it made: this page has no coding app, so the page host puts the session's own view in
		// that address's place as soon as it has the session.
		const coding = { kind: "push", to: `/at/w/${session}?app=${CodingApp}` };
		await waitFor(() => {
			assert.ok(asked(page, before).includes("finish"), "finished");
			assert.deepEqual(
				page.moves.filter(({ to }) => to.includes(CodingApp)),
				[coding],
			);
		});
	});

	it("ends to Home on End the tour at once before the last step, and on Escape once asked", async () => {
		const { page } = await opened(at("coding", "places"));
		const close = await page.screen.findByRole("link", { name: "End the tour" });
		assert.match(close.getAttribute("href") ?? "", /home/);
		await page.user.keyboard("{Escape}");
		await page.screen.findByText("Leave the tour?");
		await page.user.click(page.screen.getByRole("button", { name: "Cancel" }));
		await waitFor(() => assert.ok(page.screen.queryByText("Leave the tour?") === null, "the confirm closed"));
	});
});
