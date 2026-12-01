// `Invite` (target §10, §18): the invite dialog, in a sheet. Member or guest, one use or several, how long it is valid,
// and an optional group (only the groups an invite from here may join: the picker's `inviteGroup` list, searched); it
// answers the link to copy (`Workspace.invite`, Manage people). The link's secret is only in its fragment.

import { Button, CopyButton, Field, Input, SegmentedControl, Stack, Text } from "@earendil-works/elanor-react";
import { withTicks } from "@earendil-works/p4/v1";
import { SheetFrame, useAction, useMessages, usePicker, useWatch, useWorkspace } from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { useDebounced } from "./debounced.ts";
import { useDialog } from "./dialog.ts";
import { page } from "./page-messages.ts";
import styles from "./page-parts.module.css";

/** How long an invite may be valid, in days (the wire allows a minute to 90 days). */
const VALID_DAYS = [1, 7, 30] as const;

/** A day, in ms. */
const DAY = 24 * 60 * 60 * 1000;

/** The invite dialog of `workspace`. */
export function Invite({ workspace, onClose }: { readonly workspace: string; readonly onClose: () => void }) {
	const { t } = useMessages(page);
	const { sheet, open } = useDialog(onClose);
	const held = useWorkspace(workspace);
	const info = useWatch(held.kind === "ready" ? held.ref.info : undefined);
	const manage = held.kind === "ready" ? withTicks(held.ref, "managePeople") : undefined;
	const [name, setName] = useState("");
	const [role, setRole] = useState<"member" | "guest">("member");
	const [uses, setUses] = useState<"one" | "several">("one");
	const [days, setDays] = useState<(typeof VALID_DAYS)[number]>(7);
	const [group, setGroup] = useState<{ readonly group: string; readonly label: string } | undefined>(undefined);
	const [url, setUrl] = useState<string | undefined>(undefined);
	const action = useAction();
	if (!open) return null;
	return (
		<SheetFrame onClose={sheet.close} title={t("inviteTitle", info?.name ?? "")}>
			<div className={styles.fields} data-things-invite={workspace}>
				{url === undefined ? (
					<>
						<Field.Root>
							<Field.Label>{t("inviteName")}</Field.Label>
							<Input data-things-invite-name="" onValueChange={(value: string) => setName(value)} value={name} />
						</Field.Root>
						<SegmentedControl.Root
							onValueChange={(value) => setRole(value[0] === "guest" ? "guest" : "member")}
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
						{action.error === undefined ? null : (
							<p className={styles.error} data-things-error="">
								{t("failed", action.error)}
							</p>
						)}
						<Button
							data-things-invite-go=""
							disabled={manage === undefined || name.trim() === "" || action.pending}
							onClick={() =>
								action.run(async (ctx) => {
									if (manage === undefined) return;
									const made = await manage.invite(
										{ name: name.trim(), role, uses, expires: days * DAY, group: group?.group },
										ctx,
									);
									setUrl(new URL(made.url, location.origin).href);
								})
							}
						>
							{t("makeLink")}
						</Button>
					</>
				) : (
					<Stack gap="small">
						<Text>{t("inviteLink")}</Text>
						<Input data-things-invite-url="" readOnly value={url} />
						<CopyButton data-things-invite-copy="" value={url}>
							{t("copy")}
						</CopyButton>
					</Stack>
				)}
			</div>
		</SheetFrame>
	);
}

/** The optional group: the groups an invite from here may join, searched; one chosen, or none. */
function GroupField({
	workspace,
	group,
	onGroup,
}: {
	readonly workspace: string;
	readonly group: { readonly group: string; readonly label: string } | undefined;
	readonly onGroup: (group: { readonly group: string; readonly label: string } | undefined) => void;
}) {
	const { t } = useMessages(page);
	const [query, setQuery] = useState("");
	const groups = usePicker(workspace, { query: useDebounced(query), purpose: "inviteGroup" });
	const action = useAction();
	return (
		<Stack data-things-invite-group="" gap="xSmall">
			<Field.Root>
				<Field.Label>{t("inviteGroup")}</Field.Label>
				<Input data-things-invite-group-query="" onValueChange={(value: string) => setQuery(value)} value={query} />
			</Field.Root>
			{group === undefined ? null : (
				<Stack align="center" direction="row" gap="small">
					<Text data-things-invite-group-chosen={group.group}>{group.label}</Text>
					<Button density="compact" hierarchy="tertiary" onClick={() => onGroup(undefined)}>
						{t("noGroup")}
					</Button>
				</Stack>
			)}
			{groups.kind !== "ready" ? null : (
				<ul className={styles.rows}>
					{groups.rows.flatMap((row) =>
						row.party.kind !== "group"
							? []
							: [
									<li className={styles.row} key={row.key}>
										<Button
											data-things-invite-group-pick={row.key}
											density="compact"
											hierarchy="tertiary"
											onClick={() => {
												if (row.party.kind === "group")
													onGroup({ group: row.party.group, label: row.label });
											}}
										>
											{row.label}
										</Button>
									</li>,
								],
					)}
				</ul>
			)}
			{groups.kind === "ready" && groups.moreAfter ? (
				<Button density="compact" hierarchy="tertiary" onClick={() => action.run((ctx) => groups.more(ctx))}>
					{t("more")}
				</Button>
			) : null}
		</Stack>
	);
}
