// The first run (`FirstRun`): a new Pi's Home until the person leaves it. It opens with the choice open, Coding asking:
// the hero, then the map: the apps (Coding, then the other plugins' tiles, such as the onboarding's Show me around, two
// across; Coding alone without any), Global's things as a floor under them with the slot of
// the thing being added and its caption, a dashed line from Coding into the slot; beside the map the act, the
// provider choice (on a phone a sheet, risen once the map came in). While the intro plays, the hero
// waits centred in the view (`useCentredHero`), so the intro builds the lockup there, as large as it stays; once it
// handed over the tagline rises, then the finished lockup moves up into its place and the parts come in one after
// another (`useEntrance`, `moments.enter`); without the intro they are there at once. Cutting the intro short, or
// a key or a press while the parts come in, brings them in together at once (`brisk`). A sign-in finished lands the
// provider: its mark flies from its card into the slot (on a phone it appears there), Global's things light ring by
// ring (those not in effect muted), the live wire runs to Coding and its icon lights; the act becomes Connected (the
// providers in Pi, Add more providers, Continue), whose Continue shows Global's Session defaults, with Continue into Coding. Pressing a lit app (or Continue) opens it, growing out of its tile. On phones
// the act is a drawer: Coding's tile reopens the choice, buttons reopen the act or open the returning Home's Models.
// Each moment is a script over the view (`useScript`), so a later one ends it. The tiles after Coding come from other
// plugins (`useHomeTiles`): lit from the start and wired to nothing (they need no provider: Show me around's tour
// begins by adding one), each opens where its plugin says at any time.

