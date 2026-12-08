// Who else is here (target §20, "The session frame"; D982): in a session's header, right after its title, the other
// people who have the session open now (`SessionPresence`, which holding it here also counts the reader in), as up to
// three overlapping initials (`PersonInitial`) and "+N" for the rest, named "Anna and Leo are here" (its label and
// tooltip); nothing while the reader is the only one here (any number of their own tabs). A press opens the one Share
// sheet: "Here now" on top (everyone here, the reader first, marked "you"), then the session's Share rows (`Share`:
// people and roles, Add people, Invite link, the open links with Revoke).

import { Tooltip } from "@earendil-works/elanor-react";
import { type PresentPerson, type SessionId, SessionPresence, type WorkspaceId } from "@earendil-works/p4/v1";
import {
	PersonInitial,
	RowHeading,
	RowList,
	Share,
	SheetFrame,
	useHeld,
	useMe,
	useMessages,
	useSheet,
	useWatch,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import styles from "./coding.module.css";
import { messages } from "./messages.ts";

/** At most this many initials; the rest are "+N". */
const SHOWN = 3;

/** Who else has session `session` open now (see the file's head). */
export function SessionHere({ session }: { readonly session: SessionId }) {
	const { t, locale } = useMessages(messages);
	const here = useWatch(useHeld(SessionPresence, { session })?.here);
	const me = useMe();
	const sheet = useSheet();
	const reader = me?.kind === "person" ? me.person : undefined;
	const others = here?.filter((row) => row.person !== reader) ?? [];
	if (others.length === 0) return null;
	const label = t("hereNamed", namesOf(others, locale), others.length);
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
					{others.slice(0, SHOWN).map((row) => (
						<span className={styles.hereInitial} key={row.person}>
							<PersonInitial name={row.name} />
						</span>
					))}
					{others.length > SHOWN ? <span className={styles.hereMore}>{`+${others.length - SHOWN}`}</span> : null}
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

/** "Anna", "Anna and Leo", "Anna, Leo, and Kim": the people by name, in their order, as `locale` lists them. */
function namesOf(people: readonly PresentPerson[], locale: string | undefined): string {
	return new Intl.ListFormat(locale, { type: "conjunction" }).format(people.map((row) => row.name));
}

/** The Share sheet's id (this hook's own). */
const SHEET = "here";
