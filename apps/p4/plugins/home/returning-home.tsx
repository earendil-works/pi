// Home coming back (`ReturningHome`), once a model provider reaches new sessions: the welcome (the person's initial and
// name, Show me around), then two columns. On the left the apps as a grid of tiles (Coding on the brand's pixel grid,
// every other listed app with its own icon, Craft an app last as a dashed tile; past five, Show all), and Global's
// things as a strip of squares (the model providers among them with their marks, a thing not in effect muted), each
// opening its act. On the right the act: Models by default (each provider with its models' count and Disconnect,
// Session defaults' model, Sign in), Radius's rows under it while the Pi is signed in to Radius; a thing's act (its
// settings, or the way to set it up) and Session defaults' rows each lead back to Models. One column on a phone. Show
// me around is the onboarding plugin's chip (`ShowAround`; nothing without the plugin, nothing but for Pi's owner);
// Craft an app goes where `onboarding-ways.ts` says.

import { Button, Heading } from "@earendil-works/elanor-react";
import { type IdOf, type ThingId, ThingKindsView, type WorkspaceId } from "@earendil-works/p4/v1";
import { CodingApp } from "@earendil-works/p4/v1/coding";
import { HomeApp } from "@earendil-works/p4/v1/home";
import { ModelProviderV5, type ProviderRows } from "@earendil-works/p4/v1/providers";
import type { RadiusAccount } from "@earendil-works/p4/v1/radius";
import {
	AddIcon,
	AddThing,
	Apps,
	ChevronRightIcon,
	ConfirmSheet,
	ExpandMoreIcon,
	homePath,
	KeyIcon,
	navigate,
	type RegisteredApp,
	SettingsIcon,
	useComponent,
	useHeld,
	useLinks,
	useMe,
	useMessages,
	useMessageText,
	useRegistry,
	useWatch,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { PersonInitial } from "@earendil-works/p4/v1/web/chrome";
import { ShowAround } from "@earendil-works/p4/v1/web/onboarding";
import { useSessionModels } from "@earendil-works/p4/v1/web/providers";
import { type ReactNode, useRef, useState } from "react";
import { Act } from "./act.tsx";
import { Mini } from "./act-mini.tsx";
import { AppTile, PIXEL_GLYPHS } from "./app-tile.tsx";
import { DefaultsRows, useChosenModel } from "./defaults-act.tsx";
import { firstOffered } from "./first-offered.ts";
import { boxOf, growFrom, scrollerOf } from "./flight.ts";
import type { GlobalThing } from "./global-things.ts";
import { messages } from "./messages.ts";
import { M, reducedMotion, rise, sink } from "./motion.ts";
import { useCraftPath } from "./onboarding-ways.ts";
import { Mark, markTypeOf } from "./provider-mark.tsx";
import { RadiusRows } from "./radius-rows.tsx";
import styles from "./returning-home.module.css";
import { SquareGroup } from "./square-group.tsx";
import { ProviderSquare, ThingSquare } from "./thing-square.tsx";
import rows from "./value-rows.module.css";

/** What the returning Home takes (see `ReturningHome`). */
export type ReturningHomeProps = {
	readonly pi: WorkspaceId;
	readonly things: readonly GlobalThing[];
	readonly providers: readonly GlobalThing[];
	readonly radius: IdOf<typeof RadiusAccount> | undefined;
};

/** The act on the right: Models, Session defaults' rows, or a thing's. */
type ActShown =
	| { readonly kind: "models" }
	| { readonly kind: "defaults" }
	| { readonly kind: "thing"; readonly thing: GlobalThing };

const MODELS_ACT: ActShown = { kind: "models" };

/** Where the providers sit among the strip's squares: where the first run's slot was. */
const PROVIDERS_AT = 5;

/** The returning Home (see the file's head). */
export function ReturningHome({ pi, things, providers, radius }: ReturningHomeProps) {
	const { t } = useMessages(messages);
	const me = useMe();
	const Initial = useComponent(PersonInitial);
	const home = useRef<HTMLDivElement>(null);
	const [act, setAct] = useState<ActShown>(MODELS_ACT);
	const craftPath = useCraftPath();
	const Tour = useComponent(ShowAround);
	const open = (tile: Element, path: string) => {
		const view = scrollerOf(tile);
		void growFrom(tile, boxOf(view), home.current ?? tile).then((grown) => {
			navigate(path);
			requestAnimationFrame(() => requestAnimationFrame(grown.fade));
		});
	};
	const defaults = things.find((thing) => thing.defaults);
	const strip = [...things.slice(0, PROVIDERS_AT), ...providers, ...things.slice(PROVIDERS_AT)];
	// The square of the thing the act is about wears the ring; Models is about every provider, so none does.
	const activeId = act.kind === "thing" ? act.thing.thing : act.kind === "defaults" ? defaults?.thing : undefined;
	return (
		<div className={styles.home} data-home-app="" data-home-back="" ref={home}>
			{me?.kind === "person" ? (
				<div className={styles.welcome} data-home-welcome="">
					{Initial === undefined ? null : <Initial name={me.name} size="large" />}
					<Heading level={1} size={3}>
						{t("welcome", me.name)}
					</Heading>
					{Tour === undefined ? null : <Tour track={null} />}
				</div>
			) : null}
			<div className={styles.grown}>
				<div className={styles.left}>
					<AppGrid craftPath={craftPath} onOpen={open} />
					<SquareGroup count={t("thingsCount", strip.length)} label={t("thingsInGlobal")}>
						{strip.map((thing) =>
							providers.includes(thing) ? (
								<ProviderSquare
									active={activeId === thing.thing}
									arrival="none"
									key={thing.thing}
									mark={markTypeOf(thing.kind)}
									onOpen={() => setAct(MODELS_ACT)}
									thing={thing}
								/>
							) : (
								<ThingSquare
									active={activeId === thing.thing}
									hot={false}
									key={thing.thing}
									light={LIT}
									onOpen={() => setAct(thing.defaults ? { kind: "defaults" } : { kind: "thing", thing })}
									thing={thing}
								/>
							),
						)}
					</SquareGroup>
				</div>
				<ReturningAct act={act} defaults={defaults} onShow={setAct} pi={pi} providers={providers} radius={radius} />
			</div>
		</div>
	);
}

const LIT = { kind: "lit" } as const;

/** How many apps show before Show all (with Craft an app, two rows of three on a desktop, three of two on a phone). */
const APPS_SHOWN = 5;

/** The apps a person goes to from Home: every listed app but Home itself. */
function useHomeApps(): readonly RegisteredApp[] {
	const apps = useRegistry(Apps);
	if (apps === undefined) return NO_APPS;
	const listed: RegisteredApp[] = [];
	for (const { value: app } of apps.byId.values()) if (app.listed && app.id !== HomeApp) listed.push(app);
	return listed;
}

const NO_APPS: readonly RegisteredApp[] = [];

/**
 * The apps' grid: each app's tile, Craft an app last; past `APPS_SHOWN` the rest wait for Show all, which brings them
 * in quickly (they rise into the grid, what sits below moves to its new place; Show fewer fades them out first).
 */
function AppGrid({
	craftPath,
	onOpen,
}: {
	readonly craftPath: string;
	readonly onOpen: (tile: Element, path: string) => void;
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const apps = useHomeApps();
	const [all, setAll] = useState(false);
	const grid = useRef<HTMLUListElement>(null);
	const more = apps.length > APPS_SHOWN;
	const toggle = async (button: HTMLElement) => {
		const box = grid.current;
		if (box === null) return;
		const extras = [...box.querySelectorAll("[data-extra]")];
		const moving = [
			box.querySelector("[data-craft]"),
			button,
			box.closest("[data-home-back]")?.querySelector("[data-square-group]") ?? null,
		];
		if (all && !reducedMotion()) await Promise.all(extras.map((tile) => sink(tile, M.showAllOut)));
		const before = moving.map((element) => element?.getBoundingClientRect());
		setAll(!all);
		requestAnimationFrame(() => {
			for (const tile of extras) for (const animation of tile.getAnimations()) animation.cancel();
			if (reducedMotion()) return;
			moving.forEach((element, index) => {
				const was = before[index];
				if (element === null || was === undefined) return;
				const now = element.getBoundingClientRect();
				const dx = was.left - now.left;
				const dy = was.top - now.top;
				if (Math.abs(dx) >= 1 || Math.abs(dy) >= 1)
					element.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], {
						duration: M.showAll,
						easing: "cubic-bezier(0.22, 1, 0.36, 1)",
					});
			});
			if (!all)
				for (const [index, tile] of extras.entries())
					void rise(tile, { delay: 60 + index * M.showAllStagger, y: 6, duration: M.showAll, blur: 2 });
		});
	};
	return (
		<div className={styles.apps}>
			<ul aria-label={t("apps")} className={styles.grid} data-all={all ? "" : undefined} id="home-apps" ref={grid}>
				{apps.map((app, index) => (
					<li className={styles.cell} data-extra={index >= APPS_SHOWN ? "" : undefined} key={app.id}>
						<AppTile
							data={{ "data-app-tile": app.id }}
							face={
								app.id === CodingApp
									? { kind: "pixels", glyph: PIXEL_GLYPHS.coding }
									: { kind: "icon", Icon: app.icon }
							}
							onPress={(tile) => onOpen(tile, homePath([], app.id))}
							place="grid"
							state="lit"
							title={text(app.title)}
						/>
					</li>
				))}
				<li className={styles.cell} data-craft="">
					<button
						className={styles.craft}
						data-app-tile="craft"
						onClick={(event) => onOpen(event.currentTarget, craftPath)}
						type="button"
					>
						<span aria-hidden="true" className={styles.plus}>
							<AddIcon />
						</span>
						<span className={styles.craftTitle}>{t("craftApp")}</span>
					</button>
				</li>
			</ul>
			{more ? (
				<Button
					aria-controls="home-apps"
					aria-expanded={all}
					className={styles.showAll}
					hierarchy="tertiary"
					iconStart={<ExpandMoreIcon />}
					onClick={(event) => void toggle(event.currentTarget)}
				>
					{all ? t("showFewerApps") : t("showAllApps", apps.length)}
				</Button>
			) : null}
		</div>
	);
}

