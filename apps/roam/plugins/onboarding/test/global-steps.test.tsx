// The Global steps (`strip.tsx`, `global-stage.tsx`, `provider.tsx`, `defaults.tsx`, `switches.tsx`,
// `global-thing.tsx`) on the owner's real Pi (`tour-world.tsx`), Home's squares and choice and the providers' and
// sessions' pickers drawn by parts of the case's own that show what they were given: Global's box holds the person's own things the walk reached (each once its step is past or its thing
// placed), lights on `places`, holds the slot while no provider is connected; the provider step shows the
// choice, keeps it until a provider signed in here landed (the slot holding its place), places it then (at once when one
// was there on arrival) and shows who is connected as quiet rows, a row's press opening its Settings part, Session
// defaults' model rows under them; the compact rows write each change at once (the defaults' model and
// folder, a coding tool, an AGENTS.md and a skills switch); nothing read is left unused.
// roam-test: plugins src/api/v1/testing/faux-model-provider

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type IdOf, type WorkspaceId, withTicks } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { AgentsFilesKind, SkillsKind } from "@earendil-works/pi-roam/v1/prompt";
import { SessionDefaultsKind } from "@earendil-works/pi-roam/v1/sessions";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { CodingToolsKind } from "@earendil-works/pi-roam/v1/tools";
import { componentOf } from "@earendil-works/pi-roam/v1/web";
import {
	ProviderChoice,
	type ProviderChoiceProps,
	ProviderSquare,
	type ProviderSquareProps,
	SlotSquare,
	type SlotSquareProps,
	ThingSquare,
	type ThingSquareProps,
} from "@earendil-works/pi-roam/v1/web/home";
import {
	ModelPicker,
	type ModelPickerProps,
	ProviderMark,
	type ProviderMarkProps,
} from "@earendil-works/pi-roam/v1/web/providers";
import { LocationPicker, type LocationPickerProps } from "@earendil-works/pi-roam/v1/web/sessions";
import { waitFor } from "@testing-library/dom";
import type { ComponentType } from "react";
import { present } from "../../../test/world-page.tsx";
import { GlobalStage, isPlaced, useGlobalStage } from "../global-stage.tsx";
import type { StepProps, TourMoves } from "../step-props.ts";
import { DefaultsStep } from "../steps/defaults.tsx";
import { ProviderStep } from "../steps/provider.tsx";
import { AgentsStep, SkillsStep, ToolsStep } from "../steps/switches.tsx";
import { ThingsStep } from "../steps/things.tsx";
import type { StepState, TourStep } from "../steps.ts";
import { GlobalBox } from "../strip.tsx";
import type { TourFacts } from "../tour-facts.ts";
import { connected, modelOf, seeded, tourPage } from "./tour-world.tsx";

/** A square as given: its thing's name and its ring. */
function SquareProbe({ thing: shown, active }: ThingSquareProps) {
	return <li data-active={active ? "" : undefined} data-square={shown.name} />;
}

/** A provider's square as given: its name and arrival. */
function ProviderProbe({ thing: shown, arrival }: ProviderSquareProps) {
	return <li data-arrival={arrival} data-square={shown.name} />;
}

/** The slot. */
function SlotProbe({ label }: SlotSquareProps) {
	return <li aria-label={label} data-square="slot" />;
}

/** The provider choice: a press standing for a sign-in finished with no card (All model providers' sheet). */
function ChoiceProbe({ onSignedIn }: ProviderChoiceProps) {
	return (
		<button data-choice="" onClick={() => onSignedIn({ source: null })} type="button">
			Sign in
		</button>
	);
}

/** What the pickers pick, set by the case. */
let picks: { readonly model: ModelChoice; readonly machine: IdOf<typeof ThisDevice> } | undefined;

/** The model picker: its value, a press picking the case's model. */
function PickerProbe({ value, onChange }: ModelPickerProps) {
	return (
		<button data-picker={value?.model ?? "none"} onClick={() => onChange?.(picks!.model)} type="button">
			Model
		</button>
	);
}

