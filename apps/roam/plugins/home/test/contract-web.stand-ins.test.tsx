// Home's page contract (`contract.web.ts`) on page stand-ins, drawn through its tokens as another plugin (the tour)
// draws them, with the components Home's web facet contributes (`HOME_COMPONENTS`): a group of squares holds Global's
// things (one ringed, one muted with its reason), the slot, a provider's square with its mark, and a place's copies
// (one inherited, one disabled there, their names saying so), a morph naming a square's face for a view transition; the act draws its head with the mini square and closes
// on Escape; the hero draws its lockup on the unit it is given; the building logo shows built at once given `built` or
// with reduced motion, else plays (`pace` times as slow), calling `onBuilt` once either way; a provider's mark lands at
// its sized square's mark size, and its flight flies once after the beat, turns the slot, lands once and takes its copy
// away once unmounted.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type KindName, type ThingId } from "@earendil-works/pi-roam/v1";
import { RadiusModels } from "@earendil-works/pi-roam/v1/radius";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { AddIcon, SettingsIcon, useComponent } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import type { ReactNode } from "react";
import {
	Act,
	BuildingLogo,
	type GlobalThing,
	Hero,
	MarkFlight,
	Mini,
	ProviderSquare,
	SlotSquare,
	SquareGroup,
	ThingSquare,
} from "../contract.web.ts";
import { landingBox } from "../flight.ts";
import { HOME_COMPONENTS } from "../home-components.ts";
import { animationsDoneAtOnce } from "./animations.ts";

/** One of Global's things, in effect unless `why` says why not. */
function thing(id: string, kind: string, name: string, why?: string): GlobalThing {
	return {
		thing: id as ThingId,
		kind: kind as KindName,
		name,
		Icon: SettingsIcon,
		effect: why === undefined ? { kind: "on" } : { kind: "off", why },
		badge: "none",
		defaults: false,
	};
}

const DEFAULTS = thing("t-defaults", "pi.sessions.defaults", "Session defaults");
const BACKUP = thing("t-backup", "pi.backup.backup", "Backup", "Not set up");
const TOOLS = thing("t-tools", "pi.tools.coding-tools", "Coding tools");
const SKILLS = thing("t-skills", "pi.prompt.skills", "Skills");
const OPENROUTER = thing("t-openrouter", "pi.providers.openrouter", "OpenRouter");

/** A mark's flight from `source` into `slot` through the token, counting its landings. */
function Flying({
	source,
	slot,
	count,
}: {
	readonly source: HTMLElement;
	readonly slot: Element;
	readonly count: { n: number; receiving: number };
}) {
	const Fly = useComponent(MarkFlight);
	if (Fly === undefined) return null;
	return (
		<Fly
			kind={RadiusModels.name}
			onLanded={() => count.n++}
			onReceiving={() => count.receiving++}
			size="large"
			slot={slot}
			source={source}
		/>
	);
}

/** Global's things as a group, drawn through the tokens. */
function Group() {
	const Squares = useComponent(SquareGroup);
	const Square = useComponent(ThingSquare);
	const Slot = useComponent(SlotSquare);
	const Provider = useComponent(ProviderSquare);
	if (Squares === undefined || Square === undefined || Slot === undefined || Provider === undefined) return null;
	return (
		<Squares count="4" label="Things in Global">
			<Square active hot={false} light={LIT} onOpen={() => {}} thing={DEFAULTS} />
			<Square active={false} hot={false} light={LIT} thing={BACKUP} />
			<Slot label="A model provider" receiving={false} />
			<Provider active={false} arrival="none" morph="provider-morph" thing={OPENROUTER} />
			<Square active={false} hot={false} light={LIT} morph="tools-morph" thing={TOOLS} tone="copy" />
			<Square active={false} hot={false} light={LIT} thing={SKILLS} tone="disabled" />
		</Squares>
	);
}

const LIT = { kind: "lit" } as const;

