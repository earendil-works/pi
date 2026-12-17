// The Global steps (`strip.tsx`, `global-stage.tsx`, `steps/logo.tsx`, `provider.tsx`, `defaults.tsx`, `switches.tsx`,
// `global-thing.tsx`) on page stand-ins, Home's tokens and the providers' and sessions' drawn by stand-ins that show what
// they were given: Global's box holds the person's own things the walk reached (each once its step is past or its thing
// placed; on the craft track only the provider and Session defaults), lights on `places`, holds the slot while no
// provider is connected; the first screen offers both tracks, a choice opening its track; the provider step shows the
// choice, keeps it until a provider signed in here landed (the slot holding its place), places it then (at once when one
// was there on arrival) and shows who is connected as quiet rows, a row's press opening its Settings part, the craft
// track Session defaults' model rows under them; the compact rows write each change at once (the defaults' model and
// folder, a coding tool, an AGENTS.md and a skills switch); nothing read is left unused.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, ordered } from "@earendil-works/p4/v1";
import { ThisDevice } from "@earendil-works/p4/v1/environments";
import type { ModelChoice } from "@earendil-works/p4/v1/harness";
import { AgentsFilesKind, SkillsKind } from "@earendil-works/p4/v1/prompt";
import { ListedProvider, ModelProviderV5, SessionModels } from "@earendil-works/p4/v1/providers";
import { FIRST_DEFAULTS, SessionDefaultsKind } from "@earendil-works/p4/v1/sessions";
import { ids } from "@earendil-works/p4/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	type StandInThing,
	standIn,
	standInRows,
} from "@earendil-works/p4/v1/testing/page";
import { CodingToolsKind, DEFAULT_MAX_BYTES, DEFAULT_MAX_LINES } from "@earendil-works/p4/v1/tools";
import { componentOf } from "@earendil-works/p4/v1/web";
import {
	ProviderChoice,
	type ProviderChoiceProps,
	ProviderSquare,
	type ProviderSquareProps,
	SlotSquare,
	type SlotSquareProps,
	ThingSquare,
	type ThingSquareProps,
} from "@earendil-works/p4/v1/web/home";
import {
	ModelPicker,
	type ModelPickerProps,
	ProviderMark,
	type ProviderMarkProps,
} from "@earendil-works/p4/v1/web/providers";
import { LocationPicker, type LocationPickerProps } from "@earendil-works/p4/v1/web/sessions";
import { waitFor } from "@testing-library/dom";
import type { ComponentType } from "react";
import { GlobalStage, useGlobalStage } from "../global-stage.tsx";
import type { StepProps, TourMoves } from "../step-props.ts";
import { DefaultsStep } from "../steps/defaults.tsx";
import { LogoStep } from "../steps/logo.tsx";
import { ProviderStep } from "../steps/provider.tsx";
import { AgentsStep, SkillsStep, ToolsStep } from "../steps/switches.tsx";
import type { StepState, TourStep, Track } from "../steps.ts";
import { GlobalBox } from "../strip.tsx";
import type { TourFacts } from "../tour-facts.ts";
import { GLOBAL_THINGS } from "./global-things-stand-in.tsx";

const pi = ids.workspace("pi");
const anna = ids.person("anna");
const PI_KIND = ids.kind("pi.things.pi");
const OPENROUTER = ids.thing("openrouter", ModelProviderV5);
const CLAUDE: ModelChoice = { provider: OPENROUTER, model: ids.model("claude"), thinking: "medium" };
const HAIKU: ModelChoice = { provider: OPENROUTER, model: ids.model("haiku"), thinking: "low" };

/** A thing in Global the reader reads and edits. */
function thing(id: string, kind: string, name: string, extra: Partial<StandInThing> = {}): StandInThing {
	return { thing: ids.thing(id), kind: ids.kind(kind), name, ticks: ["read", "edit"], ...extra };
}

/** Global's things a first start makes, and two the box never holds (a second machine, a backup). */
const SEEDED: readonly StandInThing[] = [
	thing("defaults", SessionDefaultsKind.name, "Session defaults"),
	thing("tools", CodingToolsKind.name, "Coding tools"),
	thing("agents", AgentsFilesKind.name, "AGENTS.md files"),
	thing("skills", SkillsKind.name, "Skills"),
	thing("device", ThisDevice.name, "This device", { implements: ids.kind("pi.environments.machine") }),
	thing("ssh", "pi.ssh.host", "build box", { implements: ids.kind("pi.environments.machine") }),
	thing("backup", "pi.backup.backup", "Backup"),
];

