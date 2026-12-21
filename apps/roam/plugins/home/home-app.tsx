// The home app (target §21, "Home"): a global app, the install's default, drawing home. A new Pi's owner gets the first
// run (`FirstRun`: the hero, the apps with the model provider choice open beside Global's things, then into an app),
// kept until they leave home, also once a provider reaches new sessions; everyone else present at Pi, and the owner
// coming back, gets the returning Home: the same page in its returning mode (the welcome in the hero's room, the apps,
// Models, drawn at once, nothing it shares with the connected state moved). A reader not present at Pi (a guest of a
// place below, or with no role anywhere) gets the guest Home (`GuestHome`: the greeting and the page's apps), since
// what the other two draw lives in Pi, where they may read nothing. On a new Pi's first start
// the Pi Roam intro plays on the first run once per person and device, landing on its hero. It reads no path or focus:
// at home both are empty, and named on a workspace it draws the same.

import { bool, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { type AppProps, useComponent, useHeld, useMe, usePageSlot, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { ModelPicker } from "@earendil-works/pi-roam/v1/web/providers";
import { useRef, useState } from "react";
import { type Entrance, FirstRun } from "./first-run.tsx";
import { type GlobalThing, useFloorThings, useGlobalThings } from "./global-things.ts";
import { GuestHome } from "./guest-home.tsx";
import styles from "./home.module.css";
import { RoamIntro } from "./intro.tsx";
import { homeWeb } from "./web-plugin.ts";

/**
 * Home, the intro over it once it is decided that it plays. Home is drawn under the intro, inert: the intro lands on
 * the first run's hero where the first run has it, and the first run's entrance plays once it handed over.
 */
export function HomeAppView(_props: AppProps) {
	const intro = useIntro();
	const view = useRef<HTMLDivElement>(null);
	const playing = intro.kind === "play";
	return (
		<div className={styles.app}>
			<div className={styles.view} data-home-view={intro.kind} inert={playing} ref={view}>
				<HomeView entrance={intro.kind === "played" && intro.skipped ? "brisk" : ENTRANCES[intro.kind]} />
			</div>
			{playing ? <RoamIntro onDone={intro.done} view={view} /> : null}
		</div>
	);
}

/** The first run's entrance for each state of the intro. */
const ENTRANCES: Readonly<Record<Intro["kind"], Entrance>> = {
	deciding: "deciding",
	play: "playing",
	played: "now",
	skip: "none",
};

/** What home reads of Pi: whether the reader is present there. */
const INFO = ["info"] as const;

/**
 * Home by how the reader stands at Pi: present, Pi's Home (`PiHome`); inert (a guest of places below) or refused (no
 * role anywhere), the guest Home; nothing while Pi's hold loads or after it failed.
 */
function HomeView({ entrance }: { readonly entrance: Entrance }) {
	const held = useWorkspace(PI_WORKSPACE, INFO);
	if (held.kind === "unavailable") return <GuestHome reach="none" />;
	if (held.kind !== "ready") return null;
	const { info } = held.held.data;
	return info.present ? <PiHome entrance={entrance} pi={info.workspace} /> : <GuestHome reach="places" />;
}

/**
 * The first run for a new Pi's owner, else the returning Home; nothing while that is not known yet. Once decided it
 * stays for as long as Home shows (a provider added during the first run leaves the person in it).
 */
function PiHome({ entrance, pi }: { readonly entrance: Entrance; readonly pi: WorkspaceId }) {
	const me = useMe();
	const owner = me?.kind === "person" && me.owner;
	// Without the providers plugin no model provider can be added: no first run (its hold would never answer).
	const providers = useComponent(ModelPicker) !== undefined;
	const firstUse = useFirstUse(owner && providers ? pi : undefined);
	const [first, setFirst] = useState<boolean>();
	const decided = owner && providers ? firstUse : me === undefined ? undefined : false;
	if (first === undefined && decided !== undefined) setFirst(decided);
	const global = useGlobalThings(pi);
	const floor = useFloorThings(pi, global.kind === "ready" ? global.things : NO_THINGS);
	if (global.kind !== "ready" || first === undefined) return null;
	// The returning Home is the first run's page as its connected state leaves it, so nothing shared moves between them.
	return (
		<FirstRun
			entrance={entrance}
			key={first ? "first" : "returning"}
			mode={first ? "first" : "returning"}
			pi={pi}
			providers={global.providers}
			radius={global.radius}
			things={floor}
		/>
	);
}

const NO_THINGS: readonly GlobalThing[] = [];

/**
 * Whether the intro plays: `deciding` while what decides it loads, `play` with its end, `played` once it ended here,
 * `skip` when it is not to.
 */
type Intro =
	| { readonly kind: "deciding" }
	| { readonly kind: "play"; readonly done: (skipped: boolean) => void }
	| { readonly kind: "played"; readonly skipped: boolean }
	| { readonly kind: "skip" };

const SKIP: Intro = { kind: "skip" };

/** Whether the person saw the intro to its end on this device. */
const IntroSeen = homeWeb.pageSlot("intro-seen", { initial: false, stored: { version: 1, schema: bool() } });

/**
 * Whether the intro plays here: once per person and device (`IntroSeen`, so a reload or coming back to home skips it),
 * for Pi's owner present in Pi while no model provider reaches a new session there: the first run will show, and the
 * intro lands on its hero.
 */
function useIntro(): Intro {
	const [seen, setSeen] = usePageSlot(IntroSeen);
	// Ended here: `cut` once the person cut it short.
	const [played, setPlayed] = useState<"whole" | "cut">();
	// Decided once: a provider removed while Home shows doesn't start the intro over it.
	const [skipped, setSkipped] = useState(false);
	// The stored record comes in only once the page knows its person: until then `seen` is `initial` (page.md, page
	// slots).
	const me = useMe();
	const owner = me?.kind === "person" && me.owner;
	const held = useWorkspace(PI_WORKSPACE, INFO);
	const info = held.kind === "ready" ? held.held.data.info : undefined;
	const pending = useFirstUse(
		!owner || seen || played || skipped || info?.present !== true ? undefined : info.workspace,
	);
	if (played !== undefined) return { kind: "played", skipped: played === "cut" };
	if (skipped) return SKIP;
	if (me === undefined) return { kind: "deciding" };
	if (!owner || (held.kind === "ready" && info !== undefined && !info.present) || seen || pending === false) {
		setSkipped(true);
		return SKIP;
	}
	if (pending === undefined) return { kind: "deciding" };
	return {
		kind: "play",
		done: (skipped) => {
			setSeen(true);
			setPlayed(skipped ? "cut" : "whole");
		},
	};
}

/**
 * Whether no model provider reaches a new session at `workspace` (`undefined`: none given, or not known yet). Where
 * the providers' list can't be read (the plugin off, the list failed) it is not a first use: Home comes back as usual.
 */
function useFirstUse(workspace: WorkspaceId | undefined): boolean | undefined {
	const list = useHeld(SessionModels, workspace === undefined ? undefined : { workspace, agents: "new" }, MODELS);
	if (list.kind === "unavailable" || list.kind === "failed") return false;
	const models = list.kind === "ready" ? list.held.data : undefined;
	if (models === undefined) return undefined;
	// Read on every path, as the hold reads it (a member read and never used is warned of); it decides while no provider
	// is listed.
	const complete = models.complete;
	if (models.providers.length > 0) return false;
	return complete ? true : undefined;
}

/** What Home reads of the models a new session's agents are offered: whether the list is whole, its providers. */
const MODELS = ["complete", "providers"] as const;