/** A captioned group of sized squares, drawn through the tokens. */
function Captioned() {
	const Squares = useComponent(SquareGroup);
	const Square = useComponent(ThingSquare);
	const Slot = useComponent(SlotSquare);
	const Provider = useComponent(ProviderSquare);
	if (Squares === undefined || Square === undefined || Slot === undefined || Provider === undefined) return null;
	return (
		<Squares label="Global" layout="captioned">
			<Slot label="A model provider" receiving={false} size="large" />
			<Square
				active={false}
				caption={{ title: "Session defaults", line: "Model and folder" }}
				hot={false}
				light={LIT}
				size="large"
				thing={DEFAULTS}
			/>
			<Square active={false} caption={{ title: "Backup", line: "Off" }} hot={false} light={LIT} thing={BACKUP} />
			<Provider active arrival="none" size="small" thing={OPENROUTER} />
		</Squares>
	);
}

/** The act about Session defaults, drawn through the tokens; `onClose` its close. */
function DefaultsAct({ onClose }: { readonly onClose: () => void }) {
	const Panel = useComponent(Act);
	const Square = useComponent(Mini);
	if (Panel === undefined || Square === undefined) return null;
	const mini = (
		<Square kind="slot">
			<AddIcon />
		</Square>
	);
	return (
		<Panel
			head={{ mini, title: "Session defaults", meta: "Global" }}
			name="defaults"
			onClose={onClose}
			sheet="inline"
		>
			<p data-act-body="">The rows</p>
		</Panel>
	);
}

/** The hero with its unit `unit`, drawn through its token. */
function Lockup({ unit }: { readonly unit: string }) {
	const Drawn = useComponent(Hero);
	return Drawn === undefined ? null : <Drawn unit={unit} />;
}

/** The building logo through its token, counting its `onBuilt` calls in `built`. */
function Building({
	built,
	pace,
	count,
}: {
	readonly built: boolean;
	readonly pace?: number;
	readonly count: { n: number };
}) {
	const Drawn = useComponent(BuildingLogo);
	return Drawn === undefined ? null : <Drawn built={built} onBuilt={() => count.n++} pace={pace} />;
}

/**
 * A canvas for jsdom (which has none) and a display's frames on a clock of their own, 50 ms apart: what the building
 * logo paints (its letters filled) and how many frames it asked for; `reduced` the reader's reduced motion.
 */
function canvasPage(reduced: boolean) {
	const seen = { frames: 0, letters: 0 };
	const ctx = {
		fillStyle: "",
		globalAlpha: 1,
		clearRect: () => {},
		fillRect: () => {},
		save: () => {},
		restore: () => {},
		translate: () => {},
		scale: () => {},
		fill: () => {
			seen.letters++;
		},
	};
	// SAFETY: the building logo's painting uses only these members of a 2D context.
	HTMLCanvasElement.prototype.getContext = (() => ctx) as unknown as HTMLCanvasElement["getContext"];
	const stubs = {
		Path2D: class {},
		ResizeObserver: class {
			observe() {}
			disconnect() {}
		},
		matchMedia: (query: string) => ({
			matches: reduced && query.includes("reduce"),
			addEventListener: () => {},
			removeEventListener: () => {},
		}),
		requestAnimationFrame: (run: (now: number) => void) => {
			seen.frames++;
			const now = seen.frames * 50;
			return setTimeout(() => run(now), 0);
		},
		cancelAnimationFrame: (frame: number) => clearTimeout(frame),
	};
	// The page's window, and the test's globals where they forward none of these (jsdom has no Path2D).
	for (const [name, value] of Object.entries(stubs)) {
		Object.assign(window, { [name]: value });
		if (Reflect.get(globalThis, name) !== value)
			Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
	}
	return seen;
}