/** OpenRouter connected in Global. */
const CONNECTED = thing("openrouter", "pi.providers.openrouter", "OpenRouter", { implements: ModelProviderV5.name });

/**
 * The models a new session's agents get at Pi: OpenRouter's (so the defaults' Claude is a choice), none listed, the
 * list whole (so the rows are read, empty).
 */
const MODELS: StandIn = {
	serve: (host) => {
		const listed = standInRows("listed", ordered(ListedProvider, { key: ["provider"], order: ["at"] }), []);
		listed.serve(host);
		host.serve(
			SessionModels,
			(_params, _principal, _admitted, self) => ({
				complete: constant(true),
				providers: constant([OPENROUTER]),
				listed: listed.list(self, "listed").value,
				definition: async () => null,
				list: async () => [],
				typed: async () => [],
			}),
			{ admit: () => constant(allow({})) },
		);
	},
};

/** The kinds' stand-ins: the defaults naming Claude, bash off, every AGENTS.md and skills switch on. */
const KINDS: readonly StandIn[] = [
	standIn(SessionDefaultsKind, () => ({
		defaults: () => constant({ ...FIRST_DEFAULTS, model: CLAUDE }),
		setFields: async () => ({ ...FIRST_DEFAULTS, model: CLAUDE }),
	})),
	standIn(CodingToolsKind, () => ({
		disabled: () => constant(["bash" as const]),
		maxLines: () => constant(DEFAULT_MAX_LINES),
		maxBytes: () => constant(DEFAULT_MAX_BYTES),
		switchTool: async () => [],
		configure: async () => ({ maxLines: DEFAULT_MAX_LINES, maxBytes: DEFAULT_MAX_BYTES }),
	})),
	standIn(AgentsFilesKind, () => ({
		serverGlobal: () => constant(true),
		machineGlobal: () => constant(true),
		workingFolder: () => constant(true),
		set: async () => null,
	})),
	standIn(SkillsKind, () => ({ user: () => constant(true), project: () => constant(true), set: async () => null })),
];

/** A square as given: its thing's name and its ring. */
function SquareStandIn({ thing: shown, active }: ThingSquareProps) {
	return <li data-active={active ? "" : undefined} data-square={shown.name} />;
}

/** A provider's square as given: its name and arrival. */
function ProviderStandIn({ thing: shown, arrival }: ProviderSquareProps) {
	return <li data-arrival={arrival} data-square={shown.name} />;
}

/** The slot. */
function SlotStandIn({ label }: SlotSquareProps) {
	return <li aria-label={label} data-square="slot" />;
}

/** The provider choice: a press standing for a sign-in finished with no card (All model providers' sheet). */
function ChoiceStandIn({ onSignedIn }: ProviderChoiceProps) {
	return (
		<button data-choice="" onClick={() => onSignedIn({ source: null })} type="button">
			Sign in
		</button>
	);
}

/** The model picker: its value, a press picking Haiku. */
function PickerStandIn({ value, onChange }: ModelPickerProps) {
	return (
		<button data-picker={value?.model ?? "none"} onClick={() => onChange?.(HAIKU)} type="button">
			Model
		</button>
	);
}

/** The location picker: a press picking a new scratch folder on This device. */
function LocationStandIn(props: LocationPickerProps) {
	return (
		<button
			data-location=""
			onClick={() => (props.takes === "choice" ? props.onChange?.({ kind: "scratch", machine: DEVICE }) : undefined)}
			type="button"
		>
			Folder
		</button>
	);
}

const DEVICE = ids.thing("device", ThisDevice);

/** A provider's mark. */
function MarkStandIn({ kind }: ProviderMarkProps) {
	return <i data-provider-mark={kind} />;
}

/** The moves a step made: Next's count, the tracks chosen. */
type Moved = { next: number; readonly chosen: Track[] };

/** The moves of a step, each counted in `moved`. */
function movesOf(moved: Moved): TourMoves {
	return {
		next: () => moved.next++,
		choose: (track) => moved.chosen.push(track),
		openSession: () => undefined,
		finish: () => undefined,
	};
}

/** Facts with a provider connected or not; no session. */
function factsOf(provider: boolean): TourFacts {
	return {
		provider,
		defaultsModel: true,
		session: false,
		agent: false,
		toolsDisabled: false,
		widget: false,
		project: false,
		instructions: false,
		shared: false,
		sessionShared: false,
		sessionFact: { kind: "none" },
		projectFact: { kind: "none" },
	};
}

