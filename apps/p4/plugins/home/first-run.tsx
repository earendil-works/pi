// The first run (`FirstRun`): a new Pi's Home until the person leaves it. It opens with the choice open, Coding asking:
// the hero, then the map: the two apps (Coding, Craft an app), Global's things as a floor under them with the slot of
// the thing being added and its caption, a dashed line from the asking app into the slot; beside the map the act, the
// provider choice (on a phone a sheet, risen once the map came in); while the Pi is new, "Restore it from a backup"
// at the page's foot (on a phone, while the choice's sheet is up, at the sheet's foot). While the intro plays, the hero
// waits centred in the view (`useCentredHero`), so the intro builds the lockup there, as large as it stays; once it
// handed over the tagline rises, then the finished lockup moves up into its place and the parts come in one after
// another (`useEntrance`, `moments.enter`); without the intro they are there at once. Pressing the other app
// makes it the asking one. A sign-in finished lands the provider: its mark flies from its card into the slot (on a
// phone it appears there), Global's things light ring by ring (those not in effect muted), the live wire runs to the
// app and its icon lights; the act becomes Global's Session defaults, with Continue into the app. Pressing a lit app
// (or Continue) opens it, growing out of its tile. The restore opens the backup's restore in the act; its Back (Escape,
// the phone sheet's ×) returns to the act it replaced. There is no first screen to fold back to: on a desktop the
// choice stays, on a phone its sheet's × lowers it and the asking app raises it again. Each moment is a script over
// the view (`useScript`), so a later one ends it. Craft an app opens where `useCraftWay` says: a tap another plugin's
// way sends elsewhere (the onboarding's craft track on a new Pi) goes there without asking for a provider.

import { Button, Heading } from "@earendil-works/elanor-react";
import type { IdOf, KindName, ThingId, WorkspaceId } from "@earendil-works/p4/v1";
import { CodingApp } from "@earendil-works/p4/v1/coding";
import { ThisDevice } from "@earendil-works/p4/v1/environments";
import { type RadiusAccount, RadiusModels } from "@earendil-works/p4/v1/radius";
import { CodingToolsKind } from "@earendil-works/p4/v1/tools";
import {
	AddIcon,
	CloudIcon,
	homePath,
	KeyIcon,
	navigate,
	SettingsIcon,
	useComponent,
	useMe,
	useMessages,
	useNarrowViewport,
} from "@earendil-works/p4/v1/web";
import { RestoreBackup } from "@earendil-works/p4/v1/web/backup";
import { PersonInitial } from "@earendil-works/p4/v1/web/chrome";
import { useSessionModels } from "@earendil-works/p4/v1/web/providers";
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Act, type ActHead, enterFromSide, slideDown } from "./act.tsx";
import { Mini } from "./act-mini.tsx";
import { AppTile, PIXEL_GLYPHS, type TileState } from "./app-tile.tsx";
import { Caption, type CaptionLine } from "./caption.tsx";
import { DefaultsAct, DefaultsRows, type FirstApp } from "./defaults-act.tsx";
import { CRAFT_PATH } from "./destinations.ts";
import styles from "./first-run.module.css";
import { boxOf, flightStart, flyMark, growFrom, landingBox, onScreen, scrollerOf } from "./flight.ts";
import { disclosureLength, Floor, type FloorCenter, type FloorStage } from "./floor.tsx";
import type { GlobalThing } from "./global-things.ts";
import { Hero } from "./hero.tsx";
import { useCraftWay, useWelcomeParts } from "./home-parts.tsx";
import { messages } from "./messages.ts";
import { ModelsRows } from "./models-act.tsx";
import { EASE_IN_OUT, M, reducedMotion, rise, sink } from "./motion.ts";
import { ProviderChoice, type SignedIn } from "./provider-choice.tsx";
import { RadiusRows } from "./radius-rows.tsx";
import { type Steps, useScript } from "./script.ts";
import { type Link, LinkWire, MapWires } from "./wires.tsx";

/**
 * Whether the parts come in one after another: `deciding` while it is not known whether the intro plays, `playing`
 * while it plays over the first run, `now` once it handed over, `none` when it doesn't play.
 */
export type Entrance = "deciding" | "playing" | "now" | "none";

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
	 * once: the hero's room with the welcome in it, the two tiles lit, the act Models; no floor, caption, lines or
	 * restore offer.
	 */
	readonly mode?: "first" | "returning";
};

/** Where the first run is (`returning`: the returning Home's). */
type Phase = "choose" | "landing" | "connected" | "restore" | "returning";