describe("Home's page contract", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	/** A page drawing `content` with Home's components. */
	async function open(content: ReactNode): Promise<PageStandIns> {
		page = await pageStandIns(
			{
				tree: { workspace: ids.workspace("pi"), kind: ids.kind("pi.things.pi"), name: "Pi" },
				as: { person: ids.person("anna"), name: "Anna", owner: true },
				components: HOME_COMPONENTS,
			},
			context,
		);
		animationsDoneAtOnce();
		// jsdom has no font loading: the hero's tagline fit waits for the fonts once more.
		Object.defineProperty(document, "fonts", { value: { ready: Promise.resolve() }, configurable: true });
		page.render(content);
		return page;
	}

	it("draws a group of squares: one ringed, one muted with its reason, the slot, a provider's mark, a copy and a disabled copy", async () => {
		await open(<Group />);
		await waitFor(() => assert.ok(document.querySelector("[data-square-group]") !== null, "the group"));
		const group = document.querySelector("[data-square-group]");
		assert.equal(group?.querySelector("h2")?.textContent, "Things in Global");
		assert.equal(group?.querySelectorAll("ol > li").length, 6, "every square in the group's list");
		const defaults = group?.querySelector(`[data-thing-id="t-defaults"]`);
		assert.equal(defaults?.hasAttribute("data-active"), true, "ringed");
		assert.equal(defaults?.getAttribute("role"), "button", "it opens");
		const backup = group?.querySelector(`[data-thing-id="t-backup"]`);
		assert.equal(backup?.getAttribute("aria-label"), "Backup: Not set up");
		assert.equal(backup?.getAttribute("aria-disabled"), "true", "muted");
		assert.equal(group?.querySelector("[data-slot] [role=img]")?.getAttribute("aria-label"), "A model provider");
		assert.equal(group?.querySelector("[data-provider-square]")?.getAttribute("data-mark"), "openrouter");
		assert.equal(defaults?.getAttribute("data-tone"), "own", "Global's own by default");
		const tools = group?.querySelector(`[data-thing-id="t-tools"]`);
		assert.equal(tools?.getAttribute("data-tone"), "copy");
		assert.equal(tools?.getAttribute("aria-label"), "Coding tools, inherited");
		const skills = group?.querySelector(`[data-thing-id="t-skills"]`);
		assert.equal(skills?.getAttribute("data-tone"), "disabled");
		assert.equal(skills?.getAttribute("aria-label"), "Skills, disabled here");
		// A morph names the face for a view transition; a square without one names nothing.
		const face = (square: Element | null | undefined) => square?.querySelector<HTMLElement>("[data-face]")?.style;
		assert.equal(face(tools)?.getPropertyValue("view-transition-name"), "tools-morph");
		assert.equal(
			face(group?.querySelector("[data-provider-square]"))?.getPropertyValue("view-transition-name"),
			"provider-morph",
		);
		assert.equal(face(skills)?.getPropertyValue("view-transition-name"), "");
	});

	it("draws a captioned group: the tile over its title and line, sized, no tooltip; the default size medium", async () => {
		await open(<Captioned />);
		await waitFor(() => assert.ok(document.querySelector("[data-square-group]") !== null, "the group"));
		assert.equal(document.querySelector("[data-square-group] ol")?.getAttribute("data-layout"), "captioned");
		const defaults = document.querySelector(`[data-thing-id="t-defaults"]`);
		assert.equal(defaults?.getAttribute("aria-label"), "Session defaults");
		assert.equal(defaults?.getAttribute("data-size"), "large");
		const tile = defaults?.firstElementChild;
		assert.equal(tile?.getAttribute("data-size"), "large", "the tile sized");
		assert.ok(tile?.querySelector("[data-face]") !== null, "the face in the tile");
		const caption = defaults?.lastElementChild;
		assert.equal(caption?.textContent, "Session defaultsModel and folder");
		const line = document.getElementById(defaults?.getAttribute("aria-describedby") ?? "");
		assert.equal(line?.textContent, "Model and folder", "the line describes it");
		assert.equal(defaults?.querySelectorAll("[aria-hidden] span").length, 2, "title and line, no tooltip");
		const backup = document.querySelector(`[data-thing-id="t-backup"]`);
		assert.equal(backup?.getAttribute("data-size"), "medium", "captioned: medium unless sized");
		assert.equal(backup?.firstElementChild?.hasAttribute("data-muted"), true, "the muted face kept");
		const provider = document.querySelector("[data-provider-square]");
		assert.equal(provider?.getAttribute("data-size"), "small");
		assert.equal(provider?.hasAttribute("data-active"), true);
		assert.equal(document.querySelector("[data-slot] [role=img]")?.getAttribute("data-size"), "large");
	});

	it("lands a provider's mark at its sized square's mark size", async () => {
		await open(null);
		document.documentElement.style.fontSize = "16px";
		const slot = document.createElement("li");
		const rem = 16;
		assert.equal(landingBox(slot, "pi.providers.anthropic" as KindName, "large").width, 2 * rem);
		assert.equal(landingBox(slot, RadiusModels.name, "small").width, rem);
		assert.equal(landingBox(slot, RadiusModels.name).width, 1.75 * rem, "unsized: the mark's own");
		assert.equal(landingBox(slot, OPENROUTER.kind, "large").height, 2 * rem * (730 / 1024));
	});

	it("flies a mark once into its slot after the beat, turns the slot, lands once, takes its copy away once unmounted", async () => {
		await open(null);
		const source = document.createElement("span");
		source.dataset.mark = "";
		const slot = document.createElement("li");
		document.body.append(source, slot);
		const count = { n: 0, receiving: 0 };
		page?.render(<Flying count={count} slot={slot} source={source} />);
		assert.equal(source.style.visibility, "", "the card's mark stays for the beat");
		await waitFor(() => assert.equal(count.n, 1, "landed"), { timeout: 3000 });
		await waitFor(() => assert.equal(count.receiving, 1, "the slot turned once"));
		assert.equal(source.style.visibility, "hidden", "the source hidden as it left");
		// One copy, also under StrictMode's replayed mount.
		assert.equal(document.querySelectorAll("[data-mark]").length, 2, "the source and one copy");
		page?.render(null);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-mark]").length, 1, "the copy gone"));
		assert.equal(count.n, 1, "landed once");
	});

	it("draws the act with its mini square and title, closing on Escape", async () => {
		const closed = { count: 0 };
		await open(<DefaultsAct onClose={() => closed.count++} />);
		await waitFor(() => assert.ok(document.querySelector("[data-act-panel]") !== null, "the act"));
		assert.equal(document.querySelector("[data-act-panel] h2")?.textContent, "Session defaults");
		assert.equal(document.querySelector("[data-act-panel] [data-mini]")?.getAttribute("data-mini"), "slot");
		assert.equal(document.querySelector("[data-act-panel] [data-act-body]")?.textContent, "The rows");
		// Its listener is on once the page's effects ran, some time after the act is drawn: Escape until it closes.
		await waitFor(() => {
			document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
			assert.ok(closed.count > 0, "closed");
		});
	});

	it("draws the hero's lockup on the unit it is given", async () => {
		await open(<Lockup unit="20px" />);
		await waitFor(() => assert.ok(document.querySelector("[data-home-hero]") !== null, "the hero"));
		const hero = document.querySelector<HTMLElement>("[data-home-hero]");
		assert.equal(hero?.style.getPropertyValue("--lock"), "20px");
		assert.equal(document.querySelectorAll("[data-home-hero] [data-symbol] i").length, 10);
		assert.equal(document.querySelectorAll("[data-home-hero] [data-wordmark] path").length, 4);
	});

	it("shows the building logo built at once given built, or with reduced motion, calling onBuilt once", async () => {
		for (const [built, reduced] of [
			[true, false],
			[false, true],
		] as const) {
			const count = { n: 0 };
			await open(null);
			const seen = canvasPage(reduced);
			page?.render(<Building built={built} count={count} />);
			await waitFor(() => assert.equal(count.n, 1, "built"));
			assert.equal(document.querySelector("[data-home-building-logo]")?.getAttribute("role"), "img");
			assert.equal(seen.frames, 0, "no frames played");
			// Each paint the lockup whole, ROAM's four letters (React's development double run paints twice).
			assert.ok(seen.letters > 0 && seen.letters % 4 === 0, `the lockup whole (${seen.letters})`);
			await page?.close(context);
			page = undefined;
		}
	});

	it("plays the building logo once, pace times as slow, then calls onBuilt once", async () => {
		const frames: number[] = [];
		for (const pace of [1, 2]) {
			const count = { n: 0 };
			await open(null);
			const seen = canvasPage(false);
			page?.render(<Building built={false} count={count} pace={pace} />);
			await waitFor(() => assert.equal(count.n, 1, "built"), { timeout: 5000 });
			assert.ok(seen.letters > 0, "the lettering drawn at the end");
			frames.push(seen.frames);
			await page?.close(context);
			page = undefined;
		}
		const [once = 0, twice = 0] = frames;
		assert.ok(once > 50, `played over frames (${once})`);
		assert.ok(Math.abs(twice / once - 2) < 0.1, `twice as slow at pace 2 (${once}, ${twice})`);
	});
});