/** What a staged step shows: its step, track and state, and whether a provider is connected. */
type Shown = { readonly step: TourStep; readonly track: Track; readonly state: StepState; readonly provider?: boolean };

/**
 * The box and step `View` as the shell draws them, inside one stage: the step placed as the stage says (`placed` true on
 * a step whose thing is placed), a probe button placing the step's thing as the shell's timer does.
 */
function Staged({
	View,
	shown,
	moved,
}: {
	readonly View: ComponentType<StepProps>;
	readonly shown: Shown;
	readonly moved: Moved;
}) {
	return (
		<GlobalStage furthest={shown.step} pi={pi}>
			<Stepped moved={moved} shown={shown} View={View} />
		</GlobalStage>
	);
}

/** The inside of `Staged` (it reads the stage). */
function Stepped({
	View,
	shown,
	moved,
}: {
	readonly View: ComponentType<StepProps>;
	readonly shown: Shown;
	readonly moved: Moved;
}) {
	const { placedAt, place } = useGlobalStage();
	const { step, track, state } = shown;
	const facts = factsOf(shown.provider === true);
	const placed = placedAt === step;
	return (
		<>
			<GlobalBox
				caption={undefined}
				facts={facts}
				open={undefined}
				pi={pi}
				placed={placed}
				step={step}
				title={undefined}
				track={track}
			>
				<p data-children="" />
			</GlobalBox>
			<View
				facts={facts}
				moves={movesOf(moved)}
				opening={{ kind: "idle" }}
				pi={pi}
				placed={placed}
				progress={undefined}
				session={null}
				state={state}
				step={step}
				track={track}
			/>
			<button data-place="" data-placed={placed ? "" : undefined} onClick={() => place(step)} type="button">
				Place
			</button>
		</>
	);
}

/** The squares in the box, in order, each with its ring: `name*` ringed. */
function squares(): string[] {
	return [...document.querySelectorAll<HTMLElement>("[data-square]")].map(
		(square) => `${square.dataset.square}${square.hasAttribute("data-active") ? "*" : ""}`,
	);
}

/** No moves counted yet. */
function fresh(): Moved {
	return { next: 0, chosen: [] };
}