/** The act beside the map (`models` and its Session defaults' rows: the returning Home's). */
type ActKind = "choose" | "defaults" | "restore" | "models" | "modelsDefaults";

/** The provider that landed in the slot, and how it came (flown in from its card, or appearing in place). */
type Landed = { readonly thing: GlobalThing; readonly arrival: "flight" | "appear" };

/** Everything the first run draws (each script step patches it). */
type View = {
	readonly phase: Phase;
	readonly origin: FirstApp;
	readonly ask: FirstApp | undefined;
	readonly live: readonly FirstApp[];
	readonly lit: readonly FirstApp[];
	readonly floor: FloorStage;
	readonly others: boolean;
	readonly caption: "adding" | "added";
	readonly receiving: boolean;
	readonly landed: Landed | undefined;
	readonly act: ActKind | undefined;
	/** The act the restore replaced, which its Back returns to. */
	readonly back: ActKind | undefined;
	readonly link: Link | undefined;
};

/**
 * The first view, before the entrance: the floor and the first line of its caption, Coding the app that will ask; the
 * act on a desktop (the map's place beside it is where the intro lands the hero), none yet on a phone.
 */
function start(narrow: boolean): View {
	return {
		phase: "choose",
		origin: "coding",
		ask: undefined,
		live: [],
		lit: [],
		floor: "asking",
		others: false,
		caption: "adding",
		receiving: false,
		landed: undefined,
		act: narrow ? undefined : "choose",
		back: undefined,
		link: undefined,
	};
}

/** The returning Home's view: nothing asked, both apps lit, Models as the act. */
function returningView(narrow: boolean): View {
	return { ...start(narrow), phase: "returning", live: APPS, lit: APPS, act: "models" };
}

const APPS: readonly FirstApp[] = ["coding", "craft"];

const SLOT_LINK: Link = { kind: "slot" };

/** The things the caption names, by kind, in its order. */
const NAMED_KINDS: readonly string[] = [CodingToolsKind.name, "pi.sessions.defaults", ThisDevice.name];

/**
 * The entrance's beats after the intro handed over, in ms (`useEntrance`, `moments.enter`): the tagline's phrases rise
 * `M.phraseGap` apart under the centred lockup; a beat on the lockup whole; it moves up into its place
 * (`M.lockupMove`); then the apps one after another, the floor, the caption, the ask's line, the act and the restore
 * offer (on a phone, the floor's named things and a moment later the sheet). One thing starts moving at a time.
 */
const MOVE_AT = 2 * M.phraseGap + M.rise + M.lockupHold;
const TILES_AT = MOVE_AT + M.lockupMove - 150;
const FLOOR_AT = TILES_AT + 300;
const CAPTION_AT = FLOOR_AT + 150;
const ASK_AT = CAPTION_AT + 150;
const ACT_AT = ASK_AT + 400;
const OFFER_AT = ACT_AT + 500;