import { Button } from "@earendil-works/elanor-react";
import type { IdOf, KindName, ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { RadiusAccount } from "@earendil-works/pi-roam/v1/radius";
import { CodingToolsKind } from "@earendil-works/pi-roam/v1/tools";
import {
	AddIcon,
	homePath,
	KeyIcon,
	navigate,
	SettingsIcon,
	useMessages,
	useNarrowViewport,
	useSheet,
} from "@earendil-works/pi-roam/v1/web";
import { useModalRouteView } from "@earendil-works/pi-roam/v1/web/kit";
import { useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Act, type ActDrawer, type ActHead, enterFromSide } from "./act.tsx";
import { Mini } from "./act-mini.tsx";
import { AppTile, PIXEL_GLYPHS, type TileState } from "./app-tile.tsx";
import { Caption, type CaptionLine } from "./caption.tsx";
import { ConnectedAct } from "./connected-act.tsx";
import { DefaultsAct, DefaultsRows } from "./defaults-act.tsx";
import styles from "./first-run.module.css";
import { boxOf, flightStart, flyMark, growFrom, landingBox, onScreen, scrollerOf } from "./flight.ts";
import { disclosureLength, Floor, type FloorCenter, type FloorStage } from "./floor.tsx";
import type { GlobalThing } from "./global-things.ts";
import { Greeting } from "./greeting.tsx";
import { Hero } from "./hero.tsx";
import { useHomeTiles } from "./home-parts.tsx";
import { messages } from "./messages.ts";
import { ModelsRows } from "./models-act.tsx";
import { EASE_IN_OUT, EASE_OUT, M, reducedMotion, rise, settled, sink } from "./motion.ts";
import { ProviderChoice, type SignedIn } from "./provider-choice.tsx";
import { RadiusRows } from "./radius-rows.tsx";
import { type Steps, stopped, useScript } from "./script.ts";
import { type Link, LinkWire, MapWires } from "./wires.tsx";

/**
 * Whether the parts come in one after another: `deciding` while it is not known whether the intro plays, `playing`
 * while it plays over the first run, `now` once it handed over, `brisk` once the person cut it short (the parts come
 * in together, quickly), `none` when it doesn't play.
 */
export type Entrance = "deciding" | "playing" | "now" | "brisk" | "none";

/** What the first run takes (see `FirstRun`). */
export type FirstRunProps = {
	readonly pi: WorkspaceId;
	/** Global's things but the model providers, in Home's order. */
	readonly things: readonly GlobalThing[];
	/** Global's model providers. */
	readonly providers: readonly GlobalThing[];
	readonly radius: IdOf<typeof RadiusAccount> | undefined;
	readonly entrance: Entrance;
	/**
	 * `returning`: Home once a provider reaches new sessions, the same page as the connected state leaves it, drawn at
	 * once: the hero's room with the welcome in it, the tiles lit, the act Models; no floor, caption, or lines.
	 */
	readonly mode?: "first" | "returning";
};

/** Where the first run is (`returning`: the returning Home's). */
type Phase = "choose" | "landing" | "connected" | "returning";

/** The act beside the map (`models` and its Session defaults' rows: the returning Home's). */
type ActKind = "choose" | "connected" | "defaults" | "models" | "modelsDefaults";

/** The provider that landed in the slot, and how it came (flown in from its card, or appearing in place). */
type Landed = { readonly thing: GlobalThing; readonly arrival: "flight" | "appear" };

/** Everything the first run draws (each script step patches it). */
type View = {
	readonly phase: Phase;
	/** Whether Coding asks for a model provider (its dashed line into the slot). */
	readonly asks: boolean;
	/** Whether the live wire runs from the landed provider to Coding. */
	readonly wired: boolean;
	/** Whether Coding's icon is lit (the other tiles always are). */
	readonly lit: boolean;
	readonly floor: FloorStage;
	readonly others: boolean;
	readonly caption: "adding" | "added";
	readonly receiving: boolean;
	readonly landed: Landed | undefined;
	readonly act: ActKind;
	readonly link: Link | undefined;
};

/** The choice starts beside the map. On a phone its drawer opens only after the entrance. */
function start(): View {
	return {
		phase: "choose",
		asks: false,
		wired: false,
		lit: false,
		floor: "asking",
		others: false,
		caption: "adding",
		receiving: false,
		landed: undefined,
		act: "choose",
		link: undefined,
	};
}

/** The returning Home's view: nothing asked, every app lit, Models as the act. */
function returningView(): View {
	return { ...start(), phase: "returning", wired: true, lit: true, act: "models" };
}

/** Coding's tile's key (`data-app-tile`); the other tiles' are their parts' names. */
const CODING = "coding";
const WIRED: readonly string[] = [CODING];
const UNWIRED: readonly string[] = [];

const SLOT_LINK: Link = { kind: "slot" };

/** The things the caption names, by kind, in its order. */
const NAMED_KINDS: readonly string[] = [CodingToolsKind.name, "pi.sessions.defaults", ThisDevice.name];

/**
 * The entrance's beats after the intro handed over, in ms (`useEntrance`, `moments.enter`): the tagline's phrases rise
 * `M.phraseGap` apart under the centred lockup; a beat on the lockup whole; it moves up into its place
 * (`M.lockupMove`); then the apps one after another, the floor, the caption, the ask's line and the act (on a phone,
 * the floor's named things and a moment later the sheet). One thing starts moving at a time.
 */
const MOVE_AT = 2 * M.phraseGap + M.rise + M.lockupHold;
const TILES_AT = MOVE_AT + M.lockupMove - 150;
const FLOOR_AT = TILES_AT + 300;
const CAPTION_AT = FLOOR_AT + 150;
const ASK_AT = CAPTION_AT + 150;
const ACT_AT = ASK_AT + 400;

/** The first run (see the file's head). */
export function FirstRun({ pi, things, providers, radius, entrance, mode = "first" }: FirstRunProps) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const returning = mode === "returning";
	const [view, setView] = useState(returning ? returningView : start);
	const { open: openSheet, close: closeDrawer, isOpen } = useSheet();
	const [hot, setHot] = useState<ThingId>();
	const script = useScript(setView);
	const parts = useParts();
	const live = useLive({ narrow, providers });
	// The tiles after Coding, other plugins' (the onboarding's Show me around), lit and open at once; none: Coding alone.
	const others = useHomeTiles();
	// The models are read once a provider is in Pi (how many it brought, Session defaults' rows), never before.
	const offered = useSessionModels(providers.length > 0 ? pi : undefined, "new");
	const models =
		offered.kind === "ready" && providers.length > 0
			? offered.rows.reduce((sum, row) => sum + row.models.length, 0)
			: undefined;
	const defaults = things.find((thing) => thing.defaults);
	const named = useMemo(
		() =>
			NAMED_KINDS.flatMap((kind) =>
				things.filter((thing) => thing.kind === kind || (thing.defaults && kind === "pi.sessions.defaults")),
			),
		[things],
	);
	useCentredHero(entrance, parts);
	useEntrance(entrance, parts);
	useSettledStart(returning, parts);

	// Back ends the drawer, not Home. Stop only an app opening: the provider landing closes its own drawer too.
	const departure = useRef<AbortController | undefined>(undefined);
	const { stop } = script;
	const cancelDeparture = useCallback(() => {
		if (departure.current === undefined) return;
		stop();
		departure.current.abort();
		departure.current = undefined;
		// A wire may have started drawing before its tile lit. Leave only completed connections.
		setView((was) => (was.wired === was.lit ? was : { ...was, wired: was.lit }));
	}, [stop]);
	useLayoutEffect(() => cancelDeparture, [cancelDeparture]);

	const openDrawer = useCallback(() => {
		openSheet("act", { ended: cancelDeparture });
	}, [openSheet, cancelDeparture]);
	// Widening releases the history entry.
	useEffect(() => {
		if (!narrow) closeDrawer();
	}, [narrow, closeDrawer]);

	const drawer: ActDrawer = {
		open: isOpen("act"),
		onOpenChange: (next) => {
			if (!next) return closeDrawer();
			if (returning) setView((was) => ({ ...was, act: "models" }));
			openDrawer();
		},
		trigger: returning ? (
			<Button className={styles.trigger} data-home-models="" hierarchy="secondary" iconStart={<KeyIcon />}>
				{t("models")}
			</Button>
		) : view.phase === "connected" && view.act === "connected" ? (
			<Button className={styles.trigger} data-home-open-connected="" hierarchy="secondary" iconStart={<KeyIcon />}>
				{t("connected")}
			</Button>
		) : view.phase === "connected" ? (
			<Button
				className={styles.trigger}
				data-home-open-defaults=""
				hierarchy="secondary"
				iconStart={<SettingsIcon />}
			>
				{t("sessionDefaults")}
			</Button>
		) : undefined,
	};

	const moments = {
		/** The choice comes into its whole: right after the intro beat by beat, else at once. */
		enter: (how: "now" | "none") =>
			script.run(async (step) => {
				// Only the first run's choice comes in; the returning Home is there at once.
				if (view.phase !== "choose") return;
				const beats = how === "now";
				if (beats) await step.wait(ASK_AT, "motion");
				await step.commit({ asks: true });
				if (!live.narrow.current) {
					if (beats) await step.wait(ACT_AT - ASK_AT, "motion");
					// The link waits for the act's arrival by itself (`LinkWire`).
					await step.commit({ link: SLOT_LINK });
					await step.wait(M.namedDelay, "motion");
					await nameOthers(step);
					return;
				}
				// On a phone the choice covers the map: the floor names Global's other things first, then the sheet rises.
				await step.wait(beats ? M.askLine : 300, "motion");
				await nameOthers(step);
				await step.wait(1100, "motion");
				await step.commit({ link: SLOT_LINK });
				await live.uncovered(step);
				if (live.narrow.current) openDrawer();
			}),
		/** Coding asks again, even if pressed before the choice's entrance finished. */
		ask: () => {
			if (!live.narrow.current) {
				setView((was) => ({ ...was, asks: true }));
				return;
			}
			script.stop();
			setView((was) => ({ ...was, asks: true, floor: "named", others: true, link: SLOT_LINK }));
			openDrawer();
		},
		land: (signedIn: SignedIn) =>
			script.run(async (step) => {
				await step.commit({ phase: "landing" });
				await step.wait(reducedMotion() ? 250 : M.signedHold);
				const provider = await live.provider(step);
				const slot = parts.slot();
				if (slot === null) return;
				const flies = !live.narrow.current && !reducedMotion() && signedIn.source !== null;
				let ghost: HTMLElement | undefined;
				if (!flies) {
					if (live.narrow.current) {
						closeDrawer();
						await step.commit({ link: undefined });
						parts.map.current?.scrollIntoView({ block: "center", behavior: reducedMotion() ? "auto" : "smooth" });
						await step.wait(400, "motion");
					} else {
						void sink(parts.act());
						await step.commit({ link: undefined });
					}
				} else if (signedIn.source !== null) {
					await step.commit({ link: undefined });
					// The stage keeps its height from here on: a shorter act next would re-centre the page and move the slot
					// right after the mark landed in it.
					const stage = parts.stage.current;
					if (stage !== null) stage.style.minBlockSize = `${stage.offsetHeight}px`;
					// The act leaves as the mark sets off, not before it; the slot turns to receive it about half way.
					void sink(parts.act(), 300);
					const receiving = setTimeout(() => setView((was) => ({ ...was, receiving: true })), 300);
					try {
						// From the provider's mark on its card as it is now (the card may have been drawn anew since its sign-in
						// began), else the mark the sign-in handed, else from the middle of the choice.
						const to = landingBox(slot, provider.kind);
						const marks = [parts.mark(provider.kind), signedIn.source];
						const source = marks.find(onScreen) ?? signedIn.source;
						ghost = await flyMark(source, to, flightStart(marks, parts.act(), to));
					} finally {
						clearTimeout(receiving);
					}
				}
				// The lock: the provider in the slot flashes once (on a phone after it appeared); the caption says what was
				// added; on a desktop Connected comes in as the mark lands (not earlier: its entrance moves the page
				// under a mark in flight).
				// Beside the script: a later moment (Continue pressed at once) ends it under the caption's step.
				void swapCaption(step, { caption: "added" }).catch((error: unknown) => {
					if (!stopped(error)) throw error;
				});
				const lock: Partial<View> = {
					landed: { thing: provider, arrival: flies ? "flight" : "appear" },
					receiving: false,
					asks: false,
				};
				await step.relayout(
					{ ...lock, act: "connected", link: { kind: "thing", thing: provider.thing } },
					parts.moving,
					450,
				);
				ghost?.remove();
				if (!flies) await step.wait(M.appear, "motion");
				await step.wait(M.landBeat, "motion");
				await step.commit({ floor: "disclosed" });
				await step.wait(disclosureLength(things), "motion");
				await step.commit({ floor: "settled" });
				await connect(step);
				await step.commit({ phase: "connected" });
				await live.uncovered(step);
				if (live.narrow.current) openDrawer();
			}),
		/** The app of the tile keyed `key` opens at `path`, growing out of its tile. */
		open: (key: string, path: string) => {
			cancelDeparture();
			script.run(async (step) => {
				const from = parts.tile(key);
				const home = parts.home.current;
				if (from === null || home === null) return;
				const controller = new AbortController();
				departure.current = controller;
				// The other tiles need no provider: no wire runs to them.
				if (key === CODING) await connect(step);
				step.check();
				const opening = view.phase === "returning" ? "quick" : "calm";
				const grown = await growFrom(from, boxOf(scrollerOf(home)), home, opening, controller.signal);
				step.check();
				// Navigate from the open drawer so the app replaces its entry. Its end must now leave the fade alone.
				departure.current = undefined;
				navigate(path);
				requestAnimationFrame(() => requestAnimationFrame(grown.fade));
			});
		},
	};

	/** The things the caption names light up, with its second line. */
	async function nameOthers(step: Steps<View>): Promise<void> {
		// Named already (the entrance hurried after it named them): they stay as they are.
		if (view.others) return;
		await step.commit({ floor: "named", others: true });
		void rise(parts.others(), { y: 4, duration: M.named });
	}

	/** The live wire runs from the provider to Coding, then its icon lights column by column. */
	async function connect(step: Steps<View>): Promise<void> {
		if (view.lit || parts.tile(CODING)?.dataset.state === "lit") return;
		setView((was) => ({ ...was, wired: true }));
		await step.wait(M.wire, "motion");
		setView((was) => ({ ...was, lit: true }));
		await step.wait(PIXEL_GLYPHS.coding.columns * M.iconStep + 150, "motion");
	}

	/** The caption's lines change: the old sink, the new rise. */
	async function swapCaption(step: Steps<View>, patch: Partial<View>): Promise<void> {
		await sink(parts.caption(), 200);
		await step.commit(patch);
		const box = parts.caption();
		if (box === null) return;
		for (const animation of box.getAnimations()) animation.cancel();
		await rise(box, { y: 6, duration: 450 });
	}

	useLandOnProvider(view.phase, providers, moments.land);
	useOnEntrance(entrance, moments.enter);
	useHurry(entrance, parts, () => moments.enter("none"));

	const openCoding = () => moments.open(CODING, homePath([], CodingApp));
	const pressCoding = () => {
		if (view.phase === "choose") moments.ask();
		else if (view.phase === "connected" || view.phase === "returning") openCoding();
	};
	const codingState = (): TileState => {
		if (view.lit) return "lit";
		if (view.asks || view.phase === "landing" || view.phase === "connected") return "asking";
		return view.phase === "choose" ? "aside" : "rest";
	};
	const center: FloorCenter =
		view.landed === undefined
			? { kind: "slot", receiving: view.receiving }
			: { kind: "provider", thing: view.landed.thing, arrival: view.landed.arrival };
	const active = new Set<ThingId>();
	if ((view.act === "connected" || view.act === "defaults") && view.landed !== undefined) {
		active.add(view.landed.thing.thing);
		if (view.act === "defaults" && defaults !== undefined) active.add(defaults.thing);
	}
	const caption: CaptionLine | undefined =
		view.caption === "adding"
			? { kind: "adding", named, others: view.others }
			: view.landed === undefined
				? undefined
				: { kind: "added", name: view.landed.thing.name, mark: view.landed.thing.kind };
	return (
		<div
			className={styles.home}
			data-home-app=""
			data-home-back={returning ? "" : undefined}
			data-phase={view.phase}
			ref={parts.home}
		>
			{others.ways}
			<div className={styles.heroArea}>
				<div className={returning ? styles.room : undefined} inert={returning}>
					<Hero heroRef={parts.hero} />
				</div>
				{returning ? <Welcome /> : null}
			</div>
			<div className={styles.stage} data-stage="" ref={parts.stage}>
				<figure aria-label={t("mapLabel")} className={styles.map} data-map="" ref={parts.map}>
					{returning ? null : (
						<MapWires
							ask={view.asks ? CODING : undefined}
							live={view.wired ? WIRED : UNWIRED}
							mapRef={parts.map}
						/>
					)}
					<div className={styles.tiles} data-home-tiles="">
						<AppTile
							data={{ "data-app-tile": CODING }}
							glyph={PIXEL_GLYPHS.coding}
							onPress={pressCoding}
							readyNote={t("ready")}
							state={codingState()}
							title={t("coding")}
						/>
						{others.tiles.map(({ part, tile }) => (
							<AppTile
								data={{ "data-app-tile": part }}
								glyph={tile.glyph}
								key={part}
								// Open at once, whatever the phase (Show me around begins by adding a provider itself).
								onPress={() => moments.open(part, tile.path)}
								readyNote={t("ready")}
								state="lit"
								title={tile.title}
							/>
						))}
					</div>
					{returning ? null : (
						<Floor
							active={active}
							center={center}
							hot={hot}
							named={named.map((thing) => thing.thing)}
							onHot={setHot}
							slotLabel={t("slotLabel")}
							stage={view.floor}
							things={things}
						/>
					)}
					{caption === undefined || returning ? null : <Caption hot={hot} line={caption} onHot={setHot} />}
				</figure>
				<FirstAct
					drawer={drawer}
					kind={view.act}
					models={models}
					onOpenCoding={openCoding}
					onSignedIn={moments.land}
					pi={pi}
					radius={radius}
					defaults={defaults}
					onShow={(act) => setView((was) => ({ ...was, act }))}
					onConnectedContinue={() => setView((was) => ({ ...was, act: "defaults", link: linkTo(defaults) }))}
					providers={providers}
				/>
				{narrow || returning ? null : <LinkWire act={view.act} link={view.link} stageRef={parts.stage} />}
			</div>
		</div>
	);
}

