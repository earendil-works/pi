// `Share { workspace, thing? }` (target §11, §14, §18): the parties with a role at a workspace, or on one thing there,
// from `usePeople` (`ShareList`, whole and live), owners first, then by name, unnamed agents last (`shareOrder`). Each
// row: its name (a person's or group's opening their page through the view host where that page admits the reader:
// a party present at the workspace; else, and for an agent, text, "an agent" when the reader may not name it), its role,
// where its deciding row sits ("set here", "from P": a row from above is greyed, and changing it writes a row here),
// "Owner" on an owner's locked row, and Why?. A Share holder (`useShareTicks`) gets a role menu per row but the owners',
// Add people, Invite link, the open links with Revoke, and on a workspace the Private switch. A table on a wide
// viewport, a card per party on a phone (48 px targets, the role menu a sheet there); refusals in words. The rows aren't
// memoized: a place's people are few and the list comes whole.

import { Button, Card, Chip, Stack, Table } from "@earendil-works/elanor-react";
import type { Context, Party, PartyKey, ShareRow, ThingId, WorkspaceId } from "@earendil-works/p4/v1";
import {
	AddIcon,
	FromLabel,
	Invite,
	useAction,
	useLocate,
	useMessages,
	useMessageText,
	useNarrowViewport,
	usePeople,
	useViewHost,
} from "@earendil-works/p4/v1/web";
import { useMemo, useState } from "react";
import { ActionError } from "./action-error.tsx";
import { AddPeople } from "./add-people.tsx";
import { LinksList } from "./links-list.tsx";
import { page, RUNG_WORD } from "./page-messages.ts";
import styles from "./page-parts.module.css";
import { usePartyLabel } from "./party-label.ts";
import { PrivateSwitch } from "./private-switch.tsx";
import { type RoleChoice, RoleMenu, roleText } from "./role-menu.tsx";
import { shareOrder } from "./share-order.ts";
import { type PluginRoles, type ShareTicks, usePluginRoles, useShareTicks } from "./share-ticks.ts";
import { Why } from "./share-why.tsx";

