// The home app (target §21, "Home"): a global app, the install's default, drawing home as a launcher. First, for the
// owner of a restored Pi whose vault key is missing, the secrets plugin's ask for its recovery key (`RestoreKey`);
// then the Radius plugin's `RadiusSetup` (signing this Pi in to Radius, step by step; without the Radius plugin, the
// static About Radius card under the tiles instead); then, while it applies, the first-login ask at Pi (the sessions
// plugin's `FirstLogin`: "Models", the owner's login import, the login import plugin's `ImportLogins`,
// its second card; a provider such as Radius's models dismisses it) and the owner's restore of
// a new Pi (the backup plugin's `RestoreBackup`), after the owner's Machines card while Pi is new
// (`machines-card.tsx`); then every app the reader can reach as tiles: the chrome's
// `AppTiles`, the app switcher's own entries, so new apps show up by themselves and the set and order are the
// switcher's. Its piece is none (`appView` without `route`); it reads no path or focus: at home both are empty, and
// named on a workspace (`?app=pi.home.app`) it draws the same launcher, its tiles keeping that path. A new Pi's first
// start opens with the Pi Roam intro (`intro.tsx`) before all of this: when home opens for a reader present in Pi while
// no model provider reaches a new session there (the first-use flow will show); the launcher draws once it ends, its
// sections rising in one after another as the intro fades.

import { Container, Heading, Stack } from "@earendil-works/elanor-react";
import { PI_WORKSPACE, type WorkspaceId } from "@earendil-works/p4/v1";
import { SessionModels } from "@earendil-works/p4/v1/providers";
import { type AppProps, useComponent, useHeld, useMessages, useWorkspace } from "@earendil-works/p4/v1/web";
import { RestoreBackup } from "@earendil-works/p4/v1/web/backup";
import { AppTiles } from "@earendil-works/p4/v1/web/chrome";
import { ImportLogins } from "@earendil-works/p4/v1/web/login-import";
import { RadiusSetup } from "@earendil-works/p4/v1/web/radius";
import { RestoreKey } from "@earendil-works/p4/v1/web/secrets";
import { FirstLogin } from "@earendil-works/p4/v1/web/sessions";
import { type ReactNode, useState } from "react";
import { AboutRadius } from "./about-radius.tsx";
import styles from "./home.module.css";
import { RoamIntro } from "./intro.tsx";
import { MachinesCard } from "./machines-card.tsx";
import { messages } from "./messages.ts";

/** Home: the intro on a new Pi's first start, then the setup cards while they apply, then the app tiles. */
export function HomeAppView(_props: AppProps) {
	const intro = useIntro();
	if (intro.kind === "deciding") return null;
	if (intro.kind === "play") return <RoamIntro onDone={intro.done} />;
	return <Launcher entering={intro.kind === "played"} />;
}

/** The setup cards while they apply, then the app tiles; `entering`: right after the intro, its sections rise in. */
function Launcher({ entering }: { readonly entering: boolean }) {
	const { t } = useMessages(messages);
	const Tiles = useComponent(AppTiles);
	const Import = useComponent(ImportLogins);
	const Restore = useComponent(RestoreBackup);
	const Radius = useComponent(RadiusSetup);
	const AskKey = useComponent(RestoreKey);
	return (
		<Container className={styles.home} data-home-app="">
			<Stack align="stretch" className={entering ? styles.entering : undefined} direction="column" gap="large">
				{AskKey === undefined ? null : <AskKey />}
				{Radius === undefined ? null : <Radius />}
				<PiFirstLogin importCard={Import === undefined ? undefined : <Import />} />
				<MachinesCard />
				{Restore === undefined ? null : <Restore />}
				<Stack align="stretch" direction="column" gap="small">
					<Heading level={2} size={4}>
						{t("apps")}
					</Heading>
					{Tiles === undefined ? null : <Tiles />}
				</Stack>
				{Radius === undefined ? <AboutRadius /> : null}
			</Stack>
		</Container>
	);
}

/** What home reads of Pi: whether the reader is present there. */
const INFO = ["info"] as const;

/**
 * The first-login ask at Pi with the login import's card as its second way in, for a reader present there (a guest of
 * a workspace below has none: Pi isn't theirs).
 */
function PiFirstLogin({ importCard }: { readonly importCard: ReactNode }) {
	const held = useWorkspace(PI_WORKSPACE, INFO);
	const info = held.kind === "ready" ? held.held.data.info : undefined;
	return info?.present === true ? <FirstLogin importCard={importCard} workspace={info.workspace} /> : null;
}

/**
 * Whether the intro plays: `deciding` while what decides it loads, `play` with its end, `played` once it ended here,
 * `skip` when it is not to.
 */
type Intro =
	| { readonly kind: "deciding" }
	| { readonly kind: "play"; readonly done: () => void }
	| { readonly kind: "played" }
	| { readonly kind: "skip" };

/**
 * Whether the intro plays here: once per opening of home, for a reader present in Pi while no model provider reaches
 * a new session there (what the first-login ask reads: the first-use flow will show).
 */
function useIntro(): Intro {
	const [played, setPlayed] = useState(false);
	const held = useWorkspace(PI_WORKSPACE, INFO);
	const info = held.kind === "ready" ? held.held.data.info : undefined;
	const pending = useFirstUse(played || info?.present !== true ? undefined : info.workspace);
	if (played) return { kind: "played" };
	if (held.kind === "ready" && info !== undefined && !info.present) return { kind: "skip" };
	if (pending === undefined) return { kind: "deciding" };
	if (!pending) return { kind: "skip" };
	return { kind: "play", done: () => setPlayed(true) };
}

/** Whether no model provider reaches a new session at `workspace` (`undefined`: none given, or not known yet). */
function useFirstUse(workspace: WorkspaceId | undefined): boolean | undefined {
	const list = useHeld(SessionModels, workspace === undefined ? undefined : { workspace, agents: "new" }, MODELS);
	const models = list.kind === "ready" ? list.held.data : undefined;
	if (models === undefined) return undefined;
	// Read on every path, as the hold reads it (a member read and never used is warned of); it decides while no provider
	// is listed.
	const complete = models.complete;
	if (models.providers.length > 0) return false;
	return complete ? true : undefined;
}

/** What the intro reads of the models a new session's agents are offered: whether the list is whole, its providers. */
const MODELS = ["complete", "providers"] as const;