/** The first run (see the file's head). */
export function FirstRun({ pi, things, providers, radius, entrance, mode = "first" }: FirstRunProps) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const returning = mode === "returning";
	const [view, setView] = useState(() => (returning ? returningView(narrow) : start(narrow)));
	const [hot, setHot] = useState<ThingId>();
	const script = useScript(setView);
	const parts = useParts();
	const live = useLive({ narrow, providers, origin: view.origin });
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
	useCentredHero(entrance, parts);
	useEntrance(entrance, parts);
	useSettledStart(returning, narrow, parts);

	const moments = {
		/** The choice comes into its whole: right after the intro beat by beat, else at once. */
		enter: (how: "now" | "none") =>
			script.run(async (step) => {
				// Only the first run's choice comes in; the returning Home is there at once.
				if (view.phase !== "choose") return;
				const beats = how === "now";
				if (beats) await step.wait(ASK_AT, "motion");
				await step.commit({ ask: live.origin.current });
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
				await step.commit({ act: "choose" });
				makeRoom(parts, "choose");
			}),
		/** `app` asks instead; on a phone with the sheet down, the sheet rises with the choice whole. */
		ask: (app: FirstApp) => {
			if (!live.narrow.current || view.act !== undefined) {
				setView((was) => ({ ...was, origin: app, ask: app }));
				return;
			}
			script.run(async (step) => {
				await step.commit({ origin: app, ask: app, floor: "named", others: true, act: "choose" });
				makeRoom(parts, "choose");
			});
		},
		/** The phone's choice sheet lowered (its ×, Escape): the map stays as it is. */
		lower: () =>
			script.run(async (step) => {
				await slideDown(parts.sheet());
				clearRoom(parts);
				await step.commit({ act: undefined });
			}),
		restore: () =>
			script.run(async (step) => {
				const back = view.act;
				await leaveAct();
				await step.relayout({ phase: "restore", act: "restore", back, link: undefined }, parts.moving, M.relayout);
			}),
		/** Back from the restore to the act it replaced (the choice whole, should the entrance not have finished). */
		close: () =>
			script.run(async (step) => {
				const back = view.back;
				await leaveAct();
				setHot(undefined);
				const desktop = !live.narrow.current;
				await step.relayout(
					back === "defaults"
						? { phase: "connected", act: back, back: undefined, link: desktop ? linkTo(defaults) : undefined }
						: {
								phase: "choose",
								ask: view.origin,
								floor: "named",
								others: true,
								act: back,
								back: undefined,
								link: desktop ? SLOT_LINK : undefined,
							},
					parts.moving,
					M.relayout,
				);
				if (!desktop && (back === "choose" || back === "defaults")) makeRoom(parts, back);
			}),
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
						// From the provider's mark on its card as it is now (the card may have been drawn anew since its sign-in
						// began), else the mark the sign-in handed, else from the middle of the choice.
						const to = landingBox(slot, provider.kind);
						const marks = [parts.mark(provider.kind), signedIn.source];
						const source = marks.find(onScreen) ?? signedIn.source;
						ghost = await flyMark(source, to, flightStart(marks, parts.act() ?? parts.sheet(), to));
					} finally {
						clearTimeout(receiving);
					}
				}
				// The lock: the provider in the slot flashes once (on a phone after it appeared); the caption says what was
				// added; on a desktop Session defaults comes in as the mark lands (not earlier: its entrance moves the page
				// under a mark in flight).
				void swapCaption(step, { caption: "added" });
				const lock: Partial<View> = {
					landed: { thing: provider, arrival: flies ? "flight" : "appear" },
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
				await step.wait(disclosureLength(things), "motion");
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

	/** The act leaves before another takes its place: the phone's sheet goes down, the desktop's panel sinks. */
	async function leaveAct(): Promise<void> {
		if (live.narrow.current) await slideDown(parts.sheet());
		else await sink(parts.act(), 200);
	}

	useLandOnProvider(view.phase, providers, moments.land);
	useOnEntrance(entrance, moments.enter);

	const press = (app: FirstApp) => {
		if (view.phase === "choose") {
			// A Craft an app tap another plugin's way sends elsewhere goes there (that way brings its own provider step).
			if (app === "craft" && craftPath !== CRAFT_PATH) moments.craftWay();
			else moments.ask(app);
		} else if (view.phase === "restore") moments.close();
		else if (view.phase === "connected" || view.phase === "returning") moments.open(app);
	};
	const pressRestore = () => {
		if (view.phase === "choose" || view.phase === "connected") moments.restore();
	};
	// Only while a restore can replace the Pi: its owner's, before any session (the backup plugin decides).
	const offer =
		Restore === undefined ? null : (
			<Restore
				entry={
					<p className={styles.offer} data-restore-offer="">
						{t("restoreAsk")}{" "}
						<Button className={styles.inline} hierarchy="tertiary" onClick={pressRestore}>
							{t("restoreLink")}
						</Button>
					</p>
				}
			/>
		);
	// On a phone the choice's sheet covers the page's foot: the offer ends the sheet while it is up.
	const offerInSheet = narrow && view.act === "choose";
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
			: { kind: "provider", thing: view.landed.thing, arrival: view.landed.arrival };
	const active = new Set<ThingId>();
	if (view.act === "defaults" && view.landed !== undefined) {
		active.add(view.landed.thing.thing);
		if (defaults !== undefined) active.add(defaults.thing);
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
			{craft.way}
			<div className={styles.heroArea}>
				<div className={returning ? styles.room : undefined} inert={returning}>
					<Hero heroRef={parts.hero} />
				</div>
				{returning ? <Welcome /> : null}
			</div>
			<div className={styles.stage} data-stage="" ref={parts.stage}>
				<figure aria-label={t("mapLabel")} className={styles.map} data-map="" ref={parts.map}>
					{returning ? null : <MapWires ask={view.ask} live={view.live} mapRef={parts.map} />}
					<div className={styles.tiles}>
						{(["coding", "craft"] as const).map((app) => (
							<AppTile
								data={tileData(app, craftPath !== CRAFT_PATH)}
								glyph={PIXEL_GLYPHS[app]}
								key={app}
								onPress={() => press(app)}
								readyNote={t("ready")}
								state={tileState(app)}
								title={app === "coding" ? t("coding") : t("craftApp")}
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
				{view.act === undefined ? null : (
					<FirstAct
						kind={view.act}
						models={models}
						offer={offerInSheet ? offer : null}
						onClose={moments.close}
						onLower={narrow ? moments.lower : undefined}
						onOpen={moments.open}
						onSignedIn={moments.land}
						origin={view.origin}
						pi={pi}
						radius={radius}
						defaults={defaults}
						onShow={(act) => setView((was) => ({ ...was, act }))}
						providers={providers}
						signedInRadius={view.landed?.thing.kind === RadiusModels.name}
					/>
				)}
				{narrow || returning ? null : <LinkWire act={view.act} link={view.link} stageRef={parts.stage} />}
			</div>
			{offerInSheet || returning ? null : offer}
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
	/** The restore's Back. */
	readonly onClose: () => void;
	/** The phone's choice sheet lowered (none on a desktop: the choice stays). */
	readonly onLower: (() => void) | undefined;
	readonly onOpen: (app: FirstApp) => void;
	/** The restore offer, at the choice's foot (a phone's: the sheet covers the page's). */
	readonly offer: ReactNode;
	/** Global's model providers (Models lists them). */
	readonly providers: readonly GlobalThing[];
	/** Shows another of the returning Home's acts (Models, its Session defaults' rows). */
	readonly onShow: (act: "models" | "modelsDefaults") => void;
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
					onClose={props.onLower}
					sheet="sizes"
				>
					<ProviderChoice
						models={props.models}
						onSignedIn={props.onSignedIn}
						pi={props.pi}
						radius={props.radius}
					/>
					{props.offer}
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
		case "models":
			return (
				<Act head={head(<KeyIcon />, "info", t("models"), t("global"))} name="models" sheet="fit">
					<ModelsRows
						defaults={props.defaults}
						onDefaults={() => props.onShow("modelsDefaults")}
						pi={props.pi}
						providers={props.providers}
					/>
					<RadiusRows pi={props.pi} place="back" />
				</Act>
			);
		case "modelsDefaults":
			return (
				<Act head={head(<SettingsIcon />, "info", t("sessionDefaults"), t("global"))} name="defaults" sheet="fit">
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
 * The returning Home's welcome in the hero's room (the hero itself unseen, keeping the room's size; the welcome takes
 * none): the person's initial and greeting, other plugins' parts under them (the onboarding's Show me around).
 */
function Welcome() {
	const { t } = useMessages(messages);
	const me = useMe();
	const Initial = useComponent(PersonInitial);
	const parts = useWelcomeParts();
	return (
		<div className={styles.welcome} data-home-welcome="">
			{me?.kind === "person" ? (
				<div className={styles.greeting}>
					{Initial === undefined ? null : <Initial name={me.name} size="large" />}
					<Heading level={1} size={3}>
						{t("welcome", me.name)}
					</Heading>
				</div>
			) : null}
			{parts.map(({ part, component: Part }) => (
				<Part key={part} />
			))}
		</div>
	);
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
	return useMemo(() => {
		const find = <E extends Element>(selector: string) => stage.current?.querySelector<E>(selector) ?? null;
		// The offer is the page's or, on a phone while the choice's sheet is up, the sheet's.
		const offer = () => document.querySelector<HTMLElement>("[data-restore-offer]");
		return {
			home,
			hero,
			stage,
			map,
			act: () => find<HTMLElement>("[data-act-panel]"),
			sheet: () => document.querySelector<HTMLElement>("[data-act-sheet]"),
			/** A provider kind's mark on its card in the choice, as drawn now. */
			mark: (kind: KindName) =>
				document.querySelector<HTMLElement>(`[data-home-providers] [data-mark-of="${CSS.escape(kind)}"]`),
			caption: () => find<HTMLElement>("[data-caption]"),
			others: () => find<HTMLElement>("[data-others]"),
			floor: () => find<HTMLElement>("[data-floor]"),
			slot: () => find<HTMLElement>("[data-slot]"),
			tile: (app: FirstApp) => find<HTMLElement>(`[data-app-tile="${app}"]`),
			offer,
			/** What a relayout moves: the hero, the map, the act and the restore offer. */
			moving: () => [hero.current, map.current, find("[data-act-panel]"), offer()],
		};
	}, []);
}

/** What `useLive` reads. */
type LiveProps = {
	readonly narrow: boolean;
	readonly providers: readonly GlobalThing[];
	readonly origin: FirstApp;
};

/**
 * What the scripts read live (a script outlives the render it started in): whether the page is narrow, the app the
 * person last pressed (`origin`: the entrance asks for it, also when pressed meanwhile), and the provider that landed
 * once one is listed (Radius makes its models provider a moment after its sign-in).
 */
function useLive({ narrow, providers, origin }: LiveProps) {
	const narrowRef = useRef(narrow);
	narrowRef.current = narrow;
	const originRef = useRef(origin);
	originRef.current = origin;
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
		origin: originRef,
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
	}, [entrance]);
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

/**
 * The returning Home is drawn as it stands, nothing replayed: the arrivals its parts start as they mount (the act's from
 * the side, a phone's sheet sliding up) are finished at once, before the first paint, and a phone's sheet gets its room.
 */
function useSettledStart(returning: boolean, narrow: boolean, parts: Parts): void {
	const [settled] = useState(returning);
	const sheet = useRef(narrow);
	useLayoutEffect(() => {
		const home = parts.home.current;
		if (!settled || home === null) return;
		// A looping one (a spinner) is no arrival: it has no end to finish at.
		for (const animation of home.getAnimations({ subtree: true }))
			if (Number.isFinite(Number(animation.effect?.getComputedTiming().endTime))) animation.finish();
		if (sheet.current) makeRoom(parts, "defaults", "instant");
	}, [settled, parts]);
}

/**
 * Right after the intro, what was waiting hidden under it (`home.module.css`) comes in at its beat: the tagline's
 * phrases in reading order under the centred lockup, the lockup up into its place, then the apps one after another,
 * the floor, the caption's first line, the restore offer and (a desktop's) the act from the side; `moments.enter`
 * draws the ask's line and names the floor's things at theirs. With reduced motion all of it fades in at once where it
 * lives. Without the intro, the hero is where it lives at once.
 */
function useEntrance(entrance: Entrance, parts: Parts): void {
	useLayoutEffect(() => {
		const hero = parts.hero.current;
		if (hero === null || (entrance !== "now" && entrance !== "none")) return;
		const centred = hero.style.transform;
		hero.style.transform = "";
		if (entrance === "none") return;
		const phrases = hero.querySelectorAll("[data-phrase]");
		phrases.forEach((phrase, index) => void rise(phrase, { delay: index * M.phraseGap, y: 6 }));
		// The lockup holds where the intro built it until its beat (filling backwards), then moves up into its place.
		if (centred !== "" && !reducedMotion())
			hero.animate([{ transform: centred }, { transform: "none" }], {
				duration: M.lockupMove,
				delay: MOVE_AT,
				easing: EASE_IN_OUT,
				fill: "backwards",
			});
		for (const [index, app] of (["coding", "craft"] as const).entries())
			void rise(parts.tile(app), { delay: TILES_AT + index * M.riseStagger });
		void rise(parts.floor(), { delay: FLOOR_AT, y: 8 });
		void rise(parts.caption(), { delay: CAPTION_AT, y: 6 });
		void rise(parts.offer(), { delay: OFFER_AT, y: 4 });
		const act = parts.act();
		if (act === null) return;
		// It came in from the side as it mounted, unseen under the intro: again, at its beat.
		for (const animation of act.getAnimations()) animation.cancel();
		enterFromSide(act, ACT_AT);
	}, [entrance, parts]);
}

/**
 * On a phone the act's sheet covers the bottom of the page: room under the page, then the map scrolled so the floor
 * and its caption sit right above the sheet (the floor alone where both don't fit).
 */
function makeRoom(parts: Parts, kind: "choose" | "defaults", scroll: "smooth" | "instant" = "smooth"): void {
	const home = parts.home.current;
	const sheet = parts.sheet();
	if (home === null || sheet === null) return;
	const height = sheet.offsetHeight;
	home.style.paddingBlockEnd = kind === "choose" ? `${Math.round(innerHeight * 0.92) + 24}px` : `${height + 24}px`;
	const floor = parts.floor()?.getBoundingClientRect();
	const caption = parts.caption()?.getBoundingClientRect();
	if (floor === undefined || caption === undefined) return;
	const scroller = scrollerOf(home);
	const end = innerHeight - height - 12;
	// Measured from the scroller's top, not the page's: the page may be scrolled already (back from the restore).
	const room = end - scroller.getBoundingClientRect().top;
	const target = caption.bottom - floor.top <= room ? caption.bottom : floor.bottom;
	scroller.scrollBy({ top: target - end, behavior: reducedMotion() ? "instant" : scroll });
}

/** The sheet gone: the page's room under it goes too. */
function clearRoom(parts: Parts): void {
	if (parts.home.current !== null) parts.home.current.style.paddingBlockEnd = "";
}