/** What the returning act takes. */
type ReturningActProps = {
	readonly pi: WorkspaceId;
	readonly act: ActShown;
	readonly providers: readonly GlobalThing[];
	readonly defaults: GlobalThing | undefined;
	readonly radius: IdOf<typeof RadiusAccount> | undefined;
	readonly onShow: (act: ActShown) => void;
};

/** The act on the right (see the file's head). */
function ReturningAct({ pi, act, providers, defaults, onShow }: ReturningActProps) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const back = (
		<Button className={styles.quiet} hierarchy="tertiary" onClick={() => onShow(MODELS_ACT)}>
			{t("backToModels")}
		</Button>
	);
	switch (act.kind) {
		case "models":
			return (
				<Act head={head(<KeyIcon />, t("models"), t("global"))} name="models" sheet="inline">
					<ModelsRows
						defaults={defaults}
						onDefaults={() => onShow({ kind: "defaults" })}
						pi={pi}
						providers={providers}
					/>
					<RadiusRows pi={pi} place="back" />
				</Act>
			);
		case "defaults":
			return (
				<Act head={head(<SettingsIcon />, t("sessionDefaults"), t("global"))} name="defaults" sheet="inline">
					<DefaultsRows defaults={defaults} onSaved={() => undefined} pi={pi} />
					{back}
				</Act>
			);
		case "thing": {
			const { thing } = act;
			const on = thing.effect.kind === "on";
			return (
				<Act
					head={head(<thing.Icon />, thing.name, on ? t("global") : `${t("global")} · ${thing.effect.why}`)}
					name={`thing:${thing.thing}`}
					sheet="inline"
				>
					<div className={rows.rows}>
						<a
							className={rows.row}
							href={links.href({ kind: "thing", workspace: pi, thing: thing.thing }, SETTINGS)}
						>
							<span className={rows.key}>{on ? t("openSettings") : t("setItUp")}</span>
							<ChevronRightIcon />
						</a>
					</div>
					{back}
				</Act>
			);
		}
	}
}

