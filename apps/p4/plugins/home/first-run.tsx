// The first run (`FirstRun`): a new Pi's Home until the person leaves it. The hero, then the map: the two apps (Coding,
// Craft an app) and, once one is pressed, Global's things as a floor under them with the slot of the thing being added;
// beside the map the act (a sheet on a phone). Pressing an app asks for a model provider: the floor opens with its
// caption, a dashed line runs from the app into the slot, the provider choice comes in beside it and the things the
// caption names light up. A sign-in finished lands the provider: its mark flies from its card into the slot (on a phone
// it appears there), Global's things light ring by ring (those not in effect muted), the live wire runs to the app and
// its icon lights; the act becomes Global's Session defaults, with Continue into the app. Pressing a lit app (or
// Continue) opens it, growing out of its tile. While the Pi is new, "Restore it from a backup" opens the backup's
// restore in the act instead. Each moment is a script over the view (`useScript`), so it can be ended (the choice
// closed: the asking app pressed again, Escape, or the phone sheet's ×). Craft an app opens where `useCraftWay` says:
// a tap another plugin's way sends elsewhere (the onboarding's craft track on a new Pi) goes there without asking for a
// provider.

import { Button } from "@earendil-works/elanor-react";
import type { IdOf, ThingId, WorkspaceId } from "@earendil-works/p4/v1";
import { CodingApp } from "@earendil-works/p4/v1/coding";
import { ThisDevice } from "@earendil-works/p4/v1/environments";
import type { RadiusAccount } from "@earendil-works/p4/v1/radius";
import { CodingToolsKind } from "@earendil-works/p4/v1/tools";
import {
	AddIcon,
	CloudIcon,
	homePath,
	navigate,
	SettingsIcon,
	useComponent,
	useMessages,
	useNarrowViewport,
} from "@earendil-works/p4/v1/web";
import { RestoreBackup } from "@earendil-works/p4/v1/web/backup";
import { useSessionModels } from "@earendil-works/p4/v1/web/providers";
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Act, type ActHead, slideDown } from "./act.tsx";
import { Mini } from "./act-mini.tsx";
import { AppTile, PIXEL_GLYPHS, type TileState } from "./app-tile.tsx";
import { Caption, type CaptionLine } from "./caption.tsx";
import { DefaultsAct, type FirstApp } from "./defaults-act.tsx";
import { CRAFT_PATH } from "./destinations.ts";
import styles from "./first-run.module.css";
import { boxOf, flyMark, growFrom, landingBox, scrollerOf } from "./flight.ts";
import { disclosureLength, Floor, type FloorCenter, type FloorStage } from "./floor.tsx";
import type { GlobalThing } from "./global-things.ts";
import { Hero } from "./hero.tsx";
import { useCraftWay } from "./home-parts.tsx";
import { messages } from "./messages.ts";
import { M, reducedMotion, rise, sink } from "./motion.ts";
import { ProviderChoice, type SignedIn } from "./provider-choice.tsx";
import { markTypeOf } from "./provider-mark.tsx";
import { RadiusRows } from "./radius-rows.tsx";
import { type Steps, useScript } from "./script.ts";
import { type Link, LinkWire, MapWires } from "./wires.tsx";

/** What the first run takes (see `FirstRun`). */
export type FirstRunProps = {
	readonly pi: WorkspaceId;
	/** Global's things but the model providers, in Home's order. */
	readonly things: readonly GlobalThing[];
	/** Global's model providers. */
	readonly providers: readonly GlobalThing[];
	readonly radius: IdOf<typeof RadiusAccount> | undefined;
	/** Right after the intro: the hero's phrases and the map rise in. */
	readonly entering: boolean;
};

/** Where the first run is. */
type Phase = "first" | "choose" | "landing" | "connected" | "restore";

/** The act beside the map. */
type ActKind = "choose" | "defaults" | "restore";

/** The provider that landed in the slot, and how it came (flown in from its card, or appearing in place). */
type Landed = { readonly thing: GlobalThing; readonly mark: string; readonly arrival: "flight" | "appear" };