/** Share of `workspace`, or of `thing` there (see the file's head). */
export function Share({ workspace, thing }: { readonly workspace: WorkspaceId; readonly thing?: ThingId }) {
	const { t } = useMessages(page);
	const narrow = useNarrowViewport();
	// The place's people (one hold with the list itself on a workspace's Share): whose pages open from here.
	const place = usePeople(workspace);
	const people = usePeople(workspace, thing === undefined ? {} : { thing });
	const share = useShareTicks(workspace, thing);
	const located = useLocate(thing === undefined ? undefined : { workspace, thing });
	const kind =
		located.kind === "ready" && located.placement !== "people" && located.placement !== "workspace"
			? located.row.kind
			: undefined;
	const rows = people.kind === "ready" ? people.rows : undefined;
	// Plugin roles' labels: for a Share holder's menus, or a row that names one.
	const roles = usePluginRoles(
		share !== undefined || rows?.some((row) => row.extras.length > 0) === true ? { workspace, kind } : undefined,
	);
	const action = useAction();
	const [open, setOpen] = useState<"add" | "invite" | undefined>(undefined);
	const sorted = useMemo(() => (rows === undefined ? undefined : [...rows].sort(shareOrder)), [rows]);
	const placeRows = place.kind === "ready" ? place.rows : undefined;
	const present = useMemo(() => new Set(placeRows?.map((row) => row.partyKey)), [placeRows]);
	const choose = (row: ShareRow, choice: RoleChoice) => {
		if (share !== undefined) action.run((ctx) => write(share, row, choice, thing, ctx));
	};
	const rowProps = { workspace, roles, onThing: thing !== undefined, share, pending: action.pending, present, choose };
	return (
		<section
			className={styles.part}
			data-narrow={narrow ? "" : undefined}
			data-things-share={thing ?? workspace}
			// Set once the list is in (the reader's Share and the links may follow it).
			data-things-share-ready={sorted === undefined ? undefined : ""}
		>
			{share === undefined ? null : (
				<div className={styles.head}>
					{thing === undefined ? <PrivateSwitch rows={sorted} share={share} workspace={workspace} /> : null}
					<Stack direction="row" gap="small">
						<Button
							className={narrow ? styles.touch : undefined}
							data-things-add-people=""
							hierarchy="secondary"
							iconStart={<AddIcon />}
							onClick={() => setOpen("add")}
						>
							{t("addPeople")}
						</Button>
						<Button
							className={narrow ? styles.touch : undefined}
							data-things-invite-open=""
							hierarchy="secondary"
							onClick={() => setOpen("invite")}
						>
							{t("inviteLinkOpen")}
						</Button>
					</Stack>
				</div>
			)}
			<ActionError failure={people.kind === "failed" ? people.error : undefined} text={action.error} />
			{sorted === undefined ? null : narrow ? (
				<Stack data-things-share-cards="" gap="small">
					{sorted.map((row) => (
						<ShareCard key={row.partyKey} row={row} {...rowProps} />
					))}
				</Stack>
			) : (
				<Table.Container>
					<Table.Root data-things-share-table="">
						<Table.Head>
							<Table.Row>
								<Table.HeaderCell>{t("colName")}</Table.HeaderCell>
								<Table.HeaderCell>{t("colRole")}</Table.HeaderCell>
								<Table.HeaderCell>{t("colFrom")}</Table.HeaderCell>
								<Table.HeaderCell>{t("why")}</Table.HeaderCell>
							</Table.Row>
						</Table.Head>
						<Table.Body>
							{sorted.map((row) => (
								<ShareTableRow key={row.partyKey} row={row} {...rowProps} />
							))}
						</Table.Body>
					</Table.Root>
				</Table.Container>
			)}
			{share === undefined ? null : (
				<LinksList present={present} share={share} thing={thing} workspace={workspace} />
			)}
			{share !== undefined && open === "add" ? (
				<AddPeople onClose={() => setOpen(undefined)} share={share} thing={thing} workspace={workspace} />
			) : null}
			{share !== undefined && open === "invite" ? (
				<Invite onClose={() => setOpen(undefined)} thing={thing} workspace={workspace} />
			) : null}
		</section>
	);
}

/** Writes a role menu's choice for `row` (on `thing` when given): a rung or a plugin role set here, the row here unset, or None. */
function write(
	share: ShareTicks,
	row: ShareRow,
	choice: RoleChoice,
	thing: ThingId | undefined,
	ctx: Context,
): Promise<unknown> {
	const on = thing === undefined ? {} : { thing };
	switch (choice.kind) {
		case "rung":
			return share.setRole({ party: row.party, role: choice.role, extras: [...row.extras], ...on }, ctx);
		case "extra": {
			const extras = row.extras.includes(choice.role)
				? row.extras.filter((each) => each !== choice.role)
				: [...row.extras, choice.role];
			return share.setRole({ party: row.party, role: row.role, extras, ...on }, ctx);
		}
		case "inherit":
			return share.unsetRole({ party: row.party, ...on }, ctx);
		case "remove":
			return share.setRole({ party: row.party, role: "none", ...on }, ctx);
	}
}

/** What every row of the list gets besides its own row. */
type RowProps = {
	readonly row: ShareRow;
	readonly workspace: WorkspaceId;
	readonly roles: PluginRoles;
	readonly onThing: boolean;
	readonly share: ShareTicks | undefined;
	readonly pending: boolean;
	/** The parties present at the workspace: those whose pages open from here. */
	readonly present: ReadonlySet<PartyKey>;
	readonly choose: (row: ShareRow, choice: RoleChoice) => void;
};

