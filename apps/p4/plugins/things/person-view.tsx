// The person page (target §10, §21): the things plugin's view of persons, `pi.things.person`, on a person's address
// (`/w/<path>/p/<person>`) and in a host's tab, on the Settings frame's rows. The head: the person's icon, their name
// (`PersonName` for themself and the owners: renamed in place by themself; else the name of their row here) and one
// line from their row as Share shows it from the workspace (`Locate`'s `people` row, the hold the page host reads too):
// "You" on their own page, "Owner" for an owner (everyone who sees the row sees it), the group they are here through (a
// member of a group present here, for a reader who may see its members), where they come from (a place of the located
// path, named from it). Then, for themself and the owners, their groups (`PersonDetails`; both held once,
// `PersonHeld`); on their own page a row to their sign-ins (`/me`). A person `Locate` denies never reaches this view:
// its host shows "Not available".

import { Heading } from "@earendil-works/elanor-react";
import type { GroupId, WorkspaceId } from "@earendil-works/p4/v1";
import {
	PersonDetails,
	PersonIcon,
	type PersonViewProps,
	RowHeading,
	RowList,
	useLinkHref,
	useLocate,
	useMe,
	useMessages,
	useNames,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { FromLabel, PersonName } from "@earendil-works/p4/v1/web/kit";
import type { ReactNode } from "react";
import { FromLine, useFromWords } from "./from-label.tsx";
import { page } from "./page-messages.ts";
import { PersonHeld } from "./person-details.tsx";
import styles from "./thing-settings.module.css";
import titles from "./thing-title.module.css";

/** Person `person` as seen from `workspace`. */
export function PersonScreen({ workspace, person }: PersonViewProps) {
	const { t } = useMessages(page);
	const href = useLinkHref();
	const located = useLocate({ kind: "person", workspace, person });
	const me = useMe();
	const names = useNames();
	const fromWords = useFromWords();
	if (located.kind !== "ready" || located.placement !== "people") return null;
	const { row, through, path } = located;
	// Where they come from is a place of the located path: named from it, nothing more asked.
	const origin = row.from === null ? undefined : path.find((step) => step.workspace === row.from);
	const own = me?.kind === "person" && me.person === person;
	const admitted = own || (me?.kind === "person" && me.owner);
	const line: ReactNode[] = [
		...(own
			? [
					<span data-things-person-mark="you" key="you">
						{t("you")}
					</span>,
				]
			: []),
		...(row.owner
			? [
					<span data-things-person-mark="owner" key="owner">
						{t("owner")}
					</span>,
				]
			: []),
		...(through === null ? [] : [<Through group={through} key="through" workspace={workspace} />]),
		...(row.from === null
			? []
			: [
					<FromLine above key="from">
						{fromWords(origin === undefined ? undefined : names.place(origin.kind, origin.name))}
					</FromLine>,
				]),
	];
	return (
		<PersonHeld person={person}>
			<div className={styles.face} data-things-person={person}>
				<div className={styles.head} data-things-head="">
					<span className={styles.kindIcon}>
						<PersonIcon />
					</span>
					<div className={styles.headText}>
						{admitted ? (
							<PersonName person={person} />
						) : (
							<Heading className={titles.title} data-things-name="" level={2}>
								{row.name}
							</Heading>
						)}
						{line.length === 0 ? null : (
							<span className={styles.line}>
								{line.flatMap((part, at) => (at === 0 ? [part] : [" · ", part]))}
							</span>
						)}
					</div>
				</div>
				<PersonDetails person={person} />
				{own ? (
					<>
						<RowHeading>{t("account")}</RowHeading>
						<RowList>
							<ValueRow
								data={{ "data-things-person-account": "" }}
								label={t("yourSignIns")}
								href={href("/me")}
							/>
						</RowList>
					</>
				) : null}
			</div>
		</PersonHeld>
	);
}

/** The group a person is present through, named from its row here (the reader sees it: they may see its members). */
function Through({ group, workspace }: { readonly group: GroupId; readonly workspace: WorkspaceId }) {
	const { t } = useMessages(page);
	const located = useLocate({ kind: "group", workspace, group });
	if (located.kind !== "ready" || located.placement !== "people") return null;
	return <span data-things-person-through={group}>{t("throughGroup", located.row.name)}</span>;
}
