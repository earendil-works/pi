// "Show me around" under every composer (each session's, and the start screen's), for Pi's owner: a link to the tour
// at the onboarding session, until the owner went there once, by this link or on their own. Their arrival there is
// what counts: the onboarding session's own composer (the tour's too) draws no link and marks the owner shown around,
// and from then on no session offers it.

import { ButtonLink } from "@earendil-works/elanor-react";
import { OnboardingPlaces } from "@earendil-works/p4/v1/onboarding";
import { PiMark, useAction, useHeld, useLinks, useMe, useMessages } from "@earendil-works/p4/v1/web";
import type { ComposerButtonProps } from "@earendil-works/p4/v1/web/transcript";
import { useEffect, useEffectEvent } from "react";
import { TourApp } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./tour.module.css";

/** The link, in a composer, while the owner has an onboarding session they never went to. */
export function ShowAround({ where }: ComposerButtonProps) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const me = useMe();
	const owner = me?.kind === "person" && me.owner;
	// Held for an owner only: anyone else holds nothing.
	const held = useHeld(OnboardingPlaces, owner ? {} : undefined, READ);
	const onboarding = held.kind === "ready" ? held.held : undefined;
	const action = useAction(onboarding);
	const session = onboarding?.data.session ?? null;
	const shown = onboarding?.data.shown ?? true;
	// A composer inside a session writes there: its workspace is the session.
	const here = session !== null && where.workspace === session;
	const markShown = useEffectEvent(() => {
		if (onboarding !== undefined) {
			void action.run((ctx) => onboarding.plain.markShown(ctx));
		}
	});
	useEffect(() => {
		if (here && !shown) {
			markShown();
		}
	}, [here, shown]);
	// Not in the onboarding session itself.
	if (session === null || shown || here) {
		return null;
	}
	return (
		<ButtonLink
			className={styles.showAround}
			data-onboarding-show-around=""
			density="compact"
			hierarchy="tertiary"
			iconStart={<PiMark size={8} />}
			href={links.href({ kind: "workspace", workspace: session }, { kind: "app", app: TourApp })}
		>
			{t("showAround")}
		</ButtonLink>
	);
}

/** What the link reads of the owner's onboarding. */
const READ = ["session", "shown"] as const;