/** A party's row on a wide viewport: name, role, where it is set, Why?. */
function ShareTableRow(props: RowProps) {
	const { row } = props;
	return (
		<Table.Row
			className={row.from === null ? undefined : styles.above}
			data-things-share-above={row.from === null ? undefined : ""}
			data-things-share-row={row.partyKey}
		>
			<Table.Cell>
				<PartyName opens={props.present.has(row.partyKey)} row={row} workspace={props.workspace} />
			</Table.Cell>
			<Table.Cell>
				<RoleCell {...props} />
			</Table.Cell>
			<Table.Cell>
				<FromLabel from={row.from} />
			</Table.Cell>
			<Table.Cell>
				<Why onThing={props.onThing} roles={labelsOf(props.roles)} row={row} />
			</Table.Cell>
		</Table.Row>
	);
}

/** A party's card on a phone: the same parts stacked, 48 px targets. */
function ShareCard(props: RowProps) {
	const { row } = props;
	return (
		<Card
			className={row.from === null ? undefined : styles.above}
			data-things-share-above={row.from === null ? undefined : ""}
			data-things-share-row={row.partyKey}
		>
			<Stack gap="xSmall">
				<PartyName opens={props.present.has(row.partyKey)} row={row} workspace={props.workspace} />
				<Stack align="center" direction="row" gap="small" wrap="wrap">
					<RoleCell {...props} />
					{row.from === null ? null : <FromLabel from={row.from} />}
				</Stack>
				<Why onThing={props.onThing} roles={labelsOf(props.roles)} row={row} />
			</Stack>
		</Card>
	);
}

/** Every plugin role's label, people's and agents' (a row's role in words names any of them). */
function labelsOf(roles: PluginRoles) {
	return [...roles.people, ...roles.agents];
}

/** A row's role: the menu for a Share holder, else the role in words; an owner's locked row "Owner", no menu. */
function RoleCell({ row, roles, share, pending, onThing, choose }: RowProps) {
	const { t } = useMessages(page);
	const label = usePartyLabel();
	if (row.owner) {
		return (
			<Chip.Root data-things-share-owner="" density="compact" variant="soft">
				<Chip.Label>{t("owner")}</Chip.Label>
			</Chip.Root>
		);
	}
	if (share === undefined) return <RoleWords roles={roles} row={row} />;
	return (
		<RoleMenu
			disabled={pending}
			name={label(row.party, row.name)}
			onChoose={(choice) => choose(row, choice)}
			onThing={onThing}
			// A session's agents get the plugin roles their ticks name; people theirs.
			roles={row.party.kind === "agent" ? roles.agents : roles.people}
			row={row}
		/>
	);
}

/** A row's role in words, for a reader without Share. */
function RoleWords({ row, roles }: { readonly row: ShareRow; readonly roles: PluginRoles }) {
	const { t } = useMessages(page);
	const text = useMessageText();
	return (
		<span data-things-share-role={row.partyKey}>{roleText(row, labelsOf(roles), t(RUNG_WORD[row.role]), text)}</span>
	);
}

/**
 * A party's name: a person's or group's opens their page through the view host where it admits the reader (`opens`: the
 * party present at the workspace); else, and an agent's, text.
 */
function PartyName({
	row,
	workspace,
	opens,
}: {
	readonly row: ShareRow;
	readonly workspace: WorkspaceId;
	readonly opens: boolean;
}) {
	const label = usePartyLabel();
	const host = useViewHost();
	const narrow = useNarrowViewport();
	const name = label(row.party, row.name);
	const target = opens ? targetOf(row.party, workspace) : undefined;
	if (target === undefined) return <span data-things-share-name={row.partyKey}>{name}</span>;
	return (
		<Button
			className={narrow ? styles.touch : undefined}
			data-things-share-name={row.partyKey}
			density={narrow ? undefined : "compact"}
			hierarchy="tertiary"
			onClick={() => host.openTarget(target)}
		>
			{name}
		</Button>
	);
}

/** What a party's name opens: a person's or a group's page as seen from `workspace`; an agent's nothing. */
function targetOf(party: Party, workspace: WorkspaceId) {
	switch (party.kind) {
		case "person":
			return { kind: "person", workspace, person: party.person } as const;
		case "group":
			return { kind: "group", workspace, group: party.group } as const;
		case "agent":
			return undefined;
	}
}
