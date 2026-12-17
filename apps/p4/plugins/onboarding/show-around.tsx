// Show me around (`ShowAroundChip`, the `ShowAround` token's component; spec §3.2): the B17/B18 design's tour chip, one
// look wherever the tour is entered, linking to the onboarding app at its track; nothing for anyone but an owner. Under
// the returning Home's welcome it opens the first screen, or where the owner left off (`ShowAroundHome`, Home's
// `welcome` part). Under a new session's composer it is the first chip of the row under the frame (`ShowAroundPart`,
// the composer's `below` slot), opening the coding track, and draws nothing in a session's own composer. Craft an
// app's own composer, once it has one, places the craft track's.

import { homePath, PiMark, useLinkHref, useMe, useMessages } from "@earendil-works/p4/v1/web";
import type { ComposerButtonProps } from "@earendil-works/p4/v1/web/transcript";
import { OnboardingApp } from "./contract.ts";
import type { ShowAroundProps } from "./contract.web.ts";
import { messages } from "./messages.ts";
import styles from "./show-around.module.css";

/** The chip (see the file's head). */
export function ShowAroundChip({ track }: ShowAroundProps) {
	const { t } = useMessages(messages);
	const me = useMe();
	const href = useLinkHref();
	if (me?.kind !== "person" || !me.owner) return null;
	return (
		<a
			className={styles.chip}
			data-onboarding-show-around={track ?? ""}
			href={href(homePath(track === null ? [] : [track], OnboardingApp))}
		>
			<PiMark size={16} />
			{t("showAround")}
		</a>
	);
}

/** The chip under a new session's composer: the coding track; nothing in a session's own composer. */
export function ShowAroundPart({ where }: ComposerButtonProps) {
	return where.session === undefined ? <ShowAroundChip track="coding" /> : null;
}

/** The chip under the returning Home's welcome: no track (the first screen, or where the owner left off). */
export function ShowAroundHome() {
	return <ShowAroundChip track={null} />;
}
