// The person page (target §10, §21): the things plugin's view of persons, `@earendil-works/p4-things.person`, on a
// person's address (`/w/<path>/p/<person>`) and in a host's tab. Its header is the person's row as Who is here shows it
// from the workspace (`Locate`'s `people` row, the hold the page host reads too): their name, where they come from, the
// group they are here through (a member of a group present here, for a reader who may see its members), "Owner" for an
// owner (everyone who sees the row sees it), "Hidden here" for a Manage people holder, "You" on their own page. Then,
// for themself and the owners, `PersonDetails`; on their own page a way to their sign-ins (`/me`). A person `Locate`
// denies never reaches this view: its host shows "Not available".

import { ButtonLink, Chip, Heading, PageHeader } from "@earendil-works/elanor-react";
import type { GroupId, WorkspaceId } from "@earendil-works/p4/v1";
import {
	FromLabel,
	followLink,
	PersonDetails,
	type PersonViewProps,
	useLinkHref,
	useLocate,
	useMe,
	useMessages,
} from "@earendil-works/p4/v1/web";
import { page } from "./page-messages.ts";
import styles from "./people-pages.module.css";

/** Person `person` as seen from `workspace`. */
export function PersonView({ workspace, person }: PersonViewProps) {
	const { t } = useMessages(page);
	const located = useLocate({ workspace, person });
	const me = useMe();
	const href = useLinkHref();
	if (located.kind !== "ready" || located.placement !== "people") return null;
	const { row, through } = located;
	const own = me?.kind === "person" && me.person === person;
	return (
		<div className={styles.page} data-things-person={person}>
			<PageHeader.Root>
				<Heading level={1} size={3}>
					<span className={styles.title}>
						{row.name}
						{own ? <Mark marker="you" text={t("you")} /> : null}
						{row.owner ? <Mark marker="owner" text={t("owner")} /> : null}
						{row.hidden ? <Mark marker="hidden" text={t("hiddenHere")} /> : null}
					</span>
				</Heading>
				{row.from === null && through === null ? null : (
					<PageHeader.Description>
						<span className={styles.line}>
							{through === null ? null : <Through group={through} workspace={workspace} />}
							{row.from === null ? null : <FromLabel from={row.from} />}
						</span>
					</PageHeader.Description>
				)}
			</PageHeader.Root>
			<PersonDetails person={person} />
			{own ? (
				<div>
					<ButtonLink
						data-things-person-account=""
						hierarchy="secondary"
						href={href("/me")}
						// A plain pick through the page's history; Ctrl, Cmd, Shift, Alt or the middle button the browser's.
						onClick={(event) => followLink(event, "/me")}
					>
						{t("account")}
					</ButtonLink>
				</div>
			) : null}
		</div>
	);
}

/** The group a person is present through, named from its row here (the reader sees it: they may see its members). */
function Through({ group, workspace }: { readonly group: GroupId; readonly workspace: WorkspaceId }) {
	const { t } = useMessages(page);
	const located = useLocate({ workspace, group });
	if (located.kind !== "ready" || located.placement !== "people") return null;
	return <span data-things-person-through={group}>{t("throughGroup", located.row.name)}</span>;
}

/** A chip beside the name. */
function Mark({ marker, text }: { readonly marker: string; readonly text: string }) {
	return (
		<Chip.Root data-things-person-mark={marker} density="compact" variant="soft">
			<Chip.Label>{text}</Chip.Label>
		</Chip.Root>
	);
}