/** The location picker: a press picking a new scratch folder on This device. */
function LocationProbe(props: LocationPickerProps) {
	return (
		<button
			data-location={props.takes === "choice" ? (props.value?.kind ?? "none") : ""}
			onClick={() =>
				props.takes === "choice" ? props.onChange?.({ kind: "scratch", machine: picks!.machine }) : undefined
			}
			type="button"
		>
			Folder
		</button>
	);
}

/** A provider's mark. */
function MarkProbe({ kind }: ProviderMarkProps) {
	return <i data-provider-mark={kind} />;
}

/** The moves a step made: Next's count. */
type Moved = { next: number };

/** The moves of a step, each counted in `moved`. */
function movesOf(moved: Moved): TourMoves {
	return {
		next: () => moved.next++,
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
		asked: false,
		sessionFact: { kind: "none" },
	};
}

/** What a staged step shows: its step and state, and whether a provider is connected. */
type Shown = { readonly step: TourStep; readonly state: StepState; readonly provider?: boolean };

/**
 * The box and step `View` as the shell draws them, inside one stage: the step placed as the stage says (`placed` true on
 * a step whose thing is placed), a probe button placing the step's thing as the shell's timer does, and how many of Global's providers the stage has.
 */
function Staged({
	View,
	pi,
	shown,
	moved = { next: 0 },
}: {
	readonly pi: WorkspaceId;
	readonly View: ComponentType<StepProps>;
	readonly shown: Shown;
	readonly moved?: Moved;
}) {
	return (
		<GlobalStage furthest={shown.step} pi={pi}>
			<Stepped moved={moved} pi={pi} shown={shown} View={View} />
		</GlobalStage>
	);
}