/** The link to the thing the act is about: Session defaults' square. */
function linkTo(defaults: GlobalThing | undefined): Link | undefined {
	return defaults === undefined ? undefined : { kind: "thing", thing: defaults.thing };
}

/** What `FirstAct` takes. */
type FirstActProps = {
	readonly kind: ActKind;
	readonly pi: WorkspaceId;
	readonly radius: IdOf<typeof RadiusAccount> | undefined;
	readonly models: number | undefined;
	/** Session defaults' thing: its square flashes when a pick is saved. */
	readonly defaults: GlobalThing | undefined;
	readonly onSignedIn: (signedIn: SignedIn) => void;
	readonly drawer: ActDrawer;
	/** Session defaults' Continue: opens Coding, the app that asked. */
	readonly onOpenCoding: () => void;
	/** Global's model providers (Models lists them). */
	readonly providers: readonly GlobalThing[];
	/** Shows another of the returning Home's acts (Models, its Session defaults' rows). */
	readonly onShow: (act: "models" | "modelsDefaults") => void;
	/** Connected's Continue: Session defaults. */
	readonly onConnectedContinue: () => void;
};

/** The act beside the map, for each of the first run's acts. */
function FirstAct(props: FirstActProps) {
	const { t } = useMessages(messages);
	switch (props.kind) {
		case "choose":
			return (
				<Act
					drawer={props.drawer}
					head={head(<AddIcon />, "slot", t("pickProvider"), undefined)}
					name="choose"
					sheet="sizes"
				>
					<ProviderChoice
						models={props.models}
						onSignedIn={props.onSignedIn}
						pi={props.pi}
						radius={props.radius}
					/>
				</Act>
			);
		case "connected":
			return (
				<Act
					drawer={props.drawer}
					head={head(<KeyIcon />, "info", t("connected"), t("global"))}
					name="connected"
					sheet="fit"
				>
					<ConnectedAct onContinue={props.onConnectedContinue} pi={props.pi} providers={props.providers} />
				</Act>
			);
		case "defaults":
			return (
				<Act
					drawer={props.drawer}
					head={head(<SettingsIcon />, "info", t("sessionDefaults"), t("global"))}
					name="defaults"
					sheet="fit"
				>
					<DefaultsAct
						defaults={props.defaults}
						onContinue={props.onOpenCoding}
						onSaved={() => flashSaved(props.defaults?.thing)}
						pi={props.pi}
					/>
				</Act>
			);
		case "models":
			return (
				<Act
					drawer={props.drawer}
					head={head(<KeyIcon />, "info", t("models"), t("global"))}
					name="models"
					sheet="fit"
				>
					<ModelsRows
						defaults={props.defaults}
						onDefaults={() => props.onShow("modelsDefaults")}
						pi={props.pi}
						providers={props.providers}
					/>
					<RadiusRows pi={props.pi} />
				</Act>
			);
		case "modelsDefaults":
			return (
				<Act
					drawer={props.drawer}
					head={head(<SettingsIcon />, "info", t("sessionDefaults"), t("global"))}
					name="defaults"
					sheet="fit"
				>
					<DefaultsRows
						defaults={props.defaults}
						onSaved={() => flashSaved(props.defaults?.thing)}
						pi={props.pi}
					/>
					<Button className={styles.quiet} hierarchy="tertiary" onClick={() => props.onShow("models")}>
						{t("backToModels")}
					</Button>
				</Act>
			);
	}
}

