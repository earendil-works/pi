// Share's open invite links as rows (target §10, §18, §20), for its Share holders: `InviteLinks { workspace }` (whole and
// live; a thing's Share only the links to that thing), soonest to expire first, under "Open invite links", nothing
// while there are none. A row: the inviter's note (else the thing it points at, else "Invite link"), and under it its
// role, uses and expiry ("Participant · 1 of 1 · expires in 6 days"); pressing it opens its sheet (`LinkSheet`, the
// row's sheet of the one rule): where it points, the role, uses, expiry, who made it, the group it joins, the people
// who came through it (each opening their page where it admits the reader, `opens`), a line saying the link itself
// was shown once, when it was made (the server keeps only its secret's hash), and Revoke… last. Revoke asks first
// (`RevokeConfirm`, from the live row: people who came through it meanwhile join the question; a link gone closes it),
// with people whether to remove them too (their role rows and the memberships the link added: `removePeople`).

import { Button, Checkbox, Modal, SelectionControlAndLabel } from "@earendil-works/elanor-react";
import type { LinkRow, ThingId, WorkspaceId } from "@earendil-works/p4/v1";
import {
	ActionRow,
	GroupIcon,
	LinkIcon,
	PersonIcon,
	RowHeading,
	RowList,
	useAction,
	useInviteLinks,
	useMessages,
	useViewHost,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { useEffect, useMemo, useState } from "react";
import { ActionError } from "./action-error.tsx";
import styles from "./link-rows.module.css";
import { page, RUNG_WORD } from "./page-messages.ts";
import { RowSheet } from "./row-sheet.tsx";
import type { ShareTicks } from "./share-ticks.ts";
import { useSetterText } from "./share-why.tsx";

/** The open links of `workspace` (to `thing` only, when given), for Share holder `share`, as rows. */
export function LinkRows({
	workspace,
	thing,
	share,
}: {
	readonly workspace: WorkspaceId;
	readonly thing: ThingId | undefined;
	readonly share: ShareTicks;
}) {
	const { t } = useMessages(page);
	const links = useInviteLinks(workspace);
	const rows = links.kind === "ready" ? links.rows : undefined;
	const shown = useMemo(
		() =>
			rows
				?.filter((row) => thing === undefined || row.target?.thing === thing)
				.sort((a, b) => a.expiresAt - b.expiresAt || a.invite.localeCompare(b.invite)),
		[rows, thing],
	);
	// The link whose sheet is open, by its id (its row read live from the list).
	const [open, setOpen] = useState<LinkRow["invite"] | undefined>(undefined);
	if (shown === undefined || shown.length === 0) return null;
	const link = shown.find((row) => row.invite === open);
	return (
		<>
			<RowHeading>{t("openLinks")}</RowHeading>
			<RowList data={{ "data-things-links": workspace }}>
				{shown.map((row) => (
					<LinkRowView key={row.invite} link={row} onOpen={() => setOpen(row.invite)} />
				))}
			</RowList>
			{open === undefined ? null : (
				<LinkSheet link={link} onClose={() => setOpen(undefined)} share={share} workspace={workspace} />
			)}
		</>
	);
}

/** A link's name: the inviter's note, else the thing it points at, else "Invite link". */
export function useLinkName(): (link: LinkRow) => string {
	const { t } = useMessages(page);
	return (link) => (link.note !== "" ? link.note : link.target !== null ? link.target.name : t("inviteLinkOpen"));
}

/** A link's role, uses and expiry in a few words: "Participant · 1 of 1 · expires in 6 days". */
export function useLinkLine(): (link: LinkRow) => string {
	const { t } = useMessages(page);
	// When it expires, from now: in hours within a day, "tomorrow", in days within a week, else its date.
	const expiry = (at: number, now: number) => {
		const hours = Math.ceil((at - now) / HOUR);
		if (hours < 24) return t("linkExpiresHours", Math.max(1, hours));
		const days = Math.round((at - now) / DAY);
		if (days <= 1) return t("linkExpiresTomorrow");
		if (days <= 7) return t("linkExpiresDays", days);
		return t("linkExpiresOn", at);
	};
	return (link) =>
		[
			t(RUNG_WORD[link.role]),
			link.uses === "unlimited" ? t("linkUnlimited") : t("linkUsed", link.used, link.uses),
			expiry(link.expiresAt, Date.now()),
		].join(" · ");
}

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/** One link's row: its name, its line under it; pressing it opens its sheet. */
export function LinkRowView({ link, onOpen }: { readonly link: LinkRow; readonly onOpen: () => void }) {
	const name = useLinkName();
	const line = useLinkLine();
	return (
		<ValueRow
			data={{ "data-things-link": link.invite }}
			Icon={LinkIcon}
			label={
				<span className={styles.lines}>
					<span className={styles.name} data-things-link-note="">
						{name(link)}
					</span>
					<span className={styles.line}>{line(link)}</span>
				</span>
			}
			onChoose={onOpen}
		/>
	);
}

/**
 * A link's sheet over the live `link` (`undefined` once it is gone: revoked elsewhere, used up or expired; the sheet
 * closes), for Share holder `share` of `workspace`, where the link was made (see the file's head).
 */
export function LinkSheet({
	link,
	workspace,
	share,
	onClose,
}: {
	readonly link: LinkRow | undefined;
	readonly workspace: WorkspaceId;
	readonly share: ShareTicks | undefined;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(page);
	const setter = useSetterText();
	const host = useViewHost();
	const name = useLinkName();
	const [revoking, setRevoking] = useState(false);
	// The row's last value: the sheet closes itself once the link is gone, drawing it meanwhile.
	const [last, setLast] = useState(link);
	if (link !== undefined && link !== last) setLast(link);
	const shown = link ?? last;
	if (shown === undefined) return null;
	return (
		<RowSheet
			data={{ "data-things-link-sheet": shown.invite }}
			Icon={LinkIcon}
			line={t("linkSheetLine", shown.target === null ? t("linkThisPlace") : shown.target.name)}
			note={t("linkShownOnce")}
			onClose={onClose}
			title={name(shown)}
		>
			{(close) => (
				<>
					<GoneCloses close={close} gone={link === undefined} />
					<RowList>
						<ValueRow
							label={t("linkPointsTo")}
							value={shown.target === null ? t("linkThisPlace") : shown.target.name}
						/>
						<ValueRow label={t("inviteRole")} value={t(RUNG_WORD[shown.role])} />
						<ValueRow
							label={t("inviteUses")}
							value={
								shown.uses === "unlimited"
									? t("linkUsedUnlimited", shown.used)
									: t("linkUsed", shown.used, shown.uses)
							}
						/>
						<ValueRow label={t("linkExpires")} value={t("linkExpiresAt", shown.expiresAt)} />
						<ValueRow label={t("linkMadeBy")} value={setter(shown.by)} />
						{shown.group === null ? null : (
							<ValueRow Icon={GroupIcon} label={t("linkJoins")} value={shown.group.name} />
						)}
					</RowList>
					{shown.people.length === 0 ? null : (
						<>
							<RowHeading>{t("linkCame")}</RowHeading>
							<RowList data={{ "data-things-link-people": String(shown.people.length) }}>
								{shown.people.map(({ person, name: named, opens }) => (
									<ValueRow
										data={{ "data-things-link-person": person }}
										Icon={PersonIcon}
										key={person}
										label={named}
										onChoose={
											opens ? () => host.openTarget({ kind: "person", workspace, person }) : undefined
										}
									/>
								))}
							</RowList>
						</>
					)}
					{share === undefined ? null : (
						<RowList>
							<ActionRow
								danger
								data={{ "data-things-link-revoke": shown.invite }}
								label={t("revokeOpen")}
								onChoose={() => setRevoking(true)}
							/>
						</RowList>
					)}
					{revoking && share !== undefined && link !== undefined ? (
						<RevokeConfirm
							link={link}
							name={name(link)}
							onClose={() => setRevoking(false)}
							onDone={close}
							share={share}
						/>
					) : null}
				</>
			)}
		</RowSheet>
	);
}

/** Closes the sheet once its link is gone (an effect: the sheet's close is a history step). */
function GoneCloses({ gone, close }: { readonly gone: boolean; readonly close: () => void }) {
	useEffect(() => {
		if (gone) close();
	}, [gone, close]);
	return null;
}

/**
 * Revoke's question over the live `link`, centred: the link stops at once; with people who came through it, whether
 * to remove them too (ticked by default): the role and the group membership the link gave them go.
 */
function RevokeConfirm({
	link,
	name,
	share,
	onClose,
	onDone,
}: {
	readonly link: LinkRow;
	readonly name: string;
	readonly share: ShareTicks;
	readonly onClose: () => void;
	/** Revoked: the link's sheet closes too. */
	readonly onDone: () => void;
}) {
	const { t } = useMessages(page);
	const action = useAction();
	const [remove, setRemove] = useState(true);
	const count = link.people.length;
	const names = link.people.map((person) => person.name);
	return (
		<Modal.Root
			onOpenChange={(opened) => {
				if (!opened) onClose();
			}}
			open
		>
			<Modal.Portal>
				<Modal.Backdrop />
				<Modal.Viewport>
					<Modal.Popup className={styles.confirm} data-things-revoke={link.invite}>
						<Modal.Title>{t("revokeTitle", name)}</Modal.Title>
						<Modal.Description>{t("revokeText")}</Modal.Description>
						{count === 0 ? null : (
							<div className={styles.remove}>
								<SelectionControlAndLabel
									control={
										<Checkbox.Root
											checked={remove}
											data-things-revoke-people={count}
											onCheckedChange={(on: boolean) => setRemove(on)}
										>
											<Checkbox.Indicator />
										</Checkbox.Root>
									}
								>
									{t("revokePeople", count)}
								</SelectionControlAndLabel>
								<p className={styles.line}>
									{t(
										link.group === null ? "revokePeopleLine" : "revokePeopleGroupLine",
										names.join(t("and")),
										link.group?.name ?? "",
									)}
								</p>
							</div>
						)}
						<ActionError text={action.error} />
						<Modal.Actions>
							<Button data-things-revoke-cancel="" hierarchy="secondary" onClick={onClose}>
								{t("cancel")}
							</Button>
							<Button
								data-things-revoke-go=""
								disabled={action.pending}
								onClick={() =>
									action.run(async (ctx) => {
										await share.revokeInvite({ invite: link.invite, removePeople: count > 0 && remove }, ctx);
										onClose();
										onDone();
									})
								}
								semantic="negative"
							>
								{t("revoke")}
							</Button>
						</Modal.Actions>
					</Modal.Popup>
				</Modal.Viewport>
			</Modal.Portal>
		</Modal.Root>
	);
}
