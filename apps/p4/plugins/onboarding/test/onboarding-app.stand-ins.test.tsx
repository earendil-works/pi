// The onboarding app's shell (`onboarding-app.tsx`, `frame.tsx`) drawn by the page host at home on page stand-ins, the
// owner's progress served as the server would: a person who isn't an owner told so; the first screen as the head alone
// (the logo building itself, then "This is your Pi." and the box, no card), shown built when the tour was opened at a
// later step; a track alone corrected in place to where its owner left it (its first step when new or finished); Next
// and Back history steps, each step reached recorded on the server, never the end (its final press is the step view's);
// a thing step's hero in its slot until its sentence could be read, then the step's control in its place, Next waiting
// until then; Next waiting in the coding track on a gated step not made yet, never in the craft track; the craft track
// in its own words, Back from screen 3 on; a talking step with no head; Start over asked, then the server's `startOver`
// and the track's first screen in the question's entry. Home's lockup and building logo are stand-ins here (Home's own
// tests draw them).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { isDeepStrictEqual } from "node:util";
import { allow, constant, BACKGROUND_CONTEXT as context, ordered } from "@earendil-works/p4/v1";
import { ListedProvider, ModelProviderV5, SessionModels } from "@earendil-works/p4/v1/providers";
import { FIRST_DEFAULTS, SessionDefaultsKind, SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { ids } from "@earendil-works/p4/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	type StandInPlace,
	standIn,
	standInRows,
	standInValue,
} from "@earendil-works/p4/v1/testing/page";
import { componentOf, homePath, PageView, usePageView } from "@earendil-works/p4/v1/web";
import { TitleBarItem } from "@earendil-works/p4/v1/web/chrome";
import { BuildingLogo, type BuildingLogoProps, Hero, type HeroProps } from "@earendil-works/p4/v1/web/home";
import { AttachDrop, TranscriptDock } from "@earendil-works/p4/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { type ReactNode, useEffect } from "react";
import { Onboarding, OnboardingApp, type TrackProgress } from "../contract.ts";
import onboardingWeb from "../web.tsx";

const pi = ids.workspace("pi");
const session = ids.workspace("session");
const anna = ids.person("anna");
const PROVIDER = ids.thing("openrouter", ModelProviderV5);

/** The models a new session's agents get at Pi: one provider (`provider`), or none; the list whole. */
function models(provider: boolean): StandIn {
	return {
		serve: (host) => {
			const listed = standInRows(
				"listed",
				ordered(ListedProvider, { key: ["provider"], order: ["at"] }),
				provider ? [{ provider: PROVIDER, name: "OpenRouter", at: 0 }] : [],
			);
			listed.serve(host);
			host.serve(
				SessionModels,
				(_params, _principal, _admitted, self) => ({
					complete: constant(true),
					providers: constant(provider ? [PROVIDER] : []),
					listed: listed.list(self, "listed").value,
					definition: async () => null,
					list: async () => [],
					typed: async () => [],
				}),
				{ admit: () => constant(allow({})) },
			);
		},
	};
}

/** Global's defaults, naming no model. */
const DEFAULTS = standIn(SessionDefaultsKind, () => ({
	defaults: () => constant(FIRST_DEFAULTS),
	setFields: async () => FIRST_DEFAULTS,
}));

/**
 * The owner's onboarding as the server serves it: `tracks` the test seeds, each call recorded and applied as the
 * server applies it (a step reached, the end, a track forgotten).
 */
function onboarding(tracks: readonly TrackProgress[]): StandIn {
	const value = standInValue<TrackProgress[]>([...tracks]);
	const changed = (track: TrackProgress["track"], change: (row: TrackProgress) => TrackProgress) => {
		const row = value.value.find((each) => each.track === track) ?? {
			track,
			workspace: null,
			step: "provider",
			finished: false,
		};
		value.set([...value.value.filter((each) => each.track !== track), change(row)]);
	};
	return {
		serve: (host, calls) => {
			host.serve(
				Onboarding,
				(_params, _principal, _admitted, self) => ({
					tracks: value.watch(self),
					open: async (args) => {
						calls.record({ contract: Onboarding.name, params: {}, method: "open", args });
						return ids.workspace("session");
					},
					reach: async (args) => {
						calls.record({ contract: Onboarding.name, params: {}, method: "reach", args });
						changed(args.track, (row) => ({ ...row, step: args.step }));
						return null;
					},
					finish: async (args) => {
						calls.record({ contract: Onboarding.name, params: {}, method: "finish", args });
						changed(args.track, (row) => ({ ...row, finished: true }));
						return null;
					},
					startOver: async (args) => {
						calls.record({ contract: Onboarding.name, params: {}, method: "startOver", args });
						value.set(value.value.filter((each) => each.track !== args.track));
						return null;
					},
				}),
				{ admit: () => constant(allow({})) },
			);
		},
	};
}