const SETTINGS = { kind: "settings" } as const;

/** An act's head with the information blue's mini square. */
function head(icon: ReactNode, title: string, meta: string) {
	return { mini: <Mini kind="info">{icon}</Mini>, title, meta };
}

/** What the workspace hold reads: nothing (its `move` is a call). */
const NO_READ = [] as const;

/** What Models reads of the kinds: which interface each implements. */
const KINDS = ["kinds"] as const;

/**
 * Models' rows: each provider with its mark, its models' count and Disconnect (asked first: sessions using its models
 * stop until another is chosen); Session defaults' model, opening its rows; then Sign in, adding a provider.
 */
function ModelsRows({
	pi,
	providers,
	defaults,
	onDefaults,
}: {
	readonly pi: WorkspaceId;
	readonly providers: readonly GlobalThing[];
	readonly defaults: GlobalThing | undefined;
	readonly onDefaults: () => void;
}) {
	const { t } = useMessages(messages);
	const offered = useSessionModels(pi, "new");
	const models = offered.kind === "ready" ? offered.rows : undefined;
	const held = useWorkspace(pi, NO_READ);
	const move = held.kind === "ready" ? held.held.can.move : undefined;
	// Who may make a model provider in Pi (Present's makes, watched as the sessions' first-login ask does).
	const makes = useWatch(held.kind === "ready" ? held.held.can.present?.makes : undefined);
	const view = useHeld(ThingKindsView, {}, KINDS);
	const kinds = view.kind === "ready" ? view.held.data.kinds : undefined;
	const maker = makes?.some((kind) => kinds?.[kind]?.implements === ModelProviderV5.name) === true;
	const [leaving, setLeaving] = useState<GlobalThing>();
	const [adding, setAdding] = useState(false);
	return (
		<>
			<div className={rows.rows}>
				{providers.map((provider) => (
					<div className={rows.row} data-home-provider={provider.thing} key={provider.thing}>
						<span aria-hidden="true" className={rows.mark} data-brand="">
							<Mark name={provider.name} providerType={markTypeOf(provider.kind)} />
						</span>
						<span className={rows.key}>{provider.name}</span>
						<span className={rows.value}>{t("modelsCount", countOf(models, provider.thing))}</span>
						{move === undefined ? null : (
							<Button density="compact" hierarchy="tertiary" onClick={() => setLeaving(provider)}>
								{t("disconnect")}
							</Button>
						)}
					</div>
				))}
				<button className={rows.row} data-home-defaults-row="" onClick={onDefaults} type="button">
					<span aria-hidden="true" className={rows.mark}>
						<SettingsIcon />
					</span>
					<span className={rows.key}>{t("sessionDefaults")}</span>
					<span className={rows.value}>
						<DefaultsValue defaults={defaults} models={models} pi={pi} />
					</span>
					<ChevronRightIcon />
				</button>
			</div>
			{maker ? (
				<div className={styles.end}>
					<Button data-home-sign-in="" hierarchy="primary" onClick={() => setAdding(true)}>
						{t("signIn")}
					</Button>
				</div>
			) : null}
			{adding ? (
				<AddThing
					kind={ModelProviderV5}
					onAdded={() => setAdding(false)}
					onClose={() => setAdding(false)}
					workspace={pi}
				/>
			) : null}
			{leaving === undefined || move === undefined ? null : (
				<ConfirmSheet
					act={t("disconnect")}
					onClose={() => setLeaving(undefined)}
					onConfirm={(ctx) => move.removeThing({ thing: leaving.thing }, ctx)}
					text={t("disconnectNote")}
					title={t("disconnectTitle", leaving.name)}
				/>
			)}
		</>
	);
}