/**
 * The returning Home's welcome in the hero's room, centred in it (the hero itself unseen, keeping the room's size; the
 * welcome takes none): the person's initial and greeting.
 */
function Welcome() {
	return (
		<div className={styles.welcome} data-home-welcome="">
			<Greeting />
		</div>
	);
}

/** An act's head. */
function head(icon: ReactNode, kind: "slot" | "info", title: string, meta: string | undefined): ActHead {
	return { mini: <Mini kind={kind}>{icon}</Mini>, title, meta };
}

/** A pick saved in Session defaults: its square flashes (a colour, no motion: with reduced motion too). */
function flashSaved(thing: ThingId | undefined): void {
	if (thing === undefined) return;
	const square = document.querySelector(`[data-thing-id="${thing}"]`);
	if (square === null) return;
	const rest = getComputedStyle(square).backgroundColor;
	square.animate([{ backgroundColor: "#fff5b4" }, { backgroundColor: rest }], {
		duration: 700,
		easing: EASE_OUT,
	});
}

/** The parts the scripts move and measure. */
type Parts = ReturnType<typeof useParts>;

/** Refs to the page's parts, and finders for the ones drawn by other components. */
function useParts() {
	const home = useRef<HTMLDivElement>(null);
	const hero = useRef<HTMLElement>(null);
	const stage = useRef<HTMLDivElement>(null);
	const map = useRef<HTMLElement>(null);
	return useMemo(() => {
		const find = <E extends Element>(selector: string) => stage.current?.querySelector<E>(selector) ?? null;
		return {
			home,
			hero,
			stage,
			map,
			act: () => find<HTMLElement>("[data-act-panel]"),
			/** A provider kind's mark on its card in the choice, as drawn now. */
			mark: (kind: KindName) =>
				document.querySelector<HTMLElement>(`[data-home-providers] [data-mark-of="${CSS.escape(kind)}"]`),
			caption: () => find<HTMLElement>("[data-caption]"),
			others: () => find<HTMLElement>("[data-others]"),
			floor: () => find<HTMLElement>("[data-floor]"),
			slot: () => find<HTMLElement>("[data-slot]"),
			tile: (key: string) => find<HTMLElement>(`[data-app-tile="${CSS.escape(key)}"]`),
			/** Every app's tile, Coding's first. */
			tiles: () => [...(stage.current?.querySelectorAll<HTMLElement>("[data-app-tile]") ?? [])],
			/** What a relayout moves: the hero, the map and the act. */
			moving: () => [hero.current, map.current, find("[data-act-panel]")],
		};
	}, []);
}

