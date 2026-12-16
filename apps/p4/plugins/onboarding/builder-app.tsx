// The app building guide (`pi.onboarding.app`), a top-level app: the main chat area alone, no rail. The app building
// place opens with it: there it starts a session with the coding app's start composer (`StartComposer`); the session it
// made opens here, in the coding app's session frame (`SessionFrame`), so the address names it and Back returns to the
// start. Opened from home (its tile, Switch app), it goes to the owner's app building place, made on the first visit.
// Named at a place that doesn't open with it (Switch app there), it can't show it and says so.

import { sessionOf, type WorkspaceId } from "@earendil-works/p4/v1";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import {
	AppCannotShow,
	type AppProps,
	ErrorLine,
	useAction,
	useHeld,
	useLinks,
	useMe,
} from "@earendil-works/p4/v1/web";
import { SessionFrame, StartComposer } from "@earendil-works/p4/v1/web/coding";
import { useEffect, useEffectEvent } from "react";
import styles from "./builder.module.css";
import { OnboardingApp, OnboardingPlaces } from "./contract.ts";

/** At home: off to the app building place; at it: the start, or the session the address names in its frame. */
export function BuilderAppView({ root, path, focus }: AppProps) {
	if (root === null) {
		return focus === null ? <Home /> : <AppCannotShow app={OnboardingApp} target={focus} />;
	}
	const shown = path.at(-1)!;
	if (shown.kind === SessionWorkspace.name) {
		return (
			<div className={styles.app} data-onboarding-builder="session">
				<SessionFrame key={shown.workspace} session={sessionOf(shown.workspace)} />
			</div>
		);
	}
	return <Start place={shown.workspace} />;
}

/** At home, for Pi's owner: the app building place (made on the first visit) replaces home; nothing for anyone else. */
function Home() {
	const links = useLinks();
	const me = useMe();
	const owner = me?.kind === "person" && me.owner;
	const held = useHeld(OnboardingPlaces, owner ? {} : undefined, NO_READ);
	const places = held.kind === "ready" ? held.held : undefined;
	const action = useAction(places);
	const go = useEffectEvent(async (held: NonNullable<typeof places>) => {
		const opened = await action.run((ctx) => held.plain.open({ path: "build" }, ctx));
		if (opened.kind === "done") {
			links.replace({ kind: "workspace", workspace: opened.value }, { kind: "app", app: OnboardingApp });
		}
	});
	// Once per held paths' object: the visit is the move, so Back from the place skips home.
	useEffect(() => {
		if (places !== undefined) {
			void go(places);
		}
	}, [places]);
	return action.error === undefined ? null : <ErrorLine text={action.error} />;
}

/** The paths' object is only called: nothing of it is read. */
const NO_READ = [] as const;

/** The start composer at `place` (the app building place); the session its first message made opens in this app. */
function Start({ place }: { readonly place: WorkspaceId }) {
	const links = useLinks();
	return (
		<div className={`${styles.app} ${styles.start}`} data-onboarding-builder="start">
			<StartComposer
				onStarted={(session) =>
					links.open({ kind: "workspace", workspace: session }, { kind: "app", app: OnboardingApp })
				}
				place={place}
			/>
		</div>
	);
}
