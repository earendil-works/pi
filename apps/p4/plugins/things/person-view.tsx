// The person page (target §10, §21): the things plugin's view of persons, `pi.things.person`.
// Its head's line is their row as Share shows it from the workspace: `Locate`'s `people` row, the hold the page host
// reads too. A person `Locate` denies never reaches this view: its host shows "Not available". On their own page their
// account's rows (`AccountRows`: Profile, Preferences, Sign-ins) open the chrome's modal route of the person's own at
// that section, over this page.

import { Heading } from "@earendil-works/elanor-react";
import type { GroupId, WorkspaceId } from "@earendil-works/p4/v1";
import {
	PersonDetails,
	PersonIcon,
	type PersonViewProps,
	RowHeading,
	useLocate,
	useMe,
	useMessages,
	useNames,
} from "@earendil-works/p4/v1/web";
import { PersonName } from "@earendil-works/p4/v1/web/kit";
import type { ReactNode } from "react";
import { AccountRows } from "./account-rows.tsx";
import { FromLine, useFromWords } from "./from-label.tsx";
import { page } from "./page-messages.ts";
import { PersonHeld } from "./person-details.tsx";
import styles from "./thing-settings.module.css";
import titles from "./thing-title.module.css";

/** Person `person` as seen from `workspace`. */
export function PersonScreen({ workspace, person, located }: PersonViewProps) {
	const { t } = useMessages(page);
	const me = useMe();
	const names = useNames();
	const fromWords = useFromWords();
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
						<AccountRows />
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