/** What `useLive` reads. */
type LiveProps = {
	readonly narrow: boolean;
	readonly providers: readonly GlobalThing[];
};

/**
 * What the scripts read live (a script outlives the render it started in): whether the page is narrow; the provider
 * that landed once one is listed (Radius makes its models provider a moment after its sign-in); and the moment Home is
 * covered by no modal route (the person's settings), which a drawer opening by itself would hide.
 */
function useLive({ narrow, providers }: LiveProps) {
	const narrowRef = useRef(narrow);
	narrowRef.current = narrow;
	const covered = useModalRouteView().kind !== "none";
	const coveredRef = useRef(covered);
	const uncovering = useRef<(() => void)[]>([]);
	useEffect(() => {
		coveredRef.current = covered;
		if (covered) return;
		const ready = uncovering.current;
		uncovering.current = [];
		for (const resolve of ready) resolve();
	}, [covered]);
	const listed = useRef(providers);
	const waiting = useRef<(() => void)[]>([]);
	useEffect(() => {
		listed.current = providers;
		if (providers.length === 0) return;
		const ready = waiting.current;
		waiting.current = [];
		for (const resolve of ready) resolve();
	}, [providers]);
	return {
		narrow: narrowRef,
		uncovered: async (step: Steps<View>): Promise<void> => {
			while (coveredRef.current) {
				await new Promise<void>((resolve) => uncovering.current.push(resolve));
				step.check();
			}
		},
		provider: async (step: Steps<View>): Promise<GlobalThing> => {
			while (listed.current[0] === undefined) {
				await new Promise<void>((resolve) => waiting.current.push(resolve));
				step.check();
			}
			return listed.current[0];
		},
	};
}