describe("the Global steps", () => {
	let page: PageStandIns | undefined;
	// Every case ends with nothing reported: no error, no member read and never used.
	afterEach(async () => {
		const errors = page === undefined ? [] : [...page.errors];
		await page?.close(context);
		page = undefined;
		assert.deepEqual(errors, []);
	});

	/** A page with Global holding `things`. */
	async function opened(things: readonly StandInThing[]): Promise<PageStandIns> {
		page = await pageStandIns(
			{
				as: { person: anna, name: "Anna", owner: true },
				tree: { workspace: pi, kind: PI_KIND, name: "Root", things },
				serve: [MODELS, ...KINDS],
				builtIns: ["things"],
				components: [
					componentOf(ThingSquare, SquareStandIn),
					componentOf(ProviderSquare, ProviderStandIn),
					componentOf(SlotSquare, SlotStandIn),
					componentOf(ProviderChoice, ChoiceStandIn),
					componentOf(ProviderMark, MarkStandIn),
					componentOf(ModelPicker, PickerStandIn),
					componentOf(LocationPicker, LocationStandIn),
					GLOBAL_THINGS,
				],
			},
			context,
		);
		return page;
	}

	/** Clicks what `selector` finds once it is drawn. */
	async function press(selector: string): Promise<void> {
		const found = await waitFor(() => {
			const element = document.querySelector<HTMLElement>(selector);
			assert.ok(element !== null, selector);
			return element;
		});
		await page?.user.click(found);
	}

	/** The calls made since `before`, each as its method and arguments. */
	function callsSince(before: number) {
		return page?.log.calls.slice(before).map((call) => [call.method, call.args]);
	}

	describe("Global's box", () => {
		it("holds the own things whose steps are past, the step's own once placed, ringed", async () => {
			await opened([...SEEDED, CONNECTED]);
			page?.render(
				<Staged
					moved={fresh()}
					shown={{ step: "skills", track: "coding", state: { kind: "set-up" }, provider: true }}
					View={SkillsStep}
				/>,
			);
			await waitFor(() => assert.ok(squares().length === 5, "five squares"));
			assert.deepEqual(squares(), [
				"OpenRouter",
				"This device",
				"Session defaults",
				"Coding tools",
				"AGENTS.md files",
			]);
			assert.equal(document.querySelector("[data-tour-box] ol")?.getAttribute("aria-label"), "Global");
			assert.equal(document.querySelectorAll("[data-tour-box] ol > li[aria-hidden]").length, 1, "one dim cell");
			assert.ok(document.querySelector("[data-tour-box] [data-children]") !== null, "the session's frame inside");
			await press("[data-place]");
			await waitFor(() => assert.ok(squares().includes("Skills*"), "Skills placed, ringed"));
		});

		it("holds only the provider and Session defaults on the craft track", async () => {
			await opened([...SEEDED, CONNECTED]);
			page?.render(
				<Staged
					moved={fresh()}
					shown={{ step: "places", track: "craft", state: { kind: "done" }, provider: true }}
					View={LogoStep}
				/>,
			);
			await waitFor(() => assert.ok(squares().length === 2, "two squares"));
			assert.deepEqual(squares(), ["OpenRouter", "Session defaults"]);
			assert.ok(document.querySelector("[data-tour-box][data-lit]") !== null, "lit on places");
		});

		it("is empty on the first screen", async () => {
			await opened([...SEEDED, CONNECTED]);
			page?.render(
				<Staged
					moved={fresh()}
					shown={{ step: "logo", track: "coding", state: { kind: "open" } }}
					View={LogoStep}
				/>,
			);
			await waitFor(() => assert.ok(document.querySelector("[data-tour-box] ol") !== null, "the box"));
			assert.deepEqual(squares(), []);
			assert.equal(
				document.querySelectorAll("[data-tour-box] ol > li[aria-hidden]").length,
				6,
				"a row of dim cells",
			);
		});
	});

	describe("the first screen", () => {
		it("offers both tracks, craft first; a choice opens its track", async () => {
			const moved = fresh();
			await opened(SEEDED);
			page?.render(
				<Staged moved={moved} shown={{ step: "logo", track: "coding", state: { kind: "open" } }} View={LogoStep} />,
			);
			await waitFor(() => assert.ok(document.querySelectorAll("[data-tour-track]").length === 2, "two tracks"));
			assert.deepEqual(
				[...document.querySelectorAll<HTMLElement>("[data-tour-track]")].map((track) => track.dataset.tourTrack),
				["craft", "coding"],
			);
			await press('[data-tour-track="coding"] button, button[data-tour-track="coding"]');
			assert.deepEqual(moved.chosen, ["coding"]);
		});
	});

	describe("the provider step", () => {
		it("shows Home's provider choice while none is connected, the slot in the box", async () => {
			await opened(SEEDED);
			page?.render(
				<Staged
					moved={fresh()}
					shown={{ step: "provider", track: "coding", state: { kind: "now" } }}
					View={ProviderStep}
				/>,
			);
			await waitFor(() => assert.ok(document.querySelector("[data-choice]") !== null, "the choice"));
			assert.deepEqual(squares(), ["slot"]);
		});

		it("keeps the choice until a provider signed in here landed, then places it and shows who is connected", async () => {
			const current = await opened(SEEDED);
			const view = (provider: boolean) => (
				<Staged
					moved={fresh()}
					shown={{
						step: "provider",
						track: "coding",
						state: provider ? { kind: "done" } : { kind: "now" },
						provider,
					}}
					View={ProviderStep}
				/>
			);
			current.render(view(false));
			await press("[data-choice]");
			// Its provider is listed and the step is Done: still the choice, the slot in place of the provider's square.
			current.behavior.setThings(pi, [...SEEDED, CONNECTED]);
			current.render(view(true));
			await waitFor(() => assert.ok(squares().includes("slot"), "the slot while it lands"));
			assert.ok(document.querySelector("[data-choice]") !== null, "the choice while it lands");
			// Landed: its square appears in place (a sign-in with no card), the step placed, who is connected shown.
			await waitFor(() =>
				assert.equal(document.querySelector<HTMLElement>('[data-square="OpenRouter"]')?.dataset.arrival, "appear"),
			);
			await waitFor(() => assert.ok(document.querySelector("[data-place][data-placed]") !== null, "placed"));
			assert.ok(!squares().includes("slot"), "the slot gone");
			await waitFor(() =>
				assert.ok(document.querySelector("[data-tour-connected=coding]") !== null, "who is connected"),
			);
		});

		it("places a provider there on arrival at once, its row as Home's: its models' count, Disconnect asked first", async () => {
			await opened([...SEEDED, CONNECTED]);
			page?.render(
				<Staged
					moved={fresh()}
					shown={{ step: "provider", track: "coding", state: { kind: "done" }, provider: true }}
					View={ProviderStep}
				/>,
			);
			await waitFor(() => assert.ok(document.querySelector("[data-place][data-placed]") !== null, "placed"));
			assert.ok(
				document.querySelector("[data-tour-connected=coding] p") === null,
				"no line of its own while a model is picked (the shell's)",
			);
			const row = document.querySelector<HTMLElement>(`[data-tour-provider="${OPENROUTER}"]`);
			assert.equal(row?.textContent?.includes("0 models"), true, "its models' count");
			const before = page?.log.calls.length ?? 0;
			await press(`[data-tour-disconnect="${OPENROUTER}"]`);
			assert.deepEqual(callsSince(before), [], "asked first");
			await press("[data-things-confirm-go]");
			await waitFor(() => assert.deepEqual(callsSince(before), [["removeThing", { thing: OPENROUTER }]]));
		});

		it("draws Session defaults' model rows under the provider in the craft track, a pick saved at once", async () => {
			await opened([...SEEDED, CONNECTED]);
			page?.render(
				<Staged
					moved={fresh()}
					shown={{ step: "provider", track: "craft", state: { kind: "done" }, provider: true }}
					View={ProviderStep}
				/>,
			);
			await waitFor(() =>
				assert.equal(
					document.querySelector<HTMLElement>("[data-tour-model] [data-picker]")?.dataset.picker,
					"claude",
				),
			);
			assert.equal(
				document.querySelector("[data-tour-connected=craft] p")?.textContent,
				"New sessions start with claude. Every project and session below inherits both.",
			);
			const before = page?.log.calls.length ?? 0;
			await press("[data-tour-model] [data-picker]");
			await waitFor(() => assert.deepEqual(callsSince(before), [["setFields", { model: HAIKU }]]));
		});
	});

	describe("the compact rows", () => {
		it("writes the defaults' model and folder at once", async () => {
			await opened(SEEDED);
			page?.render(
				<Staged
					moved={fresh()}
					shown={{ step: "defaults", track: "coding", state: { kind: "done" } }}
					View={DefaultsStep}
				/>,
			);
			await waitFor(() =>
				assert.equal(document.querySelector<HTMLElement>("[data-picker]")?.dataset.picker, "claude"),
			);
			const before = page?.log.calls.length ?? 0;
			await press("[data-picker]");
			await press("[data-location]");
			await waitFor(() =>
				assert.deepEqual(callsSince(before), [
					["setFields", { model: HAIKU }],
					["setFields", { location: { kind: "scratch", machine: DEVICE } }],
				]),
			);
		});

		it("shows each coding tool's switch with its note, a flip switching that tool", async () => {
			await opened(SEEDED);
			page?.render(
				<Staged
					moved={fresh()}
					shown={{ step: "tools", track: "coding", state: { kind: "set-up" } }}
					View={ToolsStep}
				/>,
			);
			await waitFor(() => assert.ok(document.querySelectorAll("[data-tour-switch]").length === 4, "four switches"));
			// The switch carries the row's hook; its label holds the note.
			const label = document.querySelector('[data-tour-switch="bash"]')?.closest("label")?.textContent;
			assert.equal(label?.includes("Run commands in a shell."), true, "its note");
			const before = page?.log.calls.length ?? 0;
			await press('[data-tour-switch="bash"]');
			await waitFor(() => assert.deepEqual(callsSince(before), [["switchTool", { tool: "bash", on: true }]]));
		});

		it("flips one AGENTS.md switch and one skills switch, each alone", async () => {
			await opened(SEEDED);
			page?.render(
				<>
					<Staged
						moved={fresh()}
						shown={{ step: "agents", track: "coding", state: { kind: "set-up" } }}
						View={AgentsStep}
					/>
					<Staged
						moved={fresh()}
						shown={{ step: "skills", track: "coding", state: { kind: "set-up" } }}
						View={SkillsStep}
					/>
				</>,
			);
			await waitFor(() => assert.ok(document.querySelectorAll("[data-tour-switch]").length === 5, "five switches"));
			const before = page?.log.calls.length ?? 0;
			await press('[data-tour-switch="workingFolder"]');
			await press('[data-tour-switch="project"]');
			await waitFor(() =>
				assert.deepEqual(callsSince(before), [
					["set", { workingFolder: false }],
					["set", { project: false }],
				]),
			);
		});
	});
});
