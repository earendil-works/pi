// Who else is here (target §20, "The session frame"; D982, D996): in a session's header, right after its title, the
// other people who have the session open now (`SessionPresence`, which holding it here also counts the reader in): on a
// desktop up to three overlapping initials (`PersonInitial`) and "+N" for the rest, two and "+N" while the session's
// frame is narrow (beside other panes: a container query on the frame); on a phone one compact element, a people icon
// and the count. Named "Anna, Leo and 1 more are here" (its label and tooltip: two names at most); nothing while the
// reader is the only one here (any number of their own tabs). A press opens the one Share sheet: "Here now" on top
// (everyone here, the reader first, marked "you"), then the session's Share rows (`Share`: people and roles, Add
// people, Invite link, the open links with Revoke).

import { Tooltip } from "@earendil-works/elanor-react";
import { type PresentPerson, type SessionId, SessionPresence, type WorkspaceId } from "@earendil-works/p4/v1";
import {
	GroupIcon,
	PersonInitial,
	RowHeading,
	RowList,
	Share,
	SheetFrame,
	useHeld,
	useMe,
	useMessages,
	useNarrowViewport,
	useSheet,
	useWatch,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import styles from "./coding.module.css";
import { messages } from "./messages.ts";

/** At most this many initials on a desktop (one fewer in a narrow frame); the rest are "+N". */
const SHOWN = 3;

/** At most this many names in the label; the rest are "N more". */
const NAMED = 2;

/** Who else has session `session` open now (see the file's head). */
export function SessionHere({ session }: { readonly session: SessionId }) {
	const { t, locale } = useMessages(messages);
	const here = useWatch(useHeld(SessionPresence, { session })?.here);
	const me = useMe();
	const sheet = useSheet();
	const narrow = useNarrowViewport();
	const reader = me?.kind === "person" ? me.person : undefined;
	const others = here?.filter((row) => row.person !== reader) ?? [];
	if (others.length === 0) return null;
	const named = others.slice(0, NAMED).map((row) => row.name);
	const rest = others.length - named.length;
	const names = new Intl.ListFormat(locale, { type: "conjunction" }).format(
		rest === 0 ? named : [...named, t("hereMore", rest)],
	);
	const label = t("hereNamed", names, others.length);
	return (
		<>
			<Tooltip.Root>
				<Tooltip.Trigger
					render={
						<button
							aria-label={label}
							className={styles.here}
							data-coding-here={String(others.length)}
							onClick={() => sheet.open(SHEET)}
							type="button"
						/>
					}
				>
					{narrow ? <Count count={others.length} /> : <Initials others={others} />}
				</Tooltip.Trigger>
				<Tooltip.Portal>
					<Tooltip.Positioner>
						<Tooltip.Popup>{label}</Tooltip.Popup>
					</Tooltip.Positioner>
				</Tooltip.Portal>
			</Tooltip.Root>
			{sheet.isOpen(SHEET) ? (
				<SheetFrame onClose={sheet.close} title={t("hereShare")}>
					<HereNow here={here ?? []} reader={reader} />
					{/* A session's id is its workspace's. */}
					<Share workspace={session as string as WorkspaceId} />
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
function Initials({ others }: { readonly others: readonly PresentPerson[] }) {
	const wide = others.length - SHOWN;
	const tight = others.length - (SHOWN - 1);
	return (
		<>
			{others.slice(0, SHOWN).map((row, index) => (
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

/** "Here now": everyone with the session open, the reader first and marked "you". */
function HereNow({ here, reader }: { readonly here: readonly PresentPerson[]; readonly reader: string | undefined }) {
	const { t } = useMessages(messages);
	const ordered = [...here.filter((row) => row.person === reader), ...here.filter((row) => row.person !== reader)];
	return (
		<>
			<RowHeading>{t("hereNow")}</RowHeading>
			<RowList data={{ "data-coding-here-now": "" }}>
				{ordered.map((row) => (
					<ValueRow
						data={{ "data-coding-here-person": row.person }}
						Icon={() => <PersonInitial name={row.name} />}
						key={row.person}
						label={row.name}
						value={row.person === reader ? t("hereYou") : undefined}
					/>
				))}
			</RowList>
		</>
	);
}

/** The Share sheet's id (this hook's own). */
const SHEET = "here";
