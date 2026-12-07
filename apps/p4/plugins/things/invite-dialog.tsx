// `Invite` (target §10, §18): the invite dialog, in a sheet. An optional note of the inviter's ("for Leo": the newcomer
// names themself, the link's page offering the note), member or guest, one use or several, how long it is valid, and
// an optional group (only the groups an invite from here may join: the picker's `inviteGroup` list, searched); it
// answers the link to copy (`Workspace.invite`, Manage people), labelled with the note. The link's secret is only in
// its fragment. A guest link refused because Guests were taken out of here (`guestsOut`: it couldn't work) turns the
// button into "Put Guests back and make the link" (`Workspace.putGuestsBack`, then the link), with a card saying what
// that brings back.

import { Button, Card, CopyButton, Field, Input, SegmentedControl, Stack, Text } from "@earendil-works/elanor-react";
import { type GroupId, type WorkspaceId, withTicks } from "@earendil-works/p4/v1";
import { SheetFrame, useAction, useMessages, useWatch, useWorkspace } from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { ActionError } from "./action-error.tsx";
import { useDialog } from "./dialog.ts";
import { messages } from "./messages.ts";
import { page } from "./page-messages.ts";
import styles from "./page-parts.module.css";
import { PartyPicker } from "./party-picker.tsx";
import { messageOf } from "./texts.ts";

/** How long an invite may be valid, in days (the wire allows a minute to 90 days). */
const VALID_DAYS = [1, 7, 30] as const;

/** A day, in ms. */
const DAY = 24 * 60 * 60 * 1000;