/**
 * A provider listed while the choice shows without a sign-in of the choice's (one added from All model providers'
 * sheet, or on another page) lands too, its mark appearing in place; a moment's grace lets the choice's own sign-in
 * hand its card's mark first.
 */
function useLandOnProvider(phase: Phase, providers: readonly GlobalThing[], land: (signedIn: SignedIn) => void): void {
	const landRef = useRef(land);
	landRef.current = land;
	const some = providers.length > 0;
	useEffect(() => {
		if (phase !== "choose" || !some) return;
		const timer = setTimeout(() => landRef.current({ source: null }), 1500);
		return () => clearTimeout(timer);
	}, [phase, some]);
}

/** The choice comes into its whole once the intro handed over or won't play (`moments.enter`), once. */
function useOnEntrance(entrance: Entrance, enter: (how: "now" | "none") => void): void {
	const enterRef = useRef(enter);
	enterRef.current = enter;
	useEffect(() => {
		if (entrance === "now" || entrance === "none") enterRef.current(entrance);
		else if (entrance === "brisk") enterRef.current("none");
	}, [entrance]);
}

/**
 * While the parts come in one after another, a key or a press brings them in at once: every arrival finished (so
 * nothing invisible takes the press or the focus) and the choice's steps run on without their beats (`hurry`).
 */