/** Everything the first run draws (each script step patches it). */
type View = {
	readonly phase: Phase;
	readonly origin: FirstApp;
	readonly ask: FirstApp | undefined;
	readonly live: readonly FirstApp[];
	readonly lit: readonly FirstApp[];
	readonly floor: FloorStage | undefined;
	readonly others: boolean;
	readonly caption: "adding" | "added" | undefined;
	readonly receiving: boolean;
	readonly landed: Landed | undefined;
	readonly act: ActKind | undefined;
	readonly offer: boolean;
	readonly link: Link | undefined;
};

const START: View = {
	phase: "first",
	origin: "coding",
	ask: undefined,
	live: [],
	lit: [],
	floor: undefined,
	others: false,
	caption: undefined,
	receiving: false,
	landed: undefined,
	act: undefined,
	offer: true,
	link: undefined,
};

/** The things the caption names, by kind, in its order. */
const NAMED_KINDS: readonly string[] = [CodingToolsKind.name, "pi.sessions.defaults", ThisDevice.name];

/** The first run (see the file's head). */
export function FirstRun({ pi, things, providers, radius, entering }: FirstRunProps) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const [view, setView] = useState(START);
	const [hot, setHot] = useState<ThingId>();
	const script = useScript(setView);
	const parts = useParts();
	const live = useLive({ narrow, providers });
	const craft = useCraftWay();
	const craftPath = craft.path;
	const Restore = useComponent(RestoreBackup);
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
	useEntrance(entering, parts);

	const moments = {
		ask: (origin: FirstApp) =>
			script.run(async (step) => {
				await step.commit({ phase: "choose", origin });
				void sink(parts.offer.current, 200);
				await step.relayout(
					{ floor: "asking", caption: "adding", others: false, offer: false },
					parts.moving,
					M.relayout,
				);
				void rise(parts.caption(), { y: 6, duration: 450, delay: 150 });
				if (!reducedMotion()) {
					void rise(parts.floor(), { y: 8, duration: M.rise, delay: 80 });
					await step.wait(450);
				}
				await step.commit({ ask: origin });
				await step.wait(M.askLine, "motion");
				if (live.narrow.current) {
					// On a phone the choice covers the map: the floor names Global's other things first, then the sheet rises.
					await step.wait(300, "motion");
					await nameOthers(step);
					await step.wait(1100, "motion");
					await step.commit({ act: "choose", link: undefined });
					makeRoom(parts, "choose");
					return;
				}
				await step.relayout({ act: "choose", link: { kind: "slot" } }, parts.moving, M.relayout);
				await step.wait(M.namedDelay, "motion");
				await nameOthers(step);
			}),
		switchAsk: (origin: FirstApp) => setView((was) => ({ ...was, origin, ask: origin })),
		close: () =>
			script.run(async (step) => {
				if (live.narrow.current) await slideDown(parts.sheet());
				else await sink(parts.act(), 200);
				clearRoom(parts);
				setHot(undefined);
				await step.relayout({ ...START, offer: true }, parts.moving, M.relayout);
			}),
		restore: () =>
			script.run(async (step) => {
				await step.commit({ phase: "restore" });
				await sink(parts.offer.current, 200);
				await step.relayout({ offer: false, act: "restore" }, parts.moving, M.relayout);
			}),
		land: (signedIn: SignedIn) =>
			script.run(async (step) => {
				await step.commit({ phase: "landing" });
				await step.wait(reducedMotion() ? 250 : M.signedHold);
				const provider = await live.provider(step);
				const mark = markTypeOf(provider.kind);
				const slot = parts.slot();
				if (slot === null) return;
				const flies = !live.narrow.current && !reducedMotion() && signedIn.source !== null;
				let ghost: HTMLElement | undefined;
				if (!flies) {
					if (live.narrow.current) {
						await slideDown(parts.sheet());
						await step.commit({ act: undefined, link: undefined });
						clearRoom(parts);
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
						ghost = await flyMark(signedIn.source, landingBox(slot, mark));
					} finally {
						clearTimeout(receiving);
					}
				}
				// The lock: the provider in the slot flashes once (on a phone after it appeared); the caption says what was
				// added; on a desktop Session defaults comes in as the mark lands (not earlier: its entrance moves the page
				// under a mark in flight).
				void swapCaption(step, { caption: "added" });
				const lock: Partial<View> = {
					landed: { thing: provider, mark, arrival: flies ? "flight" : "appear" },
					receiving: false,
					ask: undefined,
				};
				await step.relayout(
					live.narrow.current ? lock : { ...lock, act: "defaults", link: linkTo(defaults) },
					parts.moving,
					450,
				);
				ghost?.remove();
				if (!flies) await step.wait(M.appear, "motion");
				await step.wait(M.landBeat, "motion");
				await step.commit({ floor: "disclosed" });
				await step.wait(disclosureLength(things.length + 1), "motion");
				await step.commit({ floor: "settled" });
				const origin = view.origin;
				await connect(step, origin);
				await step.commit({ phase: "connected" });
				if (live.narrow.current) {
					await step.commit({ act: "defaults" });
					makeRoom(parts, "defaults");
				}
			}),
		open: (app: FirstApp) =>
			script.run(async (step) => {
				const path = app === "craft" ? craftPath : homePath([], CodingApp);
				if (live.narrow.current) void slideDown(parts.sheet());
				await connect(step, app);
				await leave(app, path);
			}),
		/** A Craft an app tap another plugin's way sends elsewhere: there, before any provider is in. */
		craftWay: () =>
			script.run(async () => {
				if (live.narrow.current) void slideDown(parts.sheet());
				await leave("craft", craftPath);
			}),
	};

	/** Leaves home for `path`, the page growing out of `app`'s tile. */
	async function leave(app: FirstApp, path: string): Promise<void> {
		const tile = parts.tile(app);
		const home = parts.home.current;
		if (tile === null || home === null) return;
		const grown = await growFrom(tile, boxOf(scrollerOf(home)), home);
		navigate(path);
		requestAnimationFrame(() => requestAnimationFrame(grown.fade));
	}

	/** The things the caption names light up, with its second line. */
	async function nameOthers(step: Steps<View>): Promise<void> {
		await step.commit({ floor: "named", others: true });
		void rise(parts.others(), { y: 4, duration: M.named });
	}

	/** The live wire runs from the provider to `app`, then its icon lights column by column. */
	async function connect(step: Steps<View>, app: FirstApp): Promise<void> {
		if (view.lit.includes(app) || parts.tile(app)?.dataset.state === "lit") return;
		setView((was) => ({ ...was, live: was.live.includes(app) ? was.live : [...was.live, app] }));
		await step.wait(M.wire, "motion");
		setView((was) => ({ ...was, lit: [...was.lit, app] }));
		await step.wait(PIXEL_GLYPHS[app].columns * M.iconStep + 150, "motion");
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

	const press = (app: FirstApp) => {
		// A Craft an app tap another plugin's way sends elsewhere goes there (that way brings its own provider step).
		const asking = view.phase === "first" || view.phase === "choose";
		if (app === "craft" && craftPath !== CRAFT_PATH && asking) moments.craftWay();
		else if (view.phase === "first") moments.ask(app);
		else if (view.phase === "choose") {
			// The asking app pressed again closes the choice it opened (its × says so); the other one asks instead.
			if (app === view.ask) moments.close();
			else moments.switchAsk(app);
		} else if (view.phase === "connected") moments.open(app);
	};
	const tileState = (app: FirstApp): TileState => {
		if (view.lit.includes(app)) return "lit";
		if (
			view.ask === app ||
			(view.phase === "landing" && view.origin === app) ||
			(view.phase === "connected" && view.origin === app && !view.lit.includes(app))
		)
			return "asking";
		return view.phase === "choose" ? "aside" : "rest";
	};
	const center: FloorCenter =
		view.landed === undefined
			? { kind: "slot", receiving: view.receiving }
			: { kind: "provider", thing: view.landed.thing, mark: view.landed.mark, arrival: view.landed.arrival };
	const active = new Set<ThingId>();
	if (view.act === "defaults" && view.landed !== undefined) {
		active.add(view.landed.thing.thing);
		if (defaults !== undefined) active.add(defaults.thing);
	}
	const caption: CaptionLine | undefined =
		view.caption === "adding"
			? { kind: "adding", named, others: view.others }
			: view.caption === "added" && view.landed !== undefined
				? { kind: "added", name: view.landed.thing.name, mark: view.landed.mark }
				: undefined;
	return (
		<div
			className={styles.home}
			data-floor={view.floor === undefined ? "none" : "grid"}
			data-home-app=""
			data-phase={view.phase}
			ref={parts.home}
		>
			{craft.way}
			<Hero heroRef={parts.hero} />
			<div className={styles.stage} data-stage="" ref={parts.stage}>
				<figure aria-label={t("mapLabel")} className={styles.map} data-map="" ref={parts.map}>
					<MapWires ask={view.ask} live={view.live} mapRef={parts.map} />
					<div className={styles.tiles}>
						{(["coding", "craft"] as const).map((app) => (
							<AppTile
								closes={view.phase === "choose" && view.ask === app}
								data={tileData(app, craftPath !== CRAFT_PATH)}
								face={{ kind: "pixels", glyph: PIXEL_GLYPHS[app] }}
								key={app}
								onPress={() => press(app)}
								place="first"
								readyNote={t("ready")}
								state={tileState(app)}
								title={app === "coding" ? t("coding") : t("craftApp")}
							/>
						))}
					</div>
					{view.floor === undefined ? null : (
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
					{caption === undefined ? null : <Caption hot={hot} line={caption} onHot={setHot} />}
				</figure>
				{view.act === undefined ? null : (
					<FirstAct
						kind={view.act}
						models={models}
						onClose={moments.close}
						onOpen={moments.open}
						onSignedIn={moments.land}
						origin={view.origin}
						pi={pi}
						radius={radius}
						defaults={defaults}
						signedInRadius={view.landed?.mark === "radius"}
					/>
				)}
				{narrow ? null : <LinkWire act={view.act} link={view.link} stageRef={parts.stage} />}
			</div>
			{view.offer && Restore !== undefined ? (
				// Only while a restore can replace the Pi: its owner's, before any session (the backup plugin decides).
				<Restore
					entry={
						<p className={styles.offer} data-restore-offer="" ref={parts.offer}>
							{t("restoreAsk")}{" "}
							<Button className={styles.inline} hierarchy="tertiary" onClick={moments.restore}>
								{t("restoreLink")}
							</Button>
						</p>
					}
				/>
			) : null}
		</div>
	);
}

/** A tile's data: its app, and Craft an app's where its next tap goes (`track`: another plugin's way, `useCraftWay`). */
function tileData(app: FirstApp, craftTrack: boolean): Readonly<Record<`data-${string}`, string>> {
	return app === "craft"
		? { "data-app-tile": app, "data-opens": craftTrack ? "track" : "craft" }
		: { "data-app-tile": app };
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
	readonly origin: FirstApp;
	readonly signedInRadius: boolean;
	/** Session defaults' thing: its square flashes when a pick is saved. */
	readonly defaults: GlobalThing | undefined;
	readonly onSignedIn: (signedIn: SignedIn) => void;
	readonly onClose: () => void;
	readonly onOpen: (app: FirstApp) => void;
};

/** The act beside the map, for each of the first run's acts. */
function FirstAct(props: FirstActProps) {
	const { t } = useMessages(messages);
	const Restore = useComponent(RestoreBackup);
	switch (props.kind) {
		case "choose":
			return (
				<Act
					head={head(<AddIcon />, "slot", t("pickProvider"), undefined)}
					name="choose"
					onClose={props.onClose}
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
		case "defaults":
			return (
				<Act head={head(<SettingsIcon />, "info", t("sessionDefaults"), t("global"))} name="defaults" sheet="fit">
					<DefaultsAct
						defaults={props.defaults}
						onContinue={props.onOpen}
						onSaved={() => flashSaved(props.defaults?.thing)}
						origin={props.origin}
						pi={props.pi}
						radius={props.signedInRadius ? <RadiusRows pi={props.pi} place="connected" /> : undefined}
					/>
				</Act>
			);
		case "restore":
			return (
				<Act
					head={head(<CloudIcon />, "info", t("restoreTitle"), t("piIsNew"))}
					name="restore"
					onClose={props.onClose}
					sheet="modal"
				>
					{Restore === undefined ? null : <Restore />}
					<Button className={styles.quiet} hierarchy="tertiary" onClick={props.onClose}>
						{t("back")}
					</Button>
				</Act>
			);
	}
}

/** An act's head. */
function head(icon: ReactNode, kind: "slot" | "info", title: string, meta: string | undefined): ActHead {
	return { mini: <Mini kind={kind}>{icon}</Mini>, title, meta };
}

/** A pick saved in Session defaults: its square flashes (nothing with reduced motion). */
function flashSaved(thing: ThingId | undefined): void {
	if (thing === undefined || reducedMotion()) return;
	const square = document.querySelector(`[data-thing-id="${thing}"]`);
	if (square === null) return;
	const rest = getComputedStyle(square).backgroundColor;
	square.animate([{ backgroundColor: "#fff5b4" }, { backgroundColor: rest }], {
		duration: 700,
		easing: "cubic-bezier(0.22, 1, 0.36, 1)",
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
	const offer = useRef<HTMLParagraphElement>(null);
	return useMemo(() => {
		const find = <E extends Element>(selector: string) => stage.current?.querySelector<E>(selector) ?? null;
		return {
			home,
			hero,
			stage,
			map,
			offer,
			act: () => find<HTMLElement>("[data-act-panel]"),
			sheet: () => document.querySelector<HTMLElement>("[data-act-sheet]"),
			caption: () => find<HTMLElement>("[data-caption]"),
			others: () => find<HTMLElement>("[data-others]"),
			floor: () => find<HTMLElement>("[data-floor]"),
			slot: () => find<HTMLElement>("[data-slot]"),
			tile: (app: FirstApp) => find<HTMLElement>(`[data-app-tile="${app}"]`),
			/** What a relayout moves: the hero, the map, the act and the restore offer. */
			moving: () => [hero.current, map.current, find("[data-act-panel]"), offer.current],
		};
	}, []);
}

/**
 * What the scripts read live (a script outlives the render it started in): whether the page is narrow, and the
 * provider that landed once one is listed (Radius makes its models provider a moment after its sign-in).
 */
function useLive({ narrow, providers }: { readonly narrow: boolean; readonly providers: readonly GlobalThing[] }) {
	const narrowRef = useRef(narrow);
	narrowRef.current = narrow;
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

/**
 * Right after the intro: the phrases rise in reading order, 500 ms apart; then the map, its tiles one after another,
 * and the restore offer. The map waits for the last phrase, so one thing moves at a time.
 */
function useEntrance(entering: boolean, parts: Parts): void {
	useLayoutEffect(() => {
		if (!entering) return;
		const phrases = parts.hero.current?.querySelectorAll("[data-phrase]") ?? [];
		phrases.forEach((phrase, index) => void rise(phrase, { delay: index * M.phraseGap, y: 6 }));
		const mapAt = reducedMotion() ? 0 : 2 * M.phraseGap + 150;
		if (parts.map.current !== null) void rise(parts.map.current, { delay: mapAt, y: 12 });
		for (const [index, app] of (["coding", "craft"] as const).entries()) {
			const tile = parts.tile(app);
			if (tile !== null) void rise(tile, { delay: mapAt + 150 + index * M.riseStagger });
		}
		if (parts.offer.current !== null) void rise(parts.offer.current, { delay: mapAt + 700, y: 4 });
	}, [entering, parts]);
}

/**
 * On a phone the act's sheet covers the bottom of the page: room under the page, then the map scrolled so the floor
 * and its caption sit right above the sheet (the floor alone where both don't fit).
 */
function makeRoom(parts: Parts, kind: "choose" | "defaults"): void {
	const home = parts.home.current;
	const sheet = parts.sheet();
	if (home === null || sheet === null) return;
	const height = sheet.offsetHeight;
	home.style.paddingBlockEnd = kind === "choose" ? `${Math.round(innerHeight * 0.92) + 24}px` : `${height + 24}px`;
	const floor = parts.floor()?.getBoundingClientRect();
	const caption = parts.caption()?.getBoundingClientRect();
	if (floor === undefined || caption === undefined) return;
	const end = innerHeight - height - 12;
	const target = caption.bottom - floor.top <= end - home.getBoundingClientRect().top ? caption.bottom : floor.bottom;
	scrollerOf(home).scrollBy({ top: target - end, behavior: reducedMotion() ? "auto" : "smooth" });
}

/** The sheet gone: the page's room under it goes too. */
function clearRoom(parts: Parts): void {
	if (parts.home.current !== null) parts.home.current.style.paddingBlockEnd = "";
}