/** The invite dialog of `workspace`. */
export function Invite({ workspace, onClose }: { readonly workspace: WorkspaceId; readonly onClose: () => void }) {
	const { t } = useMessages(page);
	const { sheet, open } = useDialog(onClose);
	const held = useWorkspace(workspace);
	const info = useWatch(held.kind === "ready" ? held.ref.info : undefined);
	const manage = held.kind === "ready" ? withTicks(held.ref, "managePeople") : undefined;
	const [note, setNote] = useState("");
	const [role, setRole] = useState<"member" | "guest">("member");
	const [uses, setUses] = useState<"one" | "several">("one");
	const [days, setDays] = useState<(typeof VALID_DAYS)[number]>(7);
	const [group, setGroup] = useState<{ readonly group: GroupId; readonly label: string } | undefined>(undefined);
	// The link made, and the note it was made with.
	const [made, setMade] = useState<{ readonly url: string; readonly note: string } | undefined>(undefined);
	// A guest link was refused: Guests are taken out of here.
	const [guestsOut, setGuestsOut] = useState(false);
	const action = useAction();
	if (!open) return null;
	// A guest link was refused because Guests are out: the next click puts them back first.
	const restoring = guestsOut && role === "guest";
	return (
		<SheetFrame onClose={sheet.close} title={t("inviteTitle", info?.name ?? "")}>
			<div className={styles.fields} data-things-invite={workspace}>
				{made === undefined ? (
					<>
						<Field.Root>
							<Field.Label>{t("inviteNote")}</Field.Label>
							<Input data-things-invite-note="" onValueChange={(value: string) => setNote(value)} value={note} />
							<Field.Description>{t("inviteNoteHint")}</Field.Description>
						</Field.Root>
						<SegmentedControl.Root
							// Fixed while a request runs: a guest link's refusal belongs to the guest request it answers.
							disabled={action.pending}
							onValueChange={(value) => {
								setRole(value[0] === "guest" ? "guest" : "member");
								setGuestsOut(false);
							}}
							value={[role]}
						>
							<SegmentedControl.Item data-things-invite-role="member" value="member">
								{t("member")}
							</SegmentedControl.Item>
							<SegmentedControl.Item data-things-invite-role="guest" value="guest">
								{t("guest")}
							</SegmentedControl.Item>
						</SegmentedControl.Root>
						<SegmentedControl.Root
							onValueChange={(value) => setUses(value[0] === "several" ? "several" : "one")}
							value={[uses]}
						>
							<SegmentedControl.Item data-things-invite-uses="one" value="one">
								{t("usesOne")}
							</SegmentedControl.Item>
							<SegmentedControl.Item data-things-invite-uses="several" value="several">
								{t("usesSeveral")}
							</SegmentedControl.Item>
						</SegmentedControl.Root>
						<Stack gap="xSmall">
							<Text>{t("expiresIn")}</Text>
							<SegmentedControl.Root
								onValueChange={(value) => setDays(VALID_DAYS.find((each) => String(each) === value[0]) ?? 7)}
								value={[String(days)]}
							>
								{VALID_DAYS.map((each) => (
									<SegmentedControl.Item data-things-invite-days={each} key={each} value={String(each)}>
										{t("days", each)}
									</SegmentedControl.Item>
								))}
							</SegmentedControl.Root>
						</Stack>
						<GroupField group={group} onGroup={setGroup} workspace={workspace} />
						{restoring ? (
							<Card data-things-invite-guests-out="">
								<Text>{t("guestsOutNotice")}</Text>
							</Card>
						) : null}
						<ActionError text={action.error} />
						<Button
							data-things-invite-go=""
							disabled={manage === undefined || action.pending}
							onClick={() =>
								action.run(async (ctx) => {
									if (manage === undefined) return;
									// Only a guest link's request puts Guests back; once back, the card goes.
									if (restoring) {
										await manage.putGuestsBack({}, ctx);
										setGuestsOut(false);
									}
									const trimmed = note.trim();
									const args = {
										...(trimmed === "" ? {} : { note: trimmed }),
										role,
										uses,
										expires: days * DAY,
										group: group?.group,
									};
									const link = await manage.invite(args, ctx).catch((error: unknown) => {
										if (role !== "guest" || !isGuestsOut(error)) throw error;
										setGuestsOut(true);
										return undefined;
									});
									if (link !== undefined)
										setMade({ url: new URL(link.url, location.origin).href, note: trimmed });
								})
							}
						>
							{restoring ? t("putGuestsBack") : t("makeLink")}
						</Button>
					</>
				) : (
					<Stack gap="small">
						<Text data-things-invite-for="">
							{made.note === "" ? t("inviteLink") : t("inviteLinkFor", made.note)}
						</Text>
						<Input data-things-invite-url="" readOnly value={made.url} />
						<CopyButton data-things-invite-copy="" value={made.url}>
							{t("copy")}
						</CopyButton>
					</Stack>
				)}
			</div>
		</SheetFrame>
	);
}

/** Whether `error` is a guest link's refusal because Guests are taken out of the workspace. */
function isGuestsOut(error: unknown): boolean {
	const message = messageOf(error);
	return message?.namespace === messages.namespace && message.key === "guestsOut";
}

/** The optional group: the groups an invite from here may join, searched (the picker's `inviteGroup`); one, or none. */
function GroupField({
	workspace,
	group,
	onGroup,
}: {
	readonly workspace: WorkspaceId;
	readonly group: { readonly group: GroupId; readonly label: string } | undefined;
	readonly onGroup: (group: { readonly group: GroupId; readonly label: string } | undefined) => void;
}) {
	const { t } = useMessages(page);
	return (
		<Stack data-things-invite-group="" gap="xSmall">
			<PartyPicker
				label={t("inviteGroup")}
				onPick={({ party, name }) => {
					// The inviteGroup list offers groups only.
					if (party.kind === "group") onGroup({ group: party.group, label: name });
				}}
				purpose="inviteGroup"
				workspace={workspace}
			/>
			{group === undefined ? null : (
				<Stack align="center" direction="row" gap="small">
					<Text data-things-invite-group-chosen={group.group}>{group.label}</Text>
					<Button density="compact" hierarchy="tertiary" onClick={() => onGroup(undefined)}>
						{t("noGroup")}
					</Button>
				</Stack>
			)}
		</Stack>
	);
}
