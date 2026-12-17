// Home coming back (`ReturningHome`), once a model provider reaches new sessions: the first run's screen as its
// connected state leaves it, so nothing the two share moves or resizes on the way from one to the other: the hero's
// room (the welcome in it: the person's initial and name, Show me around), the same two app tiles at the same place
// (lit; a press opens the app, growing out of its tile), and beside them, as wide and placed as the first run's act,
// the act: Models (each provider with its models' count and Disconnect, Session defaults' model, Sign in) with
// Radius's rows under it while the Pi is signed in to Radius; Session defaults' rows lead back to Models. No floor of
// Global's things, nothing asked. On a phone the act follows the tiles in the column. The welcome's chips are other
// plugins' (`HomeParts`' `welcome` parts: the onboarding's Show me around); Craft an app goes where `useCraftWay` says.

import { Button, Heading } from "@earendil-works/elanor-react";
import { type IdOf, type ThingId, ThingKindsView, type WorkspaceId } from "@earendil-works/p4/v1";
import { CodingApp } from "@earendil-works/p4/v1/coding";
import { ModelProviderV5, type ProviderRows } from "@earendil-works/p4/v1/providers";
import type { RadiusAccount } from "@earendil-works/p4/v1/radius";
import {
	AddThing,
	ChevronRightIcon,
	ConfirmSheet,
	homePath,
	KeyIcon,
	navigate,
	SettingsIcon,
	useComponent,
	useHeld,
	useMe,
	useMessages,
	useWatch,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { PersonInitial } from "@earendil-works/p4/v1/web/chrome";
import { firstOffered, useSessionModels } from "@earendil-works/p4/v1/web/providers";
import { type ReactNode, useRef, useState } from "react";
import { Act } from "./act.tsx";
import { Mini } from "./act-mini.tsx";
import { AppTile, PIXEL_GLYPHS } from "./app-tile.tsx";
import { DefaultsRows, type FirstApp, useChosenModel } from "./defaults-act.tsx";
import layout from "./first-run.module.css";
import { boxOf, growFrom, scrollerOf } from "./flight.ts";
import type { GlobalThing } from "./global-things.ts";
import { Hero } from "./hero.tsx";
import { useCraftWay, useWelcomeParts } from "./home-parts.tsx";
import { messages } from "./messages.ts";
import { Mark } from "./provider-mark.tsx";
import { RadiusRows } from "./radius-rows.tsx";
import styles from "./returning-home.module.css";
import rows from "./value-rows.module.css";

/** What the returning Home takes (see `ReturningHome`). */
export type ReturningHomeProps = {
	readonly pi: WorkspaceId;
	readonly things: readonly GlobalThing[];
	readonly providers: readonly GlobalThing[];
	readonly radius: IdOf<typeof RadiusAccount> | undefined;
};

/** The act on the right: Models, or Session defaults' rows. */
type ActShown = "models" | "defaults";

const APPS: readonly FirstApp[] = ["coding", "craft"];

/** The returning Home (see the file's head). */
export function ReturningHome({ pi, things, providers, radius }: ReturningHomeProps) {
	const { t } = useMessages(messages);
	const me = useMe();
	const Initial = useComponent(PersonInitial);
	const home = useRef<HTMLDivElement>(null);
	const [act, setAct] = useState<ActShown>("models");
	const craft = useCraftWay();
	const welcome = useWelcomeParts();
	const open = (app: FirstApp, tile: Element) => {
		const path = app === "craft" ? craft.path : homePath([], CodingApp);
		void growFrom(tile, boxOf(scrollerOf(tile)), home.current ?? tile).then((grown) => {
			navigate(path);
			requestAnimationFrame(() => requestAnimationFrame(grown.fade));
		});
	};
	return (
		<div className={`${layout.home} ${styles.back}`} data-home-app="" data-home-back="" ref={home}>
			{craft.way}
			<div className={styles.top}>
				{/* The hero's room, unseen: the welcome takes its place at its size, so what follows sits where it did. */}
				<div aria-hidden="true" className={styles.room} inert>
					<Hero />
				</div>
				{me?.kind === "person" ? (
					<div className={styles.welcome} data-home-welcome="">
						<div className={styles.greeting}>
							{Initial === undefined ? null : <Initial name={me.name} size="large" />}
							<Heading level={1} size={3}>
								{t("welcome", me.name)}
							</Heading>
						</div>
						{welcome.map(({ part, component: Part }) => (
							<Part key={part} />
						))}
					</div>
				) : null}
			</div>
			<div className={layout.stage} data-stage="">
				<div className={layout.map}>
					<div className={layout.tiles}>
						{APPS.map((app) => (
							<AppTile
								data={{ "data-app-tile": app }}
								glyph={PIXEL_GLYPHS[app]}
								key={app}
								onPress={(tile) => open(app, tile)}
								readyNote={t("ready")}
								state="lit"
								title={app === "coding" ? t("coding") : t("craftApp")}
							/>
						))}
					</div>
				</div>
				<ReturningAct
					act={act}
					defaults={things.find((thing) => thing.defaults)}
					onShow={setAct}
					pi={pi}
					providers={providers}
					radius={radius}
				/>
			</div>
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
	switch (act) {
		case "models":
			return (
				<Act head={head(<KeyIcon />, t("models"), t("global"))} name="models" sheet="inline">
					<ModelsRows defaults={defaults} onDefaults={() => onShow("defaults")} pi={pi} providers={providers} />
					<RadiusRows pi={pi} place="back" />
				</Act>
			);
		case "defaults":
			return (
				<Act head={head(<SettingsIcon />, t("sessionDefaults"), t("global"))} name="defaults" sheet="inline">
					<DefaultsRows defaults={defaults} onSaved={() => undefined} pi={pi} />
					<Button className={styles.quiet} hierarchy="tertiary" onClick={() => onShow("models")}>
						{t("backToModels")}
					</Button>
				</Act>
			);
	}
}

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
							<Mark kind={provider.kind} name={provider.name} />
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
