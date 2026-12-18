// Who is in the session (target §20, "The session frame"): a chip in the conversation's dock, beside the subagents'
// summary above the composer: the others who have the session open now by name, two at most ("● Ann, Kim +2 more"),
// then how many people and groups the session itself gives a role, a count only ("3 with access"); a lock first while
// Private. In the dock it shows to every reader,
// with or without a composer (Send), and stays while a phone's keyboard hides the composer's footer. Access from above
// is not the session's: the place above that gives it carries it (the rail's mark). Its label and tooltip say it in a
// sentence (`SessionPresence` gives a count and the first four by name, never everyone); everyone's names and roles
// are Share's, which its press opens (Share's whole list of who is here is held only while the sheet shows).
// While the reader is alone and the session gives nobody a role, a stand-in for a reader who may share it (Admin): a
// person-add glyph alone (its label and tooltip "Invite people to this session"), its press opening the same sheet, so
// letting people in is one press from the composer; for anyone else nothing. The sheet stays open once the chip goes: a sheet hidden while open would keep its
// history entry for Back to spend.

import { Chip, Tooltip } from "@earendil-works/elanor-react";
import type { PersonId, SessionId, WorkspaceId } from "@earendil-works/p4/v1";
import { SessionHere as Here, SessionPresence } from "@earendil-works/p4/v1/sessions";
import {
	ErrorLine,
	GroupIcon,
	LockIcon,
	PersonAddIcon,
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

/** At most this many names in the label; the rest are "N more". */
const NAMED = 2;

/** What the chip reads of the presence. */
const PRESENCE = ["count", "first"] as const;

/** Who is in session `session` (see the file's head). */
export function SessionHereImpl({ session }: { readonly session: SessionId }) {
	const { t, locale } = useMessages(messages);
	const presence = useHeld(SessionPresence, { session }, PRESENCE);
	const count = presence.kind === "ready" ? presence.held.data.count : 0;
	const first = presence.kind === "ready" ? presence.held.data.first : undefined;
	const me = useMe();
	const sheet = useSheet();
	const reader = me?.kind === "person" ? me.person : undefined;
	// A session's id is its workspace's.
	const access = usePlaceAccess(session as string as WorkspaceId, reader);
	const list = useMemo(() => new Intl.ListFormat(locale, { type: "conjunction" }), [locale]);
	// The reader holds the presence too: counted once among them.
	const others = count - 1;
	const granted = access?.count ?? 0;
	// Nobody else here and nobody given a role: the stand-in, for a reader who may share.
	const alone = others <= 0 && granted === 0;
	const standIn = alone && presence.kind === "ready" && access?.shares === true;
	const named = (first ?? [])
		.filter((row) => row.person !== reader)
		.slice(0, NAMED)
		.map((row) => row.name);
	const rest = others - named.length;
	const label = [
		...(access?.private ? [t("accessPrivate")] : []),
		...(others > 0 ? [t("hereNamed", list.format(rest > 0 ? [...named, t("hereMore", rest)] : named), others)] : []),
		...(granted > 0 ? [t("accessShared", granted)] : []),
		...(standIn ? [t("hereShareSession")] : []),
	].join(" · ");
	return (
		<>
			{!alone || standIn ? (
				<Tooltip.Root>
					<Tooltip.Trigger
						render={
							<Chip.Root
								className={styles.here}
								data-coding-here={String(others)}
								data-coding-here-granted={String(granted)}
								data-coding-here-share={standIn ? "" : undefined}
								render={<button aria-label={label} onClick={() => sheet.open(SHEET)} type="button" />}
								variant="soft"
							/>
						}
					>
						{access?.private ? (
							<span aria-hidden className={styles.hereGlyph}>
								<LockIcon />
							</span>
						) : null}
						{others > 0 ? (
							<span className={styles.herePart} data-coding-here-part="here">
								<span aria-hidden className={styles.hereLive} />
								<span className={styles.hereNames}>{named.join(", ")}</span>
								{rest > 0 ? <span className={styles.hereRest}>{t("hereRest", rest)}</span> : null}
							</span>
						) : null}
						{granted > 0 ? (
							<span className={styles.herePart} data-coding-here-part="access">
								<span aria-hidden className={styles.hereGlyph}>
									<GroupIcon />
								</span>
								{t("accessCount", granted)}
							</span>
						) : null}
						{standIn ? (
							<span className={styles.herePart} data-coding-here-part="share">
								<span aria-hidden className={styles.hereGlyph}>
									<PersonAddIcon />
								</span>
							</span>
						) : null}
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
			{/* A session's id is its workspace's. */}
			<Share here={here} inSheet workspace={session as string as WorkspaceId} />
		</>
	);
}

/** What the Share sheet reads of who is here. */
const LIST = ["list"] as const;

/** The Share sheet's id (this hook's own). */
const SHEET = "here";