function useHurry(entrance: Entrance, parts: Parts, hurry: () => void): void {
	const hurryRef = useRef(hurry);
	hurryRef.current = hurry;
	useEffect(() => {
		const home = parts.home.current;
		if (home === null || entrance !== "now" || reducedMotion()) return;
		const stop = () => {
			clearTimeout(timer);
			removeEventListener("keydown", key, true);
			removeEventListener("pointerdown", now, true);
		};
		const now = () => {
			stop();
			finishArrivals(home);
			hurryRef.current();
		};
		const key = (event: KeyboardEvent) => {
			if (!event.metaKey && !event.ctrlKey && !event.altKey) now();
		};
		// Captured, so the arrivals are finished before the press or the key lands on what they bring in.
		addEventListener("keydown", key, true);
		addEventListener("pointerdown", now, true);
		const timer = setTimeout(stop, ENTRANCE_ENDS);
		return stop;
	}, [entrance, parts]);
}

/** When the entrance's last part that takes a press is in (the act's arrival). */
const ENTRANCE_ENDS = ACT_AT + M.actIn;

/** Finishes the arrivals running in `home` (a looping one, a spinner, is no arrival: it has no end to finish at). */
function finishArrivals(home: Element): void {
	for (const animation of home.getAnimations({ subtree: true }))
		if (Number.isFinite(Number(animation.effect?.getComputedTiming().endTime))) animation.finish();
}

/** Where in the view the lockup waits while the intro plays: its middle this far down the view. */
const CENTRE = 0.45;

/**
 * While the intro plays the hero waits centred in the view, moved there from its place (a transform, so nothing else
 * in the layout moves; again as the view or the page resizes): the intro builds the lockup there. Not with reduced motion: then
 * the hero fades in where it lives. `useEntrance` moves it back into its place.
 */
function useCentredHero(entrance: Entrance, parts: Parts): void {
	useLayoutEffect(() => {
		const hero = parts.hero.current;
		if (hero === null || entrance !== "playing" || reducedMotion()) return;
		const view = scrollerOf(hero);
		const centre = () => {
			hero.style.transform = "";
			const at = hero.getBoundingClientRect();
			const area = view.getBoundingClientRect();
			const top = Math.max(area.top, 0);
			const middle = top + (Math.min(area.bottom, innerHeight) - top) * CENTRE;
			hero.style.transform = `translateY(${Math.round(middle - (at.top + at.height / 2))}px)`;
		};
		centre();
		const observer = new ResizeObserver(centre);
		observer.observe(view);
		// The page's own height moves the hero's place too (the column is centred while it fits).
		if (parts.home.current !== null) observer.observe(parts.home.current);
		return () => observer.disconnect();
	}, [entrance, parts]);
}

