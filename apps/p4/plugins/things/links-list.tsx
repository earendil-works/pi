// Share's open invite links (target §10, §18), for its Share holders: `InviteLinks { workspace }` (whole and live), the
// links of a thing's Share only those to that thing; soonest to expire first. Each link: the inviter's note, the rung
// and its target, uses and used, the group it joins, its expiry (in the reader's language), who made it, and the people
// who came through it (each opening their page where it admits the reader: present at the workspace; else text).
// Revoke asks first, from the live row (people who came through it meanwhile join the question; a link gone closes it);
// with people, whether to remove them too (their role rows and the memberships the link added: `removePeople`).

import { Button, Heading, Stack, Text } from "@earendil-works/elanor-react";
import type { LinkRow, PartyKey, ThingId, WorkspaceId } from "@earendil-works/p4/v1";
import {
	SheetFrame,
	useAction,
	useInviteLinks,
	useMessages,
	useNarrowViewport,
	useViewHost,
} from "@earendil-works/p4/v1/web";
import { useEffect, useMemo, useState } from "react";
import { ActionError } from "./action-error.tsx";
import { partyKey } from "./contract.ts";
import { useDialog } from "./dialog.ts";
import { page, RUNG_WORD } from "./page-messages.ts";
import styles from "./page-parts.module.css";
import type { ShareTicks } from "./share-ticks.ts";
import { useSetterText } from "./share-why.tsx";

/** The open links of `workspace` (to `thing` only, when given), for Share holder `share`; `present`: whose pages open. */
export function LinksList({
	workspace,
	thing,
	share,
	present,
}: {
	readonly workspace: WorkspaceId;
	readonly thing: ThingId | undefined;
	readonly share: ShareTicks;
	readonly present: ReadonlySet<PartyKey>;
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
	const [revoking, setRevoking] = useState<LinkRow["invite"] | undefined>(undefined);
	if (shown === undefined) return null;
	return (
		<Stack data-things-links={workspace} gap="small">
			<Heading level={4}>{t("links")}</Heading>
			{shown.length === 0 ? <Text className={styles.hint}>{t("noLinks")}</Text> : null}
			<ul className={styles.rows}>
				{shown.map((link) => (
					<Link
						key={link.invite}
						link={link}
						onRevoke={() => setRevoking(link.invite)}
						present={present}
						workspace={workspace}
					/>
				))}
			</ul>
			{revoking === undefined ? null : (
				<RevokeConfirm
					link={shown.find((link) => link.invite === revoking)}
					onClose={() => setRevoking(undefined)}
					share={share}
				/>
			)}
		</Stack>
	);
}

/** One link's row (see the file's head). */
function Link({
	link,
	workspace,
	present,
	onRevoke,
}: {
	readonly link: LinkRow;
	readonly workspace: WorkspaceId;
	readonly present: ReadonlySet<PartyKey>;
	readonly onRevoke: () => void;
}) {
	const { t } = useMessages(page);
	const setter = useSetterText();
	const host = useViewHost();
	const narrow = useNarrowViewport();
	const touch = narrow ? styles.touch : undefined;
	const uses = link.uses === "unlimited" ? t("linkUsesUnlimited", link.used) : t("linkUses", link.used, link.uses);
	const facts = [
		t("linkFor", t(RUNG_WORD[link.role]), link.target === null ? t("linkThisPlace") : link.target.name),
		uses,
		t("linkUntil", link.expiresAt),
		...(link.group === null ? [] : [t("linkGroup", link.group.name)]),
		t("linkBy", setter(link.by)),
	];
	return (
		<li className={styles.link} data-things-link={link.invite}>
			<Stack gap="xSmall">
				<Text data-things-link-note="">{link.note === "" ? t("linkNoNote") : link.note}</Text>
				<Text className={styles.hint}>{facts.join(" · ")}</Text>
				{link.people.length === 0 ? null : (
					<Stack align="center" direction="row" gap="xSmall" wrap="wrap">
						<Text className={styles.hint}>{t("linkPeople")}</Text>
						{link.people.map(({ person, name }) =>
							present.has(partyKey({ kind: "person", person })) ? (
								<Button
									className={touch}
									data-things-link-person={person}
									density={narrow ? undefined : "compact"}
									hierarchy="tertiary"
									key={person}
									onClick={() => host.openTarget({ kind: "person", workspace, person })}
								>
									{name}
								</Button>
							) : (
								<Text data-things-link-person={person} key={person}>
									{name}
								</Text>
							),
						)}
					</Stack>
				)}
			</Stack>
			<Button className={touch} data-things-link-revoke={link.invite} hierarchy="secondary" onClick={onRevoke}>
				{t("revoke")}
			</Button>
		</li>
	);
}

/**
 * Revoke's confirm over the live `link` (`undefined` once it is gone: the confirm closes): the link stops at once; with
 * people who came through it, whether to remove them too.
 */
function RevokeConfirm({
	link,
	share,
	onClose,
}: {
	readonly link: LinkRow | undefined;
	readonly share: ShareTicks;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(page);
	const { sheet, open } = useDialog(onClose);
	const action = useAction();
	const gone = link === undefined;
	// A link revoked elsewhere, used up or expired meanwhile: nothing left to ask about.
	useEffect(() => {
		if (gone) sheet.close();
	}, [gone, sheet]);
	if (!open || link === undefined) return null;
	const revoke = (removePeople: boolean) =>
		action.run(async (ctx) => {
			await share.revokeInvite({ invite: link.invite, removePeople }, ctx);
			sheet.close();
		});
	const count = link.people.length;
	return (
		<SheetFrame onClose={sheet.close} title={t("revokeTitle", link.note === "" ? t("linkNoNote") : link.note)}>
			<Stack data-things-revoke={link.invite} gap="small">
				<Text>{t("revokeText")}</Text>
				{count === 0 ? null : <Text data-things-revoke-people={count}>{t("revokePeople", count)}</Text>}
				<ActionError text={action.error} />
				<Stack direction="row" gap="small" wrap="wrap">
					{count === 0 ? null : (
						<Button data-things-revoke-remove="" disabled={action.pending} onClick={() => revoke(true)}>
							{t("revokeAndRemove")}
						</Button>
					)}
					<Button
						data-things-revoke-only=""
						disabled={action.pending}
						hierarchy={count === 0 ? "primary" : "secondary"}
						onClick={() => revoke(false)}
					>
						{count === 0 ? t("revoke") : t("revokeOnly")}
					</Button>
					<Button hierarchy="tertiary" onClick={sheet.close}>
						{t("cancel")}
					</Button>
				</Stack>
			</Stack>
		</SheetFrame>
	);
}