/** How many models provider `provider` offers new sessions. */
function countOf(models: readonly ProviderRows[] | undefined, provider: ThingId): number {
	return models?.find((row) => row.provider === provider)?.models.length ?? 0;
}

/** Session defaults' model as Models shows it: its name in the text colour, its thinking level after it. */
function DefaultsValue({
	pi,
	defaults,
	models,
}: {
	readonly pi: WorkspaceId;
	readonly defaults: GlobalThing | undefined;
	readonly models: readonly ProviderRows[] | undefined;
}): ReactNode {
	const choice = useDefaultsModel(pi, defaults, models);
	if (choice === undefined) return null;
	return (
		<>
			<b>{choice.name}</b> · {choice.thinking}
		</>
	);
}

/** The model Session defaults give a new session (the first offered while none is chosen), with its name. */
function useDefaultsModel(
	pi: WorkspaceId,
	defaults: GlobalThing | undefined,
	models: readonly ProviderRows[] | undefined,
): { readonly name: string; readonly thinking: string } | undefined {
	const chosen = useChosenModel(pi, defaults);
	const value = chosen === undefined ? undefined : (chosen ?? firstOffered(models));
	if (value === undefined || value === null) return undefined;
	const name = models
		?.find((row) => row.provider === value.provider)
		?.models.find((info) => info.model === value.model)?.name;
	return { name: name ?? value.model, thinking: value.thinking };
}
