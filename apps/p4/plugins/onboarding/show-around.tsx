// Show me around (`ShowAroundChip`, the `ShowAround` token's component; spec §3.2): the B17/B18 design's tour chip, one
// look wherever the tour is entered, linking to the onboarding app's one track, coding; nothing for anyone but an
// owner. On Home it is the tile beside Coding, opening the track where the owner left off (`ShowAroundTile`, Home's
// `tile` part). Under a new session's composer it is the first chip of the row under the frame (`ShowAroundPart`, the
// composer's `below` slot), opening the track too, and draws nothing in a session's own composer. Both are offered only
// while the owner's onboarding is on (`showsAround`: no track finished, 48 hours from its start); past it the chip
// draws nothing and the tile is withdrawn (Home shows Coding alone). The token's chip (`ShowAroundChip`) is always drawn.

import { homePath, PiMark, useHeld, useLinkHref, useMe, useMessages } from "@earendil-works/p4/v1/web";
import type { HomeTileProps, PixelGlyph } from "@earendil-works/p4/v1/web/home";
import type { ComposerButtonProps } from "@earendil-works/p4/v1/web/transcript";
import { useLayoutEffect } from "react";
import { Onboarding, OnboardingApp } from "./contract.ts";
import type { ShowAroundProps } from "./contract.web.ts";
import { messages } from "./messages.ts";
import styles from "./show-around.module.css";
import { showsAround } from "./show-around-window.ts";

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

/** The owner's onboarding's members Show me around reads. */
const WINDOW = ["tracks", "startedAt"] as const;

/**
 * Whether Show me around is offered to the caller now (`showsAround`): an owner whose onboarding is on. `false` while
 * their onboarding loads, so a closed one never flashes, and for anyone else (no hold: theirs would be refused).
 */
function useShowsAround(): boolean {
	const me = useMe();
	const owner = me?.kind === "person" && me.owner;
	const held = useHeld(Onboarding, owner ? {} : undefined, WINDOW);
	if (!owner || held.kind !== "ready") return false;
	return showsAround(held.held.data.tracks, held.held.data.startedAt, Date.now());
}

/**
 * The chip under a new session's composer: the coding track while the owner's onboarding is on; nothing in a
 * session's own composer.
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
 * at once (no model provider needed: the track's first step adds one); only while the owner's onboarding is on
 * (`useShowsAround`), none otherwise: Home shows Coding alone. Tells Home before the page paints, so the tile is there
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
