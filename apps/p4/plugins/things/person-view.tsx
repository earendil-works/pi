// The person page (target §10, §21): the things plugin's view of persons, `things.person`, on a person's address
// (`/w/<path>/p/<person>`) and in a host's tab. Its header is the person's row as Who is here shows it from the
// workspace (`Locate`'s `people` row, the hold the page host reads too): their name, where they come from, "Hidden here"
// for a Manage people holder, "You" on their own page. Then, for themself and the owners, `PersonDetails`; on their own
// page a way to their sign-ins (`/me`). A person `Locate` denies never reaches this view: its host shows "Not available".

import { Button, Chip, Heading, PageHeader } from "@earendil-works/elanor-react";
import {
	FromLabel,
	navigate,
	PersonDetails,
	type PersonViewProps,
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
	if (located.kind !== "ready" || located.placement !== "people") return null;
	const { row } = located;
	const own = me?.kind === "person" && me.id === person;
	return (
		<div className={styles.page} data-things-person={person}>
			<PageHeader.Root>
				<Heading level={1} size={3}>
					<span className={styles.title}>
						{row.name}
						{own ? <Mark marker="you" text={t("you")} /> : null}
						{row.hidden ? <Mark marker="hidden" text={t("hiddenHere")} /> : null}
					</span>
				</Heading>
				{row.from === null ? null : (
					<PageHeader.Description>
						<FromLabel from={row.from} />
					</PageHeader.Description>
				)}
			</PageHeader.Root>
			<PersonDetails person={person} />
			{own ? (
				<div>
					<Button data-things-person-account="" hierarchy="secondary" onClick={() => navigate("/me")}>
						{t("account")}
					</Button>
				</div>
			) : null}
		</div>
	);
}

/** A chip beside the name. */
function Mark({ marker, text }: { readonly marker: string; readonly text: string }) {
	return (
		<Chip.Root data-things-person-mark={marker} density="compact" variant="soft">
			<Chip.Label>{text}</Chip.Label>
		</Chip.Root>
	);
}
