// `PersonDetails` (target §10, §18; the token is `/v1/web`'s): a person's details as they and the owners see them, on
// the person page and on `/me`. For the person themself, their name with Rename (`renamePerson`, given by the tick
// `rename`); an "Owner" chip for an owner; their groups, one row per group (its rows joined by id), each with who
// manages it and how they came in. It holds `Person` only for the person themself or an owner (`useMe`), whom it
// admits, and draws nothing for anyone else.

import { Button, Chip, Field, Heading, Input, Stack, Table } from "@earendil-works/elanor-react";
import { type Context, type Reference, withTicks } from "@earendil-works/p4/v1";
import { useAction, useMe, useMessages, usePerson, useWatch } from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { ActionError } from "./action-error.tsx";
import { page } from "./page-messages.ts";
import styles from "./page-parts.module.css";
import { type Joined, joinedById, useManagerText, useSourcesText } from "./people-lines.ts";
import type { Person, PersonGroup } from "./person.ts";

/** Person `person`'s details, for themself and the owners. */
export function PersonDetails({ person }: { readonly person: string }) {
	const me = useMe();
	const admitted = me?.kind === "person" && (me.id === person || me.owner);
	const ref = usePerson(admitted ? person : undefined);
	return ref === undefined ? null : <Details person={ref} />;
}

/** The details of the held person `person`. */
function Details({ person }: { readonly person: Reference<typeof Person> }) {
	const { t } = useMessages(page);
	const info = useWatch(person.info);
	const groups = useWatch(person.groups);
	const rename = withTicks(person, "rename");
	if (info === undefined) return null;
	return (
		<Stack data-things-person-details={info.id} gap="medium">
			{rename === undefined ? null : (
				<Rename name={info.name} onRename={(name, ctx) => rename.renamePerson({ name }, ctx)} />
			)}
			{info.owner ? (
				<Chip.Root data-things-owner="" density="compact" variant="soft">
					<Chip.Label>{t("owner")}</Chip.Label>
				</Chip.Root>
			) : null}
			<section className={styles.part} data-things-person-groups="">
				<Heading level={2} size={5}>
					{t("groups")}
				</Heading>
				{groups === undefined ? null : groups.rows.length === 0 ? (
					<p className={styles.faded}>{t("noGroups")}</p>
				) : (
					<Table.Container>
						<Table.Root>
							<Table.Body>
								{joinedById(groups.rows).map((joined) => (
									<GroupRow joined={joined} key={joined.row.id} />
								))}
							</Table.Body>
						</Table.Root>
					</Table.Container>
				)}
			</section>
		</Stack>
	);
}

/** The person's name with Rename: the Settings view's field, saved trimmed (a blank or unchanged name saves nothing). */
function Rename({
	name,
	onRename,
}: {
	readonly name: string;
	readonly onRename: (name: string, ctx: Context) => Promise<unknown>;
}) {
	const { t } = useMessages(page);
	const action = useAction();
	const [draft, setDraft] = useState<string | undefined>(undefined);
	return (
		<Stack gap="xSmall">
			<Stack align="end" direction="row" gap="small" wrap="wrap">
				<Field.Root>
					<Field.Label>{t("name")}</Field.Label>
					<Input
						data-things-person-rename-input=""
						onValueChange={(value: string) => setDraft(value)}
						value={draft ?? name}
					/>
				</Field.Root>
				<Button
					data-things-person-rename=""
					disabled={draft === undefined || draft.trim() === "" || draft.trim() === name || action.pending}
					hierarchy="secondary"
					onClick={() =>
						action.run(async (ctx) => {
							await onRename((draft ?? name).trim(), ctx);
							setDraft(undefined);
						})
					}
				>
					{t("rename")}
				</Button>
			</Stack>
			<ActionError text={action.error} />
		</Stack>
	);
}

/** One of the person's groups: its name, who manages it and how they came in. */
function GroupRow({ joined }: { readonly joined: Joined<PersonGroup> }) {
	const manager = useManagerText(joined.row.managedBy);
	const sources = useSourcesText();
	return (
		<Table.Row data-things-person-group={joined.row.id}>
			<Table.Cell>
				<Table.CellPrimary>{joined.row.name}</Table.CellPrimary>
				<Table.CellSecondary>{`${manager} · ${sources(joined.sources)}`}</Table.CellSecondary>
			</Table.Cell>
		</Table.Row>
	);
}
