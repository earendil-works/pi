// Show me around (`ShowAroundChip`, the `ShowAround` token's component; spec §3.2): the B17/B18 design's tour chip, one
// look wherever the tour is entered, linking to the onboarding app at its track; nothing for anyone but an owner. On
// Home it is the tile beside Coding, opening the coding track where the owner left off, past the first screen's track
// choice (`ShowAroundTile`, Home's `tile` part). Under a new session's composer it is the first chip of the row under the frame (`ShowAroundPart`,
// the composer's `below` slot), opening the coding track, and draws nothing in a session's own composer. Craft an
// app's own composer, once it has one, places the craft track's.

import { homePath, PiMark, useLinkHref, useMe, useMessages } from "@earendil-works/p4/v1/web";
import type { HomeTileProps, PixelGlyph } from "@earendil-works/p4/v1/web/home";
import type { ComposerButtonProps } from "@earendil-works/p4/v1/web/transcript";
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

/** The chip under a new session's composer: the coding track; nothing in a session's own composer. */
export function ShowAroundPart({ where }: ComposerButtonProps) {
	return where.session === undefined ? <ShowAroundChip track="coding" /> : null;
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
 * Show me around as Home's tile beside Coding (Home's `tile` part): the coding track where the owner left off; none
 * for anyone but an owner. Tells Home before the page paints, so the tile is there with the page.
 */
export function ShowAroundTile({ onTile }: HomeTileProps) {
	const { t } = useMessages(messages);
	const me = useMe();
	const owner = me?.kind === "person" && me.owner;
	const title = t("showAround");
	useLayoutEffect(() => {
		onTile(owner ? { title, glyph: COMPASS, path: homePath(["coding"], OnboardingApp) } : null);
	}, [onTile, owner, title]);
	return null;
}
