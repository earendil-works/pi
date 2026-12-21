// Show me around (`ShowAroundChip`, the `ShowAround` token's component; spec §3.2): the B17/B18 design's tour chip, one
// look wherever the tour is entered, linking to the onboarding app's one track, coding; nothing for anyone but an
// owner. On Home it is the tile beside Coding, opening the track where the owner left off (`ShowAroundTile`, Home's
// `tile` part). Under a new session's composer it is the first chip of the row under the frame (`ShowAroundPart`, the
// composer's `below` slot), opening the track too, and draws nothing in a session's own composer. Both are offered to
// every owner, also after the tour was finished: a finished track opens again at its first step.

import { homePath, PiMark, useLinkHref, useMe, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { HomeTileProps, PixelGlyph } from "@earendil-works/pi-roam/v1/web/home";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useLayoutEffect } from "react";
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

/** Whether Show me around is offered to the caller: an owner. */
function useShowsAround(): boolean {
	const me = useMe();
	return me?.kind === "person" && me.owner;
}

/**
 * The chip under a new session's composer: the coding track for an owner; nothing in a session's own composer.
 */
export function ShowAroundPart({ where }: ComposerButtonProps) {
	const shown = useShowsAround();
	return where.session === undefined && shown ? <ShowAroundChip track="coding" /> : null;
}

/** Show me around's icon on Home's tile: a compass on the brand's pixel grid, in the logo's colours. */
const COMPASS: PixelGlyph = {
	columns: 5,
	cells: [
		[0, 2, "coral"],
		[1, 1, "coral"],
		[1, 3, "yellow"],
		[2, 0, "blue"],
		[2, 2, "yellow"],
		[2, 4, "yellow"],
		[3, 1, "blue"],
		[3, 3, "cyan"],
		[4, 2, "cyan"],
	],
};

/**
 * Show me around as Home's tile beside Coding (Home's `tile` part): the coding track where the owner left off, open
 * at once (no model provider needed: the track's first step adds one); an owner's only (`useShowsAround`), none
 * otherwise: Home shows Coding alone. Tells Home before the page paints, so the tile is there
 * with the page.
 */
export function ShowAroundTile({ onTile }: HomeTileProps) {
	const { t } = useMessages(messages);
	const shown = useShowsAround();
	const title = t("showAround");
	useLayoutEffect(() => {
		onTile(shown ? { title, glyph: COMPASS, path: homePath(["coding"], OnboardingApp) } : null);
	}, [onTile, shown, title]);
	return null;
}
