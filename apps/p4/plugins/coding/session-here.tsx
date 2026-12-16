// Who else is here (target §20, "The session frame"): in a session's header, the other people with it open now.
// `SessionPresence` gives a count and the first four by name, never everyone; the Share sheet's whole list of who is
// here is held only while the sheet shows. The sheet stays open once the last other person left (only the indicator
// goes): a sheet hidden while open would keep its history entry for Back to spend.

import { Tooltip } from "@earendil-works/elanor-react";
import type { PersonId, SessionId, WorkspaceId } from "@earendil-works/p4/v1";
import { SessionHere as Here, type PresentPerson, SessionPresence } from "@earendil-works/p4/v1/sessions";
import {
	ErrorLine,
	GroupIcon,
	Share,
	SheetFrame,
	useHeld,
	useMe,
	useMessages,
	useNarrowViewport,
	useSheet,
} from "@earendil-works/p4/v1/web";
import { PersonInitial } from "@earendil-works/p4/v1/web/chrome";
import { useMemo } from "react";
import styles from "./coding.module.css";
import { messages } from "./messages.ts";

/** At most this many initials on a desktop (one fewer in a narrow frame); the rest are "+N". */
const SHOWN = 3;

/** At most this many names in the label; the rest are "N more". */
const NAMED = 2;

/** What the header reads of the presence. */
const PRESENCE = ["count", "first"] as const;

/** Who else has session `session` open now (see the file's head). */
export function SessionHere({ session }: { readonly session: SessionId }) {
	const { t, locale } = useMessages(messages);
	const presence = useHeld(SessionPresence, { session }, PRESENCE);
	const count = presence.kind === "ready" ? presence.held.data.count : 0;
	const first = presence.kind === "ready" ? presence.held.data.first : undefined;
	const me = useMe();
	const sheet = useSheet();
	const narrow = useNarrowViewport();
	const reader = me?.kind === "person" ? me.person : undefined;
	// The reader holds it too: counted once among them.
	const others = count - 1;
	const faces = first?.filter((row) => row.person !== reader) ?? [];
	const list = useMemo(() => new Intl.ListFormat(locale, { type: "conjunction" }), [locale]);
	const named = faces.slice(0, NAMED).map((row) => row.name);
	const rest = others - named.length;
	const label = t("hereNamed", list.format(rest === 0 ? named : [...named, t("hereMore", rest)]), others);
	return (
		<>
			{others <= 0 ? null : (
				<Tooltip.Root>
					<Tooltip.Trigger
						render={
							<button
								aria-label={label}
								className={styles.here}
								data-coding-here={String(others)}
								onClick={() => sheet.open(SHEET)}
								type="button"
							/>
						}
					>
						{narrow ? <Count count={others} /> : <Initials faces={faces} others={others} />}
					</Tooltip.Trigger>
					<Tooltip.Portal>
						<Tooltip.Positioner>
							<Tooltip.Popup>{label}</Tooltip.Popup>
						</Tooltip.Positioner>
					</Tooltip.Portal>
				</Tooltip.Root>
			)}
			{sheet.isOpen(SHEET) ? (
				<SheetFrame onClose={sheet.close} title={t("hereShare")}>
					<HereShare reader={reader} session={session} />
				</SheetFrame>
			) : null}
		</>
	);
}

/** A phone's form: a people icon and how many others are here. */
function Count({ count }: { readonly count: number }) {
	return (
		<span className={styles.hereCount} data-coding-here-count="">
			<GroupIcon />
			{count}
		</span>
	);
}

/**
 * A desktop's form: up to `SHOWN` initials overlapping, then "+N"; in a narrow frame one initial fewer and its "+N"
 * one more (both drawn, the frame's container query shows one).
 */
function Initials({ faces, others }: { readonly faces: readonly PresentPerson[]; readonly others: number }) {
	const shown = faces.slice(0, SHOWN);
	const wide = others - shown.length;
	const tight = others - Math.min(shown.length, SHOWN - 1);
	return (
		<>
			{shown.map((row, index) => (
				<span
					className={index === SHOWN - 1 ? `${styles.hereInitial} ${styles.hereLast}` : styles.hereInitial}
					key={row.person}
				>
					<PersonInitial name={row.name} />
				</span>
			))}
			{wide > 0 ? <span className={`${styles.hereMore} ${styles.hereWide}`}>{`+${wide}`}</span> : null}
			{tight > 0 ? <span className={`${styles.hereMore} ${styles.hereTight}`}>{`+${tight}`}</span> : null}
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
