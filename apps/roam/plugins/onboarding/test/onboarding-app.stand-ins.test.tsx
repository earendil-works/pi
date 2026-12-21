// The onboarding app's shell (`onboarding-app.tsx`, `frame.tsx`) drawn by the page host at home on page stand-ins, the
// owner's progress served as the server would: a person who isn't an owner told so; the address with no track opening
// the coding track at what a Pi is made of (no first screen); a track alone corrected in place to where its owner left it (its first step when new or finished); Next
// and Back history steps (the arrows too, Right only while Next is pressable, both the field's while typing), each step reached recorded on the server, never the end (its final press is the step view's);
// a thing step's hero in its slot until its sentence could be read, then the step's control in its place, Next waiting
// until then, and placed once (Back, then Next, shows it in place); Next pressable at once on a step with nothing to
// make, waiting on a gated one (a provider and a model, the session) until it holds; a step past a gate that doesn't
// hold gone back to in place; a talking step with no head. Home's lockup and building logo are stand-ins
// here (Home's own tests draw them).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { isDeepStrictEqual } from "node:util";
import { allow, constant, BACKGROUND_CONTEXT as context, ordered } from "@earendil-works/pi-roam/v1";
import { ListedProvider, ModelProviderV5, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { AgentKind, FIRST_DEFAULTS, SessionDefaultsKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	type StandInPlace,
	type StandInThing,
	standIn,
	standInRows,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import { componentOf, homePath, PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import { BuildingLogo, type BuildingLogoProps, Hero, type HeroProps } from "@earendil-works/pi-roam/v1/web/home";
import { AttachDrop, TranscriptDock } from "@earendil-works/pi-roam/v1/web/transcript";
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

/** Global holding the provider (OpenRouter) and the Session defaults, as once a provider is connected. */
const CONNECTED: readonly StandInThing[] = [
	{
		thing: PROVIDER,
		kind: ids.kind("pi.providers.openrouter"),
		name: "OpenRouter",
		ticks: ["read", "edit"],
		implements: ModelProviderV5.name,
	},
	{ thing: ids.thing("defaults"), kind: SessionDefaultsKind.name, name: "Session defaults", ticks: ["read", "edit"] },
];

/** The tour's session, live, its agent living in it. */
const LIVE: StandInPlace = {
	workspace: session,
	kind: SessionWorkspace.name,
	name: "My first session",
	things: [{ thing: ids.thing("agent", AgentKind), kind: AgentKind.name, name: "Agent", ticks: ["read"] }],
};

/** Global's defaults, naming the provider's model when `model`, else none. */
function defaults(model: boolean): StandIn {
	const value = model
		? { ...FIRST_DEFAULTS, model: { provider: PROVIDER, model: ids.model("m"), thinking: "medium" as const } }
		: FIRST_DEFAULTS;
	return standIn(SessionDefaultsKind, () => ({
		defaults: () => constant(value),
		setFields: async () => value,
	}));
}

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
			model = true,
			children = [],
			things = CONNECTED,
		}: {
			tracks?: readonly TrackProgress[];
			owner?: boolean;
			provider?: boolean;
			model?: boolean;
			children?: readonly StandInPlace[];
			things?: readonly StandInThing[];
		} = {},
	): Promise<PageStandIns> {
		page = await pageStandIns(
			{
				as: { person: anna, name: "Anna", owner },
				tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root", children, things },
				serve: [models(provider), defaults(model), onboarding(tracks)],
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

	it("opens the coding track at what a Pi is made of in place of the first screen", async () => {
		const tour = await opened(at());
		await waitFor(() => assert.equal(shown().card, "things"));
		assert.deepEqual(tour.log.moves.slice(-2), [
			{ kind: "replace", to: at("coding") },
			{ kind: "replace", to: at("coding", "things") },
		]);
	});

	it("fills a track alone in place: where its owner left it, the first step when new or finished", async () => {
		const left = await opened(at("coding"), {
			tracks: [{ track: "coding", workspace: null, step: "tools", finished: false }],
		});
		await waitFor(() => assert.equal(shown().card, "tools"));
		assert.deepEqual(left.log.moves.at(-1), { kind: "replace", to: at("coding", "tools") });
		await left.close(context);
		page = undefined;
		const done = await opened(at("coding"), {
			tracks: [{ track: "coding", workspace: null, step: "anywhere", finished: true }],
		});
		await waitFor(() => assert.equal(shown().card, "things"));
		assert.deepEqual(done.log.moves.at(-1), { kind: "replace", to: at("coding", "things") });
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

	it("steps with the arrows, Right only while Next is pressable, and leaves them to a text field", async () => {
		const tour = await opened(at("coding", "places"), {
			tracks: [{ track: "coding", workspace: null, step: "places", finished: false }],
		});
		await waitFor(() => assert.equal(shown().next, "goes"));
		// Typing: the arrows are the field's.
		const field = document.body.appendChild(document.createElement("input"));
		field.focus();
		await tour.user.keyboard("{ArrowRight}");
		await tour.user.keyboard("{ArrowLeft}");
		assert.equal(shown().card, "places");
		field.remove();
		document.body.focus();
		await tour.user.keyboard("{ArrowRight}");
		// The session step waits on its session: Right goes nowhere there.
		await waitFor(() => assert.deepEqual([shown().card, shown().next], ["session", "waits"]));
		await tour.user.keyboard("{ArrowRight}");
		assert.equal(shown().card, "session");
		await tour.user.keyboard("{ArrowLeft}");
		await waitFor(() => assert.equal(shown().card, "places"));
	});

	it("records the last step reached but no end: the track's final press records that", async () => {
		const tour = await opened(at("coding", "anywhere"), {
			tracks: [{ track: "coding", workspace: null, step: "make", finished: false }],
		});
		await waitFor(() =>
			assert.ok(
				onboardingCalls(tour).some((call) =>
					isDeepStrictEqual(call, { method: "reach", args: { track: "coding", step: "anywhere" } }),
				),
				"anywhere reached",
			),
		);
		assert.ok(
			onboardingCalls(tour).every((call) => call.method === "reach"),
			"only reached (a step written twice on arrival is one write: StrictMode replays the effect)",
		);
		assert.equal(shown().next, "none", "no Next on the last step");
	});

	it("shows a thing step's hero until its sentence could be read, then its control in the slot, Next pressable all along", async () => {
		await opened(at("coding", "skills"));
		await waitFor(() => assert.equal(shown().card, "skills"));
		assert.deepEqual([shown().slot, shown().next, shown().caption], ["hero", "goes", null]);
		assert.ok(document.querySelector('[data-tour-hero="skills"]') !== null, "the hero");
		// "Skills give your agents know-how.": five words, 2.5 s to read.
		await waitFor(() => assert.equal(shown().slot, "placed"), { timeout: 4000 });
		assert.equal(shown().next, "goes");
		assert.ok(shown().caption?.startsWith("Each skill is a folder"), "its caption once placed");
		assert.ok(document.querySelector("[data-tour-hero]") === null, "the hero gone into the box");
	});

	it("lets Next go on at once from a step with nothing to make", async () => {
		await opened(at("coding", "places"));
		await waitFor(() => assert.deepEqual([shown().card, shown().next], ["places", "goes"]));
	});

	it("keeps Next waiting on the session step until the session is live", async () => {
		await opened(at("coding", "session"));
		await waitFor(() => assert.deepEqual([shown().card, shown().next], ["session", "waits"]));
	});

	it("keeps Next waiting on the provider step while no provider is connected", async () => {
		await opened(at("coding", "provider"), { provider: false, model: false, things: [] });
		await waitFor(() => assert.deepEqual([shown().card, shown().next], ["provider", "waits"]));
	});

	it("keeps Next waiting on the provider step while no model is chosen", async () => {
		await opened(at("coding", "provider"), { model: false });
		await waitFor(() => assert.deepEqual([shown().card, shown().next], ["provider", "waits"]));
	});

	it("lets Next go on from the provider step once a provider and a model are chosen", async () => {
		await opened(at("coding", "provider"));
		await waitFor(() => assert.deepEqual([shown().card, shown().next], ["provider", "goes"]));
	});

	it("goes back in place to the first step whose gate doesn't hold: a step is reached only through it", async () => {
		const tour = await opened(at("coding", "tools"), { model: false });
		await waitFor(() => assert.equal(shown().card, "provider"));
		assert.deepEqual(tour.log.moves.at(-1), { kind: "replace", to: at("coding", "provider") });
		assert.equal(shown().next, "waits");
	});

	it("places a thing once: Back, then Next shows it in the box, its hero not again", async () => {
		const tour = await opened(at("coding", "skills"));
		await waitFor(() => assert.equal(shown().slot, "hero"));
		await waitFor(() => assert.equal(shown().slot, "placed"), { timeout: 4000 });
		await tour.user.click(document.querySelector<HTMLElement>("[data-tour-back]")!);
		await waitFor(() => assert.equal(shown().card, "agents"));
		assert.equal(shown().slot, "placed", "a step before the furthest: in place");
		await tour.user.click(document.querySelector<HTMLElement>("[data-tour-next]")!);
		await waitFor(() => assert.equal(shown().card, "skills"));
		assert.equal(shown().slot, "placed", "placed already: no hero");
		assert.ok(document.querySelector("[data-tour-hero]") === null, "no hero again");
	});

	it("talks on the make step once the session is live: no head, no card and no Next, only the session", async () => {
		await opened(at("coding", "make"), {
			tracks: [{ track: "coding", workspace: session, step: "make", finished: false }],
			children: [LIVE],
		});
		await waitFor(() => assert.ok(shown().talking, "talking"), { timeout: 4000 });
		assert.deepEqual([shown().sentence, shown().next], [null, "none"]);
		// The frame keeps the head's room, unseen (`data-tour-room-head`): no head shows.
		assert.ok(document.querySelector("[data-hero]:not([data-tour-room-head] *)") === null, "no head");
	});

	it("ends in the phone: the bar's End the tour opens the session in Coding and records the end", async () => {
		const tour = await opened(at("coding", "anywhere"), {
			tracks: [{ track: "coding", workspace: session, step: "anywhere", finished: false }],
			children: [LIVE],
		});
		await waitFor(
			() =>
				assert.ok(
					document.querySelector("[data-tour-phone] [data-tour-sheet] [data-tour-card]") !== null,
					"the card in the sheet",
				),
			{ timeout: 4000 },
		);
		const end = tour.screen.getByRole("link", { name: "End the tour" });
		assert.equal(shown().next, "none");
		assert.ok(document.querySelector("[data-tour-back]") === null, "no Back");
		assert.match(end.getAttribute("href") ?? "", /session/);
		await tour.user.click(end);
		await waitFor(() =>
			assert.ok(
				onboardingCalls(tour).some((call) => call.method === "finish"),
				"finished",
			),
		);
	});

	it("ends in Coding on Escape at the last step once asked, recording the end", async () => {
		const tour = await opened(at("coding", "anywhere"), {
			tracks: [{ track: "coding", workspace: session, step: "anywhere", finished: false }],
			children: [LIVE],
		});
		await waitFor(() => assert.ok(document.querySelector("[data-tour-phone]") !== null, "the phone"), {
			timeout: 4000,
		});
		await tour.user.keyboard("{Escape}");
		await tour.user.click(await waitFor(() => tour.screen.getByRole("button", { name: "Leave" })));
		await waitFor(() => {
			assert.ok(
				onboardingCalls(tour).some((call) => call.method === "finish"),
				"finished",
			);
			assert.match(location.href, new RegExp(`${session}.*coding`));
		});
	});

	it("ends to Home on End the tour at once before the last step, and on Escape once asked", async () => {
		const tour = await opened(at("coding", "places"));
		const close = await waitFor(() => tour.screen.getByRole("link", { name: "End the tour" }));
		assert.match(close.getAttribute("href") ?? "", /home/);
		await tour.user.keyboard("{Escape}");
		await waitFor(() => tour.screen.getByText("Leave the tour?"));
		await tour.user.click(tour.screen.getByRole("button", { name: "Cancel" }));
		await waitFor(() => assert.ok(tour.screen.queryByText("Leave the tour?") === null, "the confirm closed"));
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