/** The inside of `Staged` (it reads the stage). */
function Stepped({
	View,
	pi,
	shown,
	moved,
}: {
	readonly pi: WorkspaceId;
	readonly View: ComponentType<StepProps>;
	readonly shown: Shown;
	readonly moved: Moved;
}) {
	const stage = useGlobalStage();
	const { step, state } = shown;
	const facts = factsOf(shown.provider === true);
	const placed = isPlaced(stage, step);
	return (
		<>
			<GlobalBox facts={facts} open={undefined} pi={pi} placed={placed} step={step} title={undefined}>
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
			/>
			<p data-listed={stage.global.kind === "ready" ? stage.global.providers.length : ""} />
			<button data-place="" data-placed={placed ? "" : undefined} onClick={() => stage.arrive(step)} type="button">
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

/** Waits until the box holds `names`, in order, a ringed one as `name*`. */
const boxHolds = (names: readonly string[], message?: string) =>
	waitFor(() => assert.deepEqual(squares(), names, message));

/** The writes the page made on Global's things since `before`, each as its method and argument. */
function writesSince(page: ComponentPage, before: number) {
	const kinds: readonly string[] = [SessionDefaultsKind, CodingToolsKind, AgentsFilesKind, SkillsKind].map(
		(Kind) => Kind.contract.name,
	);
	return page.calls.log
		.slice(before)
		.filter(({ contract }) => kinds.includes(contract))
		.map(({ method, args }) => [method, ...args]);
}

/** The switch `name`'s position, as the server has it. */
const switched = (name: string) => document.querySelector(`[data-tour-switch="${name}"]`)?.getAttribute("aria-checked");

describe("the Global steps", () => {
	/** The owner's page with the case's parts in place of Home's and the pickers'. */
	async function opened(provider: string | null = "OpenRouter", model = true) {
		const made = await tourPage({
			provider,
			model,
			builtIns: ["things", "home"],
			components: [
				componentOf(ThingSquare, SquareProbe, { replaces: true }),
				componentOf(ProviderSquare, ProviderProbe, { replaces: true }),
				componentOf(SlotSquare, SlotProbe, { replaces: true }),
				componentOf(ProviderChoice, ChoiceProbe, { replaces: true }),
				componentOf(ProviderMark, MarkProbe),
				componentOf(ModelPicker, PickerProbe),
				componentOf(LocationPicker, LocationProbe),
			],
		});
		return { ...made, pi: made.page.pi };
	}

	/** Clicks what `selector` finds once it is drawn. */
	const press = async (page: ComponentPage, selector: string) => page.user.click(await present(selector));

	describe("Global's box", () => {
		it("holds the own things whose steps are past, the step's own once placed, ringed", async () => {
			const { page, pi } = await opened();
			page.render(
				<Staged pi={pi} shown={{ step: "skills", state: { kind: "set-up" }, provider: true }} View={SkillsStep} />,
			);
			await boxHolds(["OpenRouter", "This device", "Session defaults", "Coding tools", "AGENTS.md files"]);
			assert.equal(document.querySelector("[data-tour-box] ol")?.getAttribute("aria-label"), "Global");
			assert.equal(document.querySelectorAll("[data-tour-box] ol > li[aria-hidden]").length, 1, "one dim cell");
			assert.ok(document.querySelector("[data-tour-box] [data-children]") !== null, "the session's frame inside");
			await page.loaded();
			await press(page, "[data-place]");
			await waitFor(() => assert.ok(squares().includes("Skills*"), "Skills placed, ringed"));
		});

		it("holds one provider square: the one Session defaults' model is of, in place with no arrival", async () => {
			const { page, pi } = await opened("OpenRouter");
			// In Global too, before it by name; the defaults' model is OpenRouter's.
			await connected(page, "Anthropic");
			page.render(
				<Staged pi={pi} shown={{ step: "machine", state: { kind: "set-up" }, provider: true }} View={ThingsStep} />,
			);
			await boxHolds(["OpenRouter"]);
			await page.loaded();
			assert.deepEqual(squares(), ["OpenRouter"]);
			assert.equal(document.querySelector<HTMLElement>('[data-square="OpenRouter"]')?.dataset.arrival, "none");
		});

		it("is empty on the first step", async () => {
			const { page, pi } = await opened();
			page.render(<Staged pi={pi} shown={{ step: "things", state: { kind: "done" } }} View={ThingsStep} />);
			await present("[data-tour-box] ol");
			await page.loaded();
			assert.deepEqual(squares(), []);
			assert.equal(
				document.querySelectorAll("[data-tour-box] ol > li[aria-hidden]").length,
				6,
				"a row of dim cells",
			);
		});
	});

	describe("the provider step", () => {
		/** The step on arrival, a provider there. */
		const ARRIVED: Shown = { step: "provider", state: { kind: "done" }, provider: true };

		it("shows Home's provider choice while none is connected, the slot in the box", async () => {
			const { page, pi } = await opened(null);
			page.render(<Staged pi={pi} shown={{ step: "provider", state: { kind: "now" } }} View={ProviderStep} />);
			await present("[data-choice]");
			await boxHolds(["slot"]);
		});

		it("keeps the choice until a provider signed in here landed, then places it and shows who is connected", async () => {
			const { page, pi } = await opened(null);
			const view = (provider: boolean) => (
				<Staged
					pi={pi}
					shown={{ step: "provider", state: provider ? { kind: "done" } : { kind: "now" }, provider }}
					View={ProviderStep}
				/>
			);
			page.render(view(false));
			await press(page, "[data-choice]");
			// The landing takes the page's fade: a second of it here, to see what shows meanwhile.
			document.documentElement.style.setProperty("--semantic-transition-fade-duration", "1s");
			page.render(view(true));
			await connected(page, "OpenRouter");
			// Its provider is listed and the step is Done: still the choice, the slot in place of the provider's square.
			await present('[data-listed="1"]');
			assert.deepEqual(squares(), ["slot"], "the slot while it lands");
			assert.ok(document.querySelector("[data-choice]") !== null, "the choice while it lands");
			// Landed: its square appears in place (a sign-in with no card), the step placed, who is connected shown.
			await waitFor(() =>
				assert.equal(document.querySelector<HTMLElement>('[data-square="OpenRouter"]')?.dataset.arrival, "appear"),
			);
			await present("[data-place][data-placed]");
			assert.ok(!squares().includes("slot"), "the slot gone");
			await present("[data-tour-connected]");
		});

		it("places a provider there on arrival at once, its row as Home's: its models' count", async () => {
			const { page, pi, provider } = await opened();
			page.render(<Staged pi={pi} shown={ARRIVED} View={ProviderStep} />);
			await present("[data-place][data-placed]");
			await waitFor(() =>
				assert.match(
					document.querySelector(`[data-tour-provider="${provider}"]`)?.textContent ?? "",
					/2 models/,
					"its models' count",
				),
			);
			await page.loaded();
			assert.ok(
				document.querySelector("[data-tour-connected] p") === null,
				"no line of its own while a model is picked (the shell's)",
			);
		});

		it("draws Session defaults' model rows under the provider, a pick saved at once", async () => {
			const { page, pi, provider } = await opened();
			const model = modelOf(provider!, "faux-thinking");
			picks = { model, machine: await seeded(page, ThisDevice) };
			page.render(<Staged pi={pi} shown={ARRIVED} View={ProviderStep} />);
			const shows = (name: string) =>
				waitFor(() =>
					assert.equal(
						document.querySelector<HTMLElement>("[data-tour-model] [data-picker]")?.dataset.picker,
						name,
					),
				);
			await shows("faux-1");
			await page.loaded();
			const before = page.calls.log.length;
			await press(page, "[data-tour-model] [data-picker]");
			await waitFor(() => assert.deepEqual(writesSince(page, before), [["setFields", { model }]]));
			await shows("faux-thinking");
		});
	});

	describe("the compact rows", () => {
		it("writes the defaults' model and folder at once", async () => {
			const { page, pi, provider } = await opened();
			const model = modelOf(provider!, "faux-thinking");
			const machine = await seeded(page, ThisDevice);
			picks = { model, machine };
			page.render(<Staged pi={pi} shown={{ step: "defaults", state: { kind: "done" } }} View={DefaultsStep} />);
			await present('[data-picker="faux-1"]');
			await page.loaded();
			const before = page.calls.log.length;
			await press(page, "[data-picker]");
			await press(page, "[data-location]");
			await waitFor(() =>
				assert.deepEqual(writesSince(page, before), [
					["setFields", { model }],
					["setFields", { location: { kind: "scratch", machine } }],
				]),
			);
			await present('[data-picker="faux-thinking"]');
			await present('[data-location="scratch"]');
		});

		it("shows each coding tool's switch with its note, a flip switching that tool", async () => {
			const { page, pi } = await opened();
			const tools = { workspace: pi, thing: await seeded(page, CodingToolsKind) };
			await withTicks(await page.host.get(CodingToolsKind.contract, tools, context), "edit")!.switchTool(
				{ tool: "bash", on: false },
				context,
			);
			page.render(<Staged pi={pi} shown={{ step: "tools", state: { kind: "set-up" } }} View={ToolsStep} />);
			await waitFor(() => assert.equal(document.querySelectorAll("[data-tour-switch]").length, 4, "four switches"));
			// The switch carries the row's hook; its label holds the note.
			const label = document.querySelector('[data-tour-switch="bash"]')?.closest("label")?.textContent;
			assert.equal(label?.includes("Run commands in a shell."), true, "its note");
			assert.equal(switched("bash"), "false");
			await page.loaded();
			const before = page.calls.log.length;
			await press(page, '[data-tour-switch="bash"]');
			await waitFor(() => assert.deepEqual(writesSince(page, before), [["switchTool", { tool: "bash", on: true }]]));
			await waitFor(() => assert.equal(switched("bash"), "true"));
		});

		it("flips one AGENTS.md switch and one skills switch, each alone", async () => {
			const { page, pi } = await opened();
			page.render(
				<>
					<Staged pi={pi} shown={{ step: "agents", state: { kind: "set-up" } }} View={AgentsStep} />
					<Staged pi={pi} shown={{ step: "skills", state: { kind: "set-up" } }} View={SkillsStep} />
				</>,
			);
			await waitFor(() => assert.equal(document.querySelectorAll("[data-tour-switch]").length, 5, "five switches"));
			await page.loaded();
			const before = page.calls.log.length;
			await press(page, '[data-tour-switch="workingFolder"]');
			await press(page, '[data-tour-switch="project"]');
			await waitFor(() =>
				assert.deepEqual(writesSince(page, before), [
					["set", { workingFolder: false }],
					["set", { project: false }],
				]),
			);
			await waitFor(() => assert.deepEqual([switched("workingFolder"), switched("project")], ["false", "false"]));
		});
	});
});