/** Where the tour is at `piece`, at home. */
function at(...piece: string[]): string {
	return homePath(piece, OnboardingApp);
}

/** The page: what its address shows, drawn by the page host (as the chrome's frame draws it). */
function Page() {
	return <PageView current page={usePageView()} />;
}

/** Home's lockup as a plain header. */
function HeroStandIn({ heroRef }: HeroProps) {
	return <header data-hero="" ref={heroRef} />;
}

/** Home's building logo as a plain canvas, built at once (as with reduced motion). */
function BuildingLogoStandIn({ built, onBuilt }: BuildingLogoProps) {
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

/** The calls the page made on the owner's onboarding, method and arguments. */
function onboardingCalls(page: PageStandIns) {
	return page.log.calls
		.filter((call) => call.contract === Onboarding.name)
		.map(({ method, args }) => ({ method, args }));
}

describe("the onboarding app's shell", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	/** The page at `address` for an owner (or not), the owner's progress `tracks`. */
	async function opened(
		address: string,
		{
			tracks = [],
			owner = true,
			provider = true,
			children = [],
		}: {
			tracks?: readonly TrackProgress[];
			owner?: boolean;
			provider?: boolean;
			children?: readonly StandInPlace[];
		} = {},
	): Promise<PageStandIns> {
		page = await pageStandIns(
			{
				as: { person: anna, name: "Anna", owner },
				tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root", children },
				serve: [models(provider), DEFAULTS, onboarding(tracks)],
				builtIns: ["things"],
				facets: [{ name: "onboarding", facet: onboardingWeb }],
				components: [
					// The title bar's items in place: the chrome's bar is no part of this page.
					componentOf(TitleBarItem, ({ children }: { readonly children: ReactNode }) => children),
					componentOf(Hero, HeroStandIn),
					componentOf(BuildingLogo, BuildingLogoStandIn),
					// The chat's frame as its children: the transcript plugin's parts are their own tests'.
					componentOf(AttachDrop, ({ children }: { readonly children: ReactNode }) => children),
					componentOf(TranscriptDock, ({ children }: { readonly children: ReactNode }) => children),
				],
				address,
			},
			context,
		);
		// jsdom has no Web Animations: each is done at once, as Home's motion (the steps' and the strip's) awaits them.
		Element.prototype.animate = doneAtOnce;
		page.render(<Page />);
		return page;
	}

	it("tells a person who isn't an owner that only owners take the tour", async () => {
		const tour = await opened(at(), { owner: false });
		await tour.screen.findByText("Only owners can take this tour.");
		assert.ok(document.querySelector("[data-tour-frame]") === null, "no tour");
	});

	it("shows the first screen as the head alone: the logo building, This is your Pi., the box, no card and no Next", async () => {
		await opened(at());
		await waitFor(() => assert.equal(shown().frame, "logo"));
		assert.deepEqual([shown().heading, shown().card, shown().next], ["This is your Pi.", null, "none"]);
		assert.equal(document.querySelector<HTMLElement>("[data-building]")?.dataset.building, "builds", "it builds");
		await waitFor(() => assert.ok(document.querySelector("[data-tour-frame][data-built]") !== null, "built"));
		assert.ok(document.querySelector("[data-tour-box]") !== null, "the box");
	});

	it("fills a track alone in place: where its owner left it, the first step when new or finished", async () => {
		const left = await opened(at("coding"), {
			tracks: [{ track: "coding", workspace: null, step: "tools", finished: false }],
		});
		await waitFor(() => assert.equal(shown().card, "tools"));
		assert.deepEqual(left.log.moves.at(-1), { kind: "replace", to: at("coding", "tools") });
		await left.close(context);
		page = undefined;
		const done = await opened(at("craft"), {
			tracks: [{ track: "craft", workspace: null, step: "plugins", finished: true }],
		});
		await waitFor(() => assert.equal(shown().card, "provider"));
		assert.deepEqual(done.log.moves.at(-1), { kind: "replace", to: at("craft", "provider") });
	});

	it("steps with Next and Back, and records each step reached on the server", async () => {
		const tour = await opened(at("coding", "places"), {
			tracks: [{ track: "coding", workspace: null, step: "places", finished: false }],
		});
		await waitFor(() => assert.equal(shown().next, "goes"));
		assert.equal(shown().sentence, "Things live in places. Global is your first.");
		const before = tour.log.moves.length;
		await tour.user.click(document.querySelector<HTMLElement>("[data-tour-next]")!);
		await waitFor(() => assert.equal(shown().card, "session"));
		await tour.user.click(document.querySelector<HTMLElement>("[data-tour-back]")!);
		await waitFor(() => assert.equal(shown().card, "places"));
		assert.deepEqual(tour.log.moves.slice(before), [
			{ kind: "push", to: at("coding", "session") },
			{ kind: "push", to: at("coding", "places") },
		]);
		// The session step makes the track's session on arrival (its view's `openSession`): an `open` among them.
		await waitFor(
			() =>
				assert.deepEqual(
					onboardingCalls(tour).filter((call) => call.method === "reach"),
					[
						{ method: "reach", args: { track: "coding", step: "session" } },
						{ method: "reach", args: { track: "coding", step: "places" } },
					],
				),
			{ timeout: 4000 },
		);
	});

	it("records the last step reached but no end: the track's final press records that", async () => {
		const tour = await opened(at("coding", "plugins"), {
			tracks: [{ track: "coding", workspace: null, step: "share", finished: false }],
		});
		await waitFor(() =>
			assert.ok(
				onboardingCalls(tour).some((call) =>
					isDeepStrictEqual(call, { method: "reach", args: { track: "coding", step: "plugins" } }),
				),
				"plugins reached",
			),
		);
		assert.ok(
			onboardingCalls(tour).every((call) => call.method === "reach"),
			"only reached (a step written twice on arrival is one write: StrictMode replays the effect)",
		);
		assert.equal(shown().next, "none", "no Next on the last step");
	});

	it("shows a thing step's hero until its sentence could be read, then its control in the slot, Next waiting until then", async () => {
		await opened(at("coding", "skills"));
		await waitFor(() => assert.equal(shown().card, "skills"));
		assert.deepEqual([shown().slot, shown().next, shown().caption], ["hero", "waits", null]);
		assert.ok(document.querySelector('[data-tour-hero="skills"]') !== null, "the hero");
		// "Skills give your agents know-how.": five words, 2.5 s to read.
		await waitFor(() => assert.equal(shown().slot, "placed"), { timeout: 4000 });
		assert.equal(shown().next, "goes");
		assert.ok(shown().caption?.startsWith("Each skill is a folder"), "its caption once placed");
		assert.ok(document.querySelector("[data-tour-hero]") === null, "the hero gone into the box");
	});

	it("waits with Next in the coding track on a gated step not made yet, never in the craft track", async () => {
		await opened(at("coding", "session"));
		await waitFor(() => assert.deepEqual([shown().card, shown().next], ["session", "waits"]));
		await page?.close(context);
		page = undefined;
		await opened(at("craft", "session"));
		await waitFor(() => assert.deepEqual([shown().card, shown().next], ["session", "goes"]));
	});

	it("says the craft track's own words, with Back from screen 3 on", async () => {
		await opened(at("craft", "provider"));
		await waitFor(() => assert.equal(shown().card, "provider"));
		assert.ok(document.querySelector("[data-tour-back]") === null, "no Back on screen 2");
		await page?.close(context);
		page = undefined;
		await opened(at("craft", "session"));
		await waitFor(() => assert.equal(shown().sentence, "Your first session, with its agent."));
		assert.ok(document.querySelector("[data-tour-back]") !== null, "Back on screen 4");
	});

	it("talks on a talking step once the session is live: no head, the session in the card, Next still shown", async () => {
		await opened(at("coding", "ask"), {
			tracks: [{ track: "coding", workspace: session, step: "ask", finished: false }],
			children: [{ workspace: session, kind: SessionWorkspace.name, name: "My first session" }],
		});
		await waitFor(() => assert.ok(shown().talking, "talking"), { timeout: 4000 });
		assert.deepEqual([shown().sentence, shown().next], ["Ask it what it can do.", "goes"]);
		assert.ok(document.querySelector("[data-hero]") === null, "no head");
	});

	it("starts over: asks, then the server starts the track over, and its first screen shows", async () => {
		const tour = await opened(at("craft", "places"), {
			tracks: [{ track: "craft", workspace: null, step: "places", finished: false }],
		});
		await waitFor(() => assert.equal(shown().card, "places"));
		await tour.user.click(document.querySelector<HTMLElement>("[data-tour-start-over]")!);
		const go = await waitFor(() => {
			const button = document.querySelector<HTMLElement>("[data-things-confirm-go]");
			assert.ok(button !== null, "the question asked");
			return button;
		});
		await tour.user.click(go);
		await waitFor(() => assert.equal(shown().frame, "logo"));
		assert.equal(
			document.querySelector<HTMLElement>("[data-building]")?.dataset.building,
			"built",
			"shown built: the tour was opened at a later step",
		);
		assert.deepEqual(
			onboardingCalls(tour).filter((call) => call.method === "startOver"),
			[{ method: "startOver", args: { track: "craft" } }],
		);
		// From the open question: the move takes the question's entry (page.md "Back and history").
		assert.deepEqual(tour.log.moves.at(-1), { kind: "replace", to: at("craft", "logo") });
	});
});

/** An animation done at once (jsdom has none): its `finished` resolved. */
function doneAtOnce(this: Element): Animation {
	const done: Pick<Animation, "finished" | "cancel" | "effect"> = {
		get finished() {
			return Promise.resolve(animation);
		},
		cancel: () => undefined,
		effect: null,
	};
	// Home's motion reads only `finished`, `cancel` and `effect` of an animation.
	const animation = done as Animation;
	return animation;
}