/** The returning Home starts settled: finish its parts' arrivals before the first paint. */
function useSettledStart(returning: boolean, parts: Parts): void {
	useLayoutEffect(() => {
		const home = parts.home.current;
		if (!returning || home === null) return;
		finishArrivals(home);
	}, [returning, parts]);
}

/**
 * Right after the intro, what was waiting hidden under it (`home.module.css`) comes in at its beat: the tagline's
 * phrases in reading order under the centred lockup, the lockup up into its place, then the apps one after another,
 * the floor, the caption's first line and (a desktop's) the act from the side, each inert until it arrived
 * (`untilArrived`); `moments.enter`
 * draws the ask's line and names the floor's things at theirs. Brisk (the intro cut short), the same parts come in
 * together within half a second, the lockup moving up at once. With reduced motion all of it fades in at once where it
 * lives. Without the intro, the hero is where it lives at once.
 */
function useEntrance(entrance: Entrance, parts: Parts): void {
	useLayoutEffect(() => {
		const hero = parts.hero.current;
		if (hero === null || (entrance !== "now" && entrance !== "brisk" && entrance !== "none")) return;
		const centred = hero.style.transform;
		hero.style.transform = "";
		if (entrance === "none") return;
		const beats = entrance === "now" ? BEATS : BRISK;
		const phrases = hero.querySelectorAll("[data-phrase]");
		phrases.forEach(
			(phrase, index) => void rise(phrase, { delay: index * beats.phraseGap, y: 6, duration: beats.rise }),
		);
		// The lockup holds where the intro built it until its beat (filling backwards), then moves up into its place.
		if (centred !== "" && !reducedMotion())
			hero.animate([{ transform: centred }, { transform: "none" }], {
				duration: beats.lockupMove,
				delay: beats.move,
				easing: beats.lockupEasing,
				fill: "backwards",
			});
		for (const [index, tile] of parts.tiles().entries())
			untilArrived(tile, rise(tile, { delay: beats.tiles + index * beats.stagger, duration: beats.rise }));
		const floor = parts.floor();
		untilArrived(floor, rise(floor, { delay: beats.floor, y: 8, duration: beats.rise }));
		const caption = parts.caption();
		untilArrived(caption, rise(caption, { delay: beats.caption, y: 6, duration: beats.rise }));
		const act = parts.act();
		if (act === null) return;
		// It came in from the side as it mounted, unseen under the intro: again, at its beat.
		for (const animation of act.getAnimations()) animation.cancel();
		untilArrived(act, settled(enterFromSide(act, beats.act)));
	}, [entrance, parts]);
}

/**
 * A part of the entrance takes no press, click or focus until `arrival` ended (finished or cancelled): a press where
 * it is still waiting or on its way (the one that skipped the intro, too, or one bringing the parts in at once) reaches
 * nothing under it.
 */
function untilArrived(part: HTMLElement | null, arrival: Promise<void>): void {
	if (part === null) return;
	part.inert = true;
	void arrival.then(() => {
		part.inert = false;
	});
}

/** An entrance's beats, in ms from the intro's end: each part's delay, the rises' length, the lockup's move. */
type Beats = {
	readonly phraseGap: number;
	readonly rise: number;
	readonly move: number;
	readonly lockupMove: number;
	readonly lockupEasing: string;
	readonly tiles: number;
	readonly stagger: number;
	readonly floor: number;
	readonly caption: number;
	readonly act: number;
};

/** The entrance after the intro played to its end: one thing starts moving at a time. */
const BEATS: Beats = {
	phraseGap: M.phraseGap,
	rise: M.rise,
	move: MOVE_AT,
	lockupMove: M.lockupMove,
	lockupEasing: EASE_IN_OUT,
	tiles: TILES_AT,
	stagger: M.riseStagger,
	floor: FLOOR_AT,
	caption: CAPTION_AT,
	act: ACT_AT,
};

/** The entrance after the intro was cut short: everything at once, the order kept in a short stagger. */
const BRISK: Beats = {
	phraseGap: 60,
	rise: 350,
	move: 0,
	lockupMove: 450,
	lockupEasing: EASE_OUT,
	tiles: 100,
	stagger: 60,
	floor: 160,
	caption: 200,
	act: 150,
};
