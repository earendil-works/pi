// This Pi's overviews for its owners (target §20 "This Pi"; groups mock 7, 8): All people, everyone in the Pi with
// where they have a role and their sign-ins (`useAllPeople` joined with `PeopleSignIns` by person), a person's row
// opening their sheet (`PersonManageRows`: roles by place, groups, sign-ins, Make owner or Remove as owner, End
// sign-ins, Remove from this Pi); All groups, every group in the Pi with the place that manages it (`useAllGroups`), a
// group's row opening its page; and All invite links, every open link by the place it was made in
// (`useAllInviteLinks`), each row the same as Share's, opening the same sheet with who came through it and Revoke. Each
// a row of "This Pi", its list in a sheet (Back closes it).

import {
	compareNames,
	type PersonId,
	type PiGroupRow,
	type PiLinkRow,
	type PiPersonRow,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import type { PersonSignIns } from "@earendil-works/p4/v1/sign-in";
import {
	GroupIcon,
	LinkIcon,
	PersonIcon,
	RowHeading,
	RowList,
	RowNote,
	RowSheet,
	SheetFrame,
	useLinks,
	useMessages,
	useWorkspace,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { useAllGroups, useAllInviteLinks, useAllPeople, useDialog, usePlaceAt } from "@earendil-works/p4/v1/web/kit";
import { useMemo, useState } from "react";
import { ErrorLine } from "./error-line.tsx";
import styles from "./link-rows.module.css";
import { GoneCloses, LinkRowView, LinkSheet } from "./link-rows.tsx";
import { page, RUNG_WORD } from "./page-messages.ts";
import { usePartyMark } from "./party-label.ts";
import { pluginsNamedBy, usePeopleTexts } from "./people-lines.ts";
import { PersonManageRows, signInsOf, useSignInsByPerson } from "./person-manage.tsx";

/** "All people ›": everyone in the Pi, in a sheet. */
export function AllPeopleRow({ onOpen }: { readonly onOpen?: () => void } = {}) {
	const { t } = useMessages(page);
	const [open, setOpen] = useState(false);
	return (
		<>
			<ValueRow
				data={{ "data-things-all-people-open": "" }}
				Icon={PersonIcon}
				label={t("allPeople")}
				onChoose={onOpen ?? (() => setOpen(true))}
			/>
			{open ? <AllPeopleSheet onClose={() => setOpen(false)} /> : null}
		</>
	);
}

/** Everyone by name, each with their roles and sign-ins in a line; a row opens the person's sheet. */
function AllPeopleSheet({ onClose }: { readonly onClose: () => void }) {
	const { t } = useMessages(page);
	const { sheet, open } = useDialog(onClose);
	if (!open) return null;
	return (
		<SheetFrame onClose={sheet.close} title={t("allPeople")}>
			<AllPeople />
		</SheetFrame>
	);
}

export function AllPeople() {
	const { t } = useMessages(page);
	const listed = useAllPeople();
	const signIns = useSignInsByPerson();
	const rows = useMemo(() => (listed.kind === "ready" ? [...listed.rows].sort(compareNames) : undefined), [listed]);
	// The person whose sheet is open, by id (their row read live from the list).
	const [shown, setShown] = useState<PersonId | undefined>(undefined);
	const row = rows?.find((each) => each.person === shown);
	return (
		<>
			<RowNote>{t("allPeopleLine")}</RowNote>
			<ErrorLine text={listed.kind === "failed" ? listed.error : undefined} />
			<ErrorLine text={signIns.kind === "failed" ? signIns.error : undefined} />
			{rows !== undefined && rows.length === 0 ? <RowNote>{t("noPeopleYet")}</RowNote> : null}
			<RowList data={{ "data-things-all-people": "" }}>
				{rows?.map((each) => (
					<PersonRowView
						key={each.person}
						onOpen={() => setShown(each.person)}
						row={each}
						signIns={signInsOf(signIns, each.person)}
					/>
				))}
			</RowList>
			{shown === undefined ? null : (
				<PersonSheet
					// Gone only from a ready list: a refused one says so above and keeps the sheet.
					gone={listed.kind === "ready" && row === undefined}
					onClose={() => setShown(undefined)}
					row={row}
					signIns={row === undefined ? undefined : signInsOf(signIns, row.person)}
				/>
			)}
		</>
	);
}

/** A person's row: their name, and under it their roles ("Owner" for an owner) and sign-ins in a few words. */
function PersonRowView({
	row,
	signIns,
	onOpen,
}: {
	readonly row: PiPersonRow;
	/** `null`: none; `undefined`: not known (loading, refused). */
	readonly signIns: PersonSignIns | null | undefined;
	readonly onOpen: () => void;
}) {
	const { t } = useMessages(page);
	const placeAt = usePlaceAt();
	const first = row.firstRole;
	const roles =
		first === null
			? t("noRoles")
			: t(
					"rolesCount",
					t(
						"roleIn",
						first.role === "none" ? t("roleNone") : t(RUNG_WORD[first.role]),
						placeAt(first.workspace, first.place),
					),
					row.roleCount,
				);
	const used =
		signIns === null ? t("noSignIns") : signIns === undefined ? undefined : t("signInsCount", signIns.count);
	const Icon = usePartyMark({ kind: "person", person: row.person }, row.name);
	return (
		<ValueRow
			data={{ "data-things-all-person": row.person }}
			Icon={Icon}
			label={
				<span className={styles.lines}>
					<span className={styles.name}>{row.name}</span>
					<span className={styles.line}>
						{[row.owner ? t("owner") : roles, ...(used === undefined ? [] : [used])].join(" · ")}
					</span>
				</span>
			}
			onChoose={onOpen}
		/>
	);
}

/**
 * A person's sheet over their live row (`undefined` while the list doesn't say: drawn as last seen), closing once they
 * are `gone` (removed here or elsewhere): their rows for an owner (`PersonManageRows`).
 */
function PersonSheet({
	row,
	gone,
	signIns,
	onClose,
}: {
	readonly row: PiPersonRow | undefined;
	readonly gone: boolean;
	/** `null`: none; `undefined`: not known (loading, refused). */
	readonly signIns: PersonSignIns | null | undefined;
	readonly onClose: () => void;
}) {
	// The row's last value: the sheet closes itself once the person is gone, drawing it meanwhile.
	const [last, setLast] = useState(row);
	if (row !== undefined && row !== last) setLast(row);
	const shown = row ?? last;
	if (shown === undefined) return null;
	return <PersonSheetFrame gone={gone} onClose={onClose} shown={shown} signIns={signIns} />;
}

/** The person's sheet for their row `shown` (`gone`: their row left the list; the sheet closes). */
function PersonSheetFrame({
	shown,
	gone,
	signIns,
	onClose,
}: {
	readonly shown: PiPersonRow;
	readonly gone: boolean;
	/** `null`: none; `undefined`: not known (loading, refused). */
	readonly signIns: PersonSignIns | null | undefined;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(page);
	const Icon = usePartyMark({ kind: "person", person: shown.person }, shown.name);
	return (
		<RowSheet
			data={{ "data-things-person-sheet": shown.person }}
			Icon={Icon}
			line={
				shown.owner
					? t("personSheetLine", t("owner"))
					: signIns === null
						? t("personSheetLine", t("noSignIns"))
						: signIns === undefined
							? t("personView")
							: t("personSheetLine", t("signInsLine", signIns.count, signIns.lastUsedAt))
			}
			note={shown.owner || shown.roster !== undefined ? undefined : t("removeFromPiNote")}
			onClose={onClose}
			title={shown.name}
		>
			{({ close }) => (
				<>
					<GoneCloses close={close} gone={gone} />
					<PersonManageRows row={shown} signIns={signIns} />
				</>
			)}
		</RowSheet>
	);
}

/** "All groups ›": every group in the Pi, in a sheet. */
export function AllGroupsRow({ pi, onOpen }: { readonly pi: WorkspaceId; readonly onOpen?: () => void }) {
	const { t } = useMessages(page);
	const [open, setOpen] = useState(false);
	return (
		<>
			<ValueRow
				data={{ "data-things-all-groups-open": "" }}
				Icon={GroupIcon}
				label={t("allGroups")}
				onChoose={onOpen ?? (() => setOpen(true))}
			/>
			{open ? <AllGroupsSheet onClose={() => setOpen(false)} pi={pi} /> : null}
		</>
	);
}

/** The groups by name, each with the place that manages it; a row opens the group's page there. */
function AllGroupsSheet({ pi, onClose }: { readonly pi: WorkspaceId; readonly onClose: () => void }) {
	const { t } = useMessages(page);
	const { sheet, open } = useDialog(onClose);
	if (!open) return null;
	return (
		<SheetFrame onClose={sheet.close} title={t("allGroups")}>
			<AllGroups pi={pi} />
		</SheetFrame>
	);
}

export function AllGroups({ pi }: { readonly pi: WorkspaceId }) {
	const { t } = useMessages(page);
	const links = useLinks();
	const listed = useAllGroups();
	const placeAt = usePlaceAt();
	const rows = useMemo(
		() => (listed.kind === "ready" ? [...listed.rows].sort((a, b) => a.name.localeCompare(b.name)) : undefined),
		[listed],
	);
	const texts = usePeopleTexts(
		useMemo(
			() =>
				pluginsNamedBy(
					(rows ?? []).map(({ managedBy }) => managedBy),
					[],
				),
			[rows],
		),
	);
	const manager = (row: PiGroupRow) => {
		const { managedBy } = row;
		if (managedBy.kind === "workspace") return placeAt(managedBy.workspace, row.place);
		return managedBy.kind === "people" ? t("managedByOwnersShort") : texts.manager(managedBy, undefined);
	};
	const at = (row: PiGroupRow): WorkspaceId => (row.managedBy.kind === "workspace" ? row.managedBy.workspace : pi);
	return (
		<>
			<RowNote>{t("allGroupsLine")}</RowNote>
			<ErrorLine text={listed.kind === "failed" ? listed.error : undefined} />
			{rows !== undefined && rows.length === 0 ? <RowNote>{t("noGroupsYet")}</RowNote> : null}
			<RowList data={{ "data-things-all-groups": "" }}>
				{rows?.map((row) => (
					<ValueRow
						data={{ "data-things-all-group": row.group }}
						Icon={GroupIcon}
						key={row.group}
						label={row.name}
						href={links.href({ kind: "group", workspace: at(row), group: row.group })}
						value={manager(row)}
					/>
				))}
			</RowList>
		</>
	);
}

/** "All invite links ›": every open link in the Pi, in a sheet. */
export function AllLinksRow({ onOpen }: { readonly onOpen?: () => void } = {}) {
	const { t } = useMessages(page);
	const [open, setOpen] = useState(false);
	return (
		<>
			<ValueRow
				data={{ "data-things-all-links-open": "" }}
				Icon={LinkIcon}
				label={t("allLinks")}
				onChoose={onOpen ?? (() => setOpen(true))}
			/>
			{open ? <AllLinksSheet onClose={() => setOpen(false)} /> : null}
		</>
	);
}

/** The open links by the place they were made in (places by name), soonest to expire first in each. */
function AllLinksSheet({ onClose }: { readonly onClose: () => void }) {
	const { t } = useMessages(page);
	const { sheet, open } = useDialog(onClose);
	if (!open) return null;
	return (
		<SheetFrame onClose={sheet.close} title={t("allLinks")}>
			<AllLinks />
		</SheetFrame>
	);
}

export function AllLinks() {
	const { t } = useMessages(page);
	const listed = useAllInviteLinks();
	const rows = listed.kind === "ready" ? listed.rows : undefined;
	const placeAt = usePlaceAt();
	const places = useMemo(() => byPlace(rows ?? [], placeAt), [rows, placeAt]);
	// The link whose sheet is open, by its id (its row read live from the list).
	const [shown, setShown] = useState<PiLinkRow["invite"] | undefined>(undefined);
	const row = rows?.find((each) => each.invite === shown);
	return (
		<>
			<RowNote>{t("allLinksLine")}</RowNote>
			<ErrorLine text={listed.kind === "failed" ? listed.error : undefined} />
			{rows !== undefined && rows.length === 0 ? <RowNote>{t("noLinksYet")}</RowNote> : null}
			{places.map(({ place, workspace, links }) => (
				<div data-things-all-links-place={workspace} key={workspace}>
					<RowHeading>{place}</RowHeading>
					<RowList>
						{links.map((each) => (
							<LinkRowView key={each.invite} link={each.link} onOpen={setShown} />
						))}
					</RowList>
				</div>
			))}
			{shown === undefined ? null : (
				<PlacedLinkSheet
					// Gone only from a ready list: a refused one says so above and keeps the sheet.
					gone={listed.kind === "ready" && row === undefined}
					onClose={() => setShown(undefined)}
					row={row}
					workspace={row?.workspace}
				/>
			)}
		</>
	);
}

/** A link's sheet, Revoke through the Share of the workspace it was made in. */
function PlacedLinkSheet({
	row,
	gone,
	workspace,
	onClose,
}: {
	readonly row: PiLinkRow | undefined;
	readonly gone: boolean;
	readonly workspace: WorkspaceId | undefined;
	readonly onClose: () => void;
}) {
	// Kept once known: the row leaves the list when the link goes, the sheet then closes itself.
	const [at] = useState(workspace);
	const held = useWorkspace(at, NO_READ);
	const share = held.kind === "ready" ? held.held.can.share : undefined;
	if (at === undefined) return null;
	return <LinkSheet gone={gone} link={row?.link} onClose={onClose} share={share} workspace={at} />;
}

/** The links by place: places by name as `placeAt` names them, each place's links soonest to expire first. */
function byPlace(
	rows: readonly PiLinkRow[],
	placeAt: (workspace: WorkspaceId, name: string) => string,
): readonly { place: string; workspace: WorkspaceId; links: readonly PiLinkRow[] }[] {
	const places = new Map<WorkspaceId, { place: string; links: PiLinkRow[] }>();
	for (const row of rows) {
		const at = places.get(row.workspace) ?? { place: placeAt(row.workspace, row.place), links: [] };
		at.links.push(row);
		places.set(row.workspace, at);
	}
	return [...places.entries()]
		.map(([workspace, { place, links }]) => ({
			place,
			workspace,
			links: links.sort((a, b) => a.link.expiresAt - b.link.expiresAt || a.invite.localeCompare(b.invite)),
		}))
		.sort((a, b) => a.place.localeCompare(b.place));
}

/** A hold reading no member. */
const NO_READ = [] as const;
