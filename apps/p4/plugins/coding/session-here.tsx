// Share in the conversation's dock, with or without a composer. Show who else is here, otherwise the session's own
// access count, otherwise just the invitation for a reader who may share. The label and tooltip keep both counts.
// Only the open sheet holds the whole list. Keep it open even if the button goes away: Back must close a visible sheet.

import { Chip, Tooltip } from "@earendil-works/elanor-react";
import type { PersonId, SessionId } from "@earendil-works/p4/v1";
import { SessionHere as Here, SessionPresence } from "@earendil-works/p4/v1/sessions";
import {
	ErrorLine,
	LockIcon,
	Share,
	SheetFrame,
	useHeld,
	useMe,
	useMessages,
	useSheet,
} from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import { usePlaceAccess } from "./access.ts";
import styles from "./coding.module.css";
import { messages } from "./messages.ts";
import { ShareGlyph } from "./share-glyph.tsx";

/** At most this many names in the label; the rest are "N more". */
const NAMED = 2;

/** What the chip reads of the presence. */
const PRESENCE = ["count", "first"] as const;

/** Who is in session `session` (see the file's head). */
export function SessionHere({ session }: { readonly session: SessionId }) {
	const { t, locale } = useMessages(messages);
	const presence = useHeld(SessionPresence, { session }, PRESENCE);
	const count = presence.kind === "ready" ? presence.held.data.count : 0;
	const first = presence.kind === "ready" ? presence.held.data.first : undefined;
	const me = useMe();
	const sheet = useSheet();
	const reader = me?.kind === "person" ? me.person : undefined;
	const access = usePlaceAccess(session, reader);
	const list = useMemo(() => new Intl.ListFormat(locale, { type: "conjunction" }), [locale]);
	// The reader holds the presence too: counted once among them.
	const others = count - 1;
	const granted = access?.count ?? 0;
	// The invitation needs only the live Share grant. Add names and counts as their own holds answer.
	const hasDetails = others > 0 || granted > 0;
	const standIn = !hasDetails && (presence.kind === "ready" || presence.kind === "loading") && access?.shares === true;
	const named = (first ?? [])
		.filter((row) => row.person !== reader)
		.slice(0, NAMED)
		.map((row) => row.name);
	const rest = others - named.length;
	// More than two: keep the second name in the tooltip but leave room for the total on the button.
	const crowded = others > NAMED;
	const label = [
		...(access?.private ? [t("accessPrivate")] : []),
		...(others > 0 ? [t("hereNamed", list.format(rest > 0 ? [...named, t("hereMore", rest)] : named), others)] : []),
		...(granted > 0 ? [t("accessShared", granted)] : []),
		...(standIn ? [t("hereShareSession")] : []),
	].join(" · ");
	return (
		<>
			{hasDetails || standIn ? (
				<Tooltip.Root>
					<Tooltip.Trigger
						render={
							<Chip.Root
								className={styles.here}
								data-coding-here={presence.kind === "ready" ? Math.max(0, others) : ""}
								data-coding-here-granted={access?.count}
								data-coding-here-share={standIn ? "" : undefined}
								render={<button aria-label={label} onClick={() => sheet.open(SHEET)} type="button" />}
							/>
						}
					>
						{access?.private ? (
							<Chip.Icon data-coding-here-glyph="lock">
								<LockIcon />
							</Chip.Icon>
						) : null}
						{others > 0 ? (
							<span className={styles.herePart} data-coding-here-part="here">
								<span aria-hidden className={styles.hereLive} data-coding-here-live="" />
								<span className={styles.hereNames}>{crowded ? named[0] : named.join(", ")}</span>
								{crowded ? <span className={styles.hereRest}>{t("hereRest", others - 1)}</span> : null}
							</span>
						) : granted > 0 ? (
							<span data-coding-here-part="access">{t("accessCount", granted)}</span>
						) : null}
						<Chip.Icon className={styles.hereGlyph} data-coding-here-glyph="share">
							<ShareGlyph />
						</Chip.Icon>
					</Tooltip.Trigger>
					<Tooltip.Portal>
						<Tooltip.Positioner>
							<Tooltip.Popup>{label}</Tooltip.Popup>
						</Tooltip.Positioner>
					</Tooltip.Portal>
				</Tooltip.Root>
			) : null}
			{sheet.isOpen(SHEET) ? (
				<SheetFrame onClose={sheet.close} title={t("hereShare")}>
					<HereShare reader={reader} session={session} />
				</SheetFrame>
			) : null}
		</>
	);
}

/**
 * The session's Share given who is here: everyone with the session open (`SessionHere`, held while it shows, one whole
 * list), and the reader, who holds the presence too; a list refused or failed says so above Share, which still marks the
 * reader.
 */
function HereShare({ session, reader }: { readonly session: SessionId; readonly reader: PersonId | undefined }) {
	const hold = useHeld(Here, { session }, LIST);
	const rows = hold.kind === "ready" ? hold.held.data.list.rows : undefined;
	const here = useMemo(
		() => new Set<PersonId>([...(reader === undefined ? [] : [reader]), ...(rows ?? []).map((row) => row.person)]),
		[rows, reader],
	);
	const refused = hold.kind === "failed" ? hold.error : hold.kind === "unavailable" ? hold.why : undefined;
	return (
		<>
			<ErrorLine text={refused} />
			<Share here={here} inSheet workspace={session} />
		</>
	);
}

/** What the Share sheet reads of who is here. */
const LIST = ["list"] as const;

/** The Share sheet's id (this hook's own). */
const SHEET = "here";
