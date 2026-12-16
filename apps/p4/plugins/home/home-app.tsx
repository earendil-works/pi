// The home app (target §21, "Home"): a global app, the install's default, drawing home as a launcher. At the top, the
// reader welcomed by their initial and name, then the onboarding plugin's paths for the owner (`OnboardingPaths`, here
// until a launcher of its own replaces home). Then "Set up this Pi", the owner's setup cards while they apply, each in a
// box: Models (`FirstLogin`), Radius (`RadiusSetup`; without the Radius plugin, the
// About Radius card at the end instead), restoring a new Pi from a backup (`RestoreBackup`) and a new Pi's machines
// (`MachinesCard`). A box whose card draws nothing hides, the group once none draws. And "Apps": the chrome's
// `AppTiles`, every listed app as a list, so new apps show up by themselves; for an owner below the setup
// while no model works in Pi (nothing in them would answer), above it otherwise. It reads no path or focus: at home
// both are empty, and named on a workspace it draws the same launcher.

import { Container, Heading, Stack } from "@earendil-works/elanor-react";
import { bool, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/p4/v1";
import { SessionModels } from "@earendil-works/p4/v1/providers";
import {
	type AppProps,
	useComponent,
	useHeld,
	useMe,
	useMessages,
	usePageSlot,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { RestoreBackup } from "@earendil-works/p4/v1/web/backup";
import { AppTiles, PersonInitial } from "@earendil-works/p4/v1/web/chrome";
import { OnboardingPaths } from "@earendil-works/p4/v1/web/onboarding";
import { RadiusSetup } from "@earendil-works/p4/v1/web/radius";
import { FirstLogin } from "@earendil-works/p4/v1/web/sessions";
import { useState } from "react";
import { AboutRadius } from "./about-radius.tsx";
import styles from "./home.module.css";
import { RoamIntro } from "./intro.tsx";
import { MachinesCard } from "./machines-card.tsx";
import { messages } from "./messages.ts";
import { homeWeb } from "./web-plugin.ts";

/**
 * Home: the welcome, the setup cards while they apply, then the apps; the intro in their place once it is decided that
 * it plays (a new Pi's first start). The launcher never waits for that decision: what decides it may never answer
 * (providers off or failed, its hold then loading for good), and no signal tells failed from slow.
 */
export function HomeAppView(_props: AppProps) {
	const intro = useIntro();
	if (intro.kind === "play") return <RoamIntro onDone={intro.done} />;
	return <Launcher entering={intro.kind === "played"} />;
}

/**
 * The welcome, then the setup cards while they apply, as one group, and the apps, first unless it is known that no model
 * works yet; `entering`: right after the intro, its sections rise in.
 */
function Launcher({ entering }: { readonly entering: boolean }) {
	const { t } = useMessages(messages);
	const me = useMe();
	const Initial = useComponent(PersonInitial);
	const Tiles = useComponent(AppTiles);
	const Restore = useComponent(RestoreBackup);
	const Radius = useComponent(RadiusSetup);
	const Paths = useComponent(OnboardingPaths);
	const held = useWorkspace(PI_WORKSPACE, INFO);
	const info = held.kind === "ready" ? held.held.data.info : undefined;
	// Setup first only once it is known that no model works for an owner (no one else has setup to do). While that is
	// unknown the apps come first, as for a Pi in use: what decides it may never answer (providers off or failed, its hold
	// then loading for good), and the apps never wait on it; on a new Pi they move below the setup once it answers.
	const owner = me?.kind === "person" && me.owner && info?.present === true;
	const firstUse = useFirstUse(owner ? info.workspace : undefined);
	const appsFirst = !owner || firstUse !== true;
	const apps = (
		<section className={styles.group}>
			<Heading className={styles.label} level={2} size={6}>
				{t("apps")}
			</Heading>
			{Tiles === undefined ? null : <Tiles />}
		</section>
	);
	return (
		<Container className={styles.home} data-home-app="">
			<Stack
				align="stretch"
				className={entering ? `${styles.column} ${styles.entering}` : styles.column}
				direction="column"
				gap="xLarge"
			>
				{me?.kind === "person" ? (
					<Stack align="center" data-home-welcome="" gap="small">
						{Initial === undefined ? null : <Initial name={me.name} size="large" />}
						<Heading level={1} size={3}>
							{t("welcome", me.name)}
						</Heading>
					</Stack>
				) : null}
				{/* The onboarding plugin's two paths for the owner, here until a launcher of its own replaces home. */}
				{Paths === undefined ? null : <Paths />}
				{appsFirst ? apps : null}
				{/* A box whose card draws nothing hides, the group with its last box. */}
				<section className={styles.setup} data-home-setup="">
					<Heading className={styles.label} level={2} size={6}>
						{t("setUp")}
					</Heading>
					{/* The first-login ask, kept once a model works (the providers listed, each with Disconnect, and the ways in
					    to add more), for a reader present in Pi (a guest of a workspace below has none: Pi isn't theirs). */}
					<div className={styles.box}>
						{info?.present === true ? <FirstLogin keep workspace={info.workspace} /> : null}
					</div>
					<div className={styles.box}>{Radius === undefined ? null : <Radius />}</div>
					<div className={styles.box}>{Restore === undefined ? null : <Restore />}</div>
					<div className={styles.box}>
						<MachinesCard />
					</div>
				</section>
				{owner && firstUse === true ? apps : null}
				{Radius === undefined ? <AboutRadius /> : null}
			</Stack>
		</Container>
	);
}

/** What home reads of Pi: whether the reader is present there. */
const INFO = ["info"] as const;

/**
 * Whether the intro plays: `deciding` while what decides it loads (the launcher shows meanwhile), `play` with its end,
 * `played` once it ended here, `skip` when it is not to.
 */
type Intro =
	| { readonly kind: "deciding" }
	| { readonly kind: "play"; readonly done: () => void }
	| { readonly kind: "played" }
	| { readonly kind: "skip" };

/** Whether the person saw the intro to its end on this device. */
const IntroSeen = homeWeb.pageSlot("intro-seen", { initial: false, stored: { version: 1, schema: bool() } });

/**
 * Whether the intro plays here: once per person and device (`IntroSeen`, so a reload or coming back to home skips it),
 * for a reader present in Pi while no model provider reaches a new session there (what the first-login ask reads: the
 * first-use flow will show).
 */
function useIntro(): Intro {
	const [seen, setSeen] = usePageSlot(IntroSeen);
	const [played, setPlayed] = useState(false);
	// The stored record comes in only once the page knows its person: until then `seen` is `initial` (page.md, page
	// slots).
	const known = useMe() !== undefined;
	const held = useWorkspace(PI_WORKSPACE, INFO);
	const info = held.kind === "ready" ? held.held.data.info : undefined;
	const pending = useFirstUse(!known || seen || played || info?.present !== true ? undefined : info.workspace);
	if (played) return { kind: "played" };
	if (held.kind === "ready" && info !== undefined && !info.present) return { kind: "skip" };
	if (!known) return { kind: "deciding" };
	if (seen) return { kind: "skip" };
	if (pending === undefined) return { kind: "deciding" };
	if (!pending) return { kind: "skip" };
	return {
		kind: "play",
		done: () => {
			setSeen(true);
			setPlayed(true);
		},
	};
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
