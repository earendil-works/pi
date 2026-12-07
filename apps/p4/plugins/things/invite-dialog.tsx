// `Invite { workspace, thing?, onClose }` (target §10, §18): the invite sheet, for a Share holder. The rung the link
// gives (any of the four: an Admin link may be used more than once, so the sheet says what it hands out), its target
// (this place, or one thing living or coming down here that the reader may share), its uses (one, a number, or
// unlimited), how long it is valid (an hour to 90 days, 7 days by default), an optional group (the groups an invite
// from here may join, `usePicker`'s `inviteGroup`), the inviter's note ("for Leo": the newcomer names themself), and a
// preview in words per thing of what a newcomer would see (`invitePreview`, from `useThings` and the kinds' tables on
// the page). Then the link to copy (`Workspace.invite`); its secret is only in its fragment.

import {
	Button,
	CopyButton,
	Dropdown,
	Field,
	Input,
	SegmentedControl,
	Stack,
	Text,
} from "@earendil-works/elanor-react";
import {
	type GroupId,
	type InviteUses,
	type Rung,
	type ThingId,
	type ThingListRow,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import {
	compareNames,
	SheetFrame,
	useAction,
	useHeld,
	useHeldAll,
	useMessages,
	useMessageText,
	useNames,
	usePopup,
	useThings,
	useWatch,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { useMemo, useState } from "react";
import { ActionError } from "./action-error.tsx";
import { useDialog } from "./dialog.ts";
import { invitePreview, previewTables } from "./invite-preview.ts";
import { ThingKindsView } from "./kinds-view.ts";
import { page } from "./page-messages.ts";
import styles from "./page-parts.module.css";
import { PartyPicker } from "./party-picker.tsx";
import { RUNGS } from "./rungs.ts";
import { RUNG_WORD } from "./share-order.ts";
import { Workspace } from "./workspace.ts";

/** How long an invite may be valid, the first an hour, the rest days (the wire allows a minute to 90 days). */
const VALID = [
	{ key: "hour", ms: 60 * 60 * 1000 },
	...[1, 7, 30, 90].map((days) => ({ key: String(days), ms: days * 24 * 60 * 60 * 1000 })),
] as const;

/** The default validity: 7 days. */
const SEVEN_DAYS = "7";

/** How many times the link may be used, as the sheet asks it. */
type Uses =
	| { readonly kind: "one" }
	| { readonly kind: "count"; readonly text: string }
	| { readonly kind: "unlimited" };

/** The invite sheet of `workspace`, its target `thing` there to begin with when given. */
export function Invite({
	workspace,
	thing,
	onClose,
}: {
	readonly workspace: WorkspaceId;
	readonly thing?: ThingId;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(page);
	const { sheet, open } = useDialog(onClose);
	const held = useWorkspace(workspace);
	const info = useWatch(held.kind === "ready" ? held.ref.info : undefined);
	const share = withTicks(held.kind === "ready" ? held.ref : undefined, "share");
	const targets = useTargets(workspace);
	const [note, setNote] = useState("");
	const [role, setRole] = useState<Rung>("participant");
	const [target, setTarget] = useState<ThingId | undefined>(thing);
	const [uses, setUses] = useState<Uses>({ kind: "one" });
	const [valid, setValid] = useState<string>(SEVEN_DAYS);
	const [group, setGroup] = useState<{ readonly group: GroupId; readonly label: string } | undefined>(undefined);
	// The link made, and the note it was made with.
	const [made, setMade] = useState<{ readonly url: string; readonly note: string } | undefined>(undefined);
	const action = useAction();
	if (!open) return null;
	const count = usesOf(uses);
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
						<Stack gap="xSmall">
							<Text>{t("inviteRole")}</Text>
							<SegmentedControl.Root
								onValueChange={(value) => setRole(RUNGS.find((each) => each === value[0]) ?? "participant")}
								value={[role]}
							>
								{RUNGS.map((each) => (
									<SegmentedControl.Item data-things-invite-role={each} key={each} value={each}>
										{t(RUNG_WORD[each])}
									</SegmentedControl.Item>
								))}
							</SegmentedControl.Root>
						</Stack>
						<TargetField onTarget={setTarget} target={target} targets={targets} />
						<UsesField onUses={setUses} uses={uses} />
						{role === "admin" && count !== 1 ? (
							<Text className={styles.hint} data-things-invite-admin-many="">
								{t("inviteAdminMany")}
							</Text>
						) : null}
						<ValidField onValid={setValid} valid={valid} />
						<GroupField group={group} onGroup={setGroup} workspace={workspace} />
						<Preview role={role} target={target} workspace={workspace} />
						<ActionError text={action.error} />
						<Button
							data-things-invite-go=""
							disabled={share === undefined || count === undefined || action.pending}
							onClick={() =>
								action.run(async (ctx) => {
									if (share === undefined || count === undefined) return;
									const trimmed = note.trim();
									const link = await share.invite(
										{
											...(trimmed === "" ? {} : { note: trimmed }),
											...(target === undefined ? {} : { target: { thing: target } }),
											role,
											uses: count,
											expires: VALID.find(({ key }) => key === valid)?.ms,
											...(group === undefined ? {} : { group: group.group }),
										},
										ctx,
									);
									setMade({ url: new URL(link.url, location.origin).href, note: trimmed });
								})
							}
						>
							{t("makeLink")}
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

/** The uses the sheet's choice sends (`undefined`: a number not yet a whole count of at least one). */
function usesOf(uses: Uses): InviteUses | undefined {
	switch (uses.kind) {
		case "one":
			return 1;
		case "unlimited":
			return "unlimited";
		case "count": {
			const count = Number(uses.text);
			return Number.isInteger(count) && count >= 1 ? count : undefined;
		}
	}
}

/**
 * The things an invite from `workspace` may name, by name: those living here, and those from above where the reader
 * has Share too (Admin on the thing through its place, as the write checks). Hidden ones apply to nobody: left out.
 */
function useTargets(workspace: WorkspaceId): readonly ThingListRow[] {
	const listed = useThings(workspace);
	const rows = listed.kind === "ready" ? listed.rows : undefined;
	const places = useMemo(() => {
		const above = new Set<WorkspaceId>();
		for (const row of rows ?? []) if (row.from !== null) above.add(row.from);
		return [...above].map((each) => ({ workspace: each }));
	}, [rows]);
	const refs = useHeldAll(Workspace, places);
	return useMemo(() => {
		const sharing = new Set(
			places.filter((_, i) => withTicks(refs[i], "share") !== undefined).map((p) => p.workspace),
		);
		return (rows ?? [])
			.filter((row) => !row.hidden && (row.from === null || sharing.has(row.from)))
			.sort(compareNames);
	}, [rows, places, refs]);
}

/** The link's target: this place, or one of `targets`. */
function TargetField({
	targets,
	target,
	onTarget,
}: {
	readonly targets: readonly ThingListRow[];
	readonly target: ThingId | undefined;
	readonly onTarget: (target: ThingId | undefined) => void;
}) {
	const { t } = useMessages(page);
	const names = useNames();
	const popup = usePopup();
	const items = [
		{ value: "", label: t("inviteThisPlace") },
		...targets.map((row) => ({ value: row.thing as string, label: names.thing(row.kind, row.name) })),
	];
	return (
		<Dropdown.Root
			{...popup}
			items={items}
			onValueChange={(value: string | null) => onTarget(targets.find((row) => row.thing === value)?.thing)}
			value={target ?? ""}
		>
			<Dropdown.Label>{t("inviteTarget")}</Dropdown.Label>
			<Dropdown.Trigger data-things-invite-target="">
				<Dropdown.Value />
				<Dropdown.Icon />
			</Dropdown.Trigger>
			<Dropdown.Portal>
				<Dropdown.Positioner>
					<Dropdown.Popup>
						<Dropdown.List>
							{items.map((item) => (
								<Dropdown.Item data-things-invite-target-item={item.value} key={item.value} value={item.value}>
									<Dropdown.ItemText>{item.label}</Dropdown.ItemText>
								</Dropdown.Item>
							))}
						</Dropdown.List>
					</Dropdown.Popup>
				</Dropdown.Positioner>
			</Dropdown.Portal>
		</Dropdown.Root>
	);
}

/** One use, a number of uses, or unlimited. */
function UsesField({ uses, onUses }: { readonly uses: Uses; readonly onUses: (uses: Uses) => void }) {
	const { t } = useMessages(page);
	return (
		<Stack gap="xSmall">
			<Text>{t("inviteUses")}</Text>
			<SegmentedControl.Root onValueChange={(value) => onUses(usesChoice(value[0]))} value={[uses.kind]}>
				<SegmentedControl.Item data-things-invite-uses="one" value="one">
					{t("usesOne")}
				</SegmentedControl.Item>
				<SegmentedControl.Item data-things-invite-uses="count" value="count">
					{t("usesNumber")}
				</SegmentedControl.Item>
				<SegmentedControl.Item data-things-invite-uses="unlimited" value="unlimited">
					{t("usesUnlimited")}
				</SegmentedControl.Item>
			</SegmentedControl.Root>
			{uses.kind === "count" ? (
				<Field.Root>
					<Field.Label>{t("usesCount")}</Field.Label>
					<Input
						data-things-invite-count=""
						inputMode="numeric"
						onValueChange={(text: string) => onUses({ kind: "count", text })}
						value={uses.text}
					/>
				</Field.Root>
			) : null}
		</Stack>
	);
}

/** The uses a segment picked stands for (a number starts empty: Make waits for one typed). */
function usesChoice(value: unknown): Uses {
	if (value === "count") return { kind: "count", text: "" };
	return value === "unlimited" ? { kind: "unlimited" } : { kind: "one" };
}

/** How long the link is valid: an hour to 90 days. */
function ValidField({ valid, onValid }: { readonly valid: string; readonly onValid: (valid: string) => void }) {
	const { t } = useMessages(page);
	const popup = usePopup();
	const label = (key: string) => (key === "hour" ? t("hour") : t("days", Number(key)));
	return (
		<Dropdown.Root
			{...popup}
			items={VALID.map(({ key }) => ({ value: key, label: label(key) }))}
			onValueChange={(value: string | null) => onValid(value ?? SEVEN_DAYS)}
			value={valid}
		>
			<Dropdown.Label>{t("expiresIn")}</Dropdown.Label>
			<Dropdown.Trigger data-things-invite-valid="">
				<Dropdown.Value />
				<Dropdown.Icon />
			</Dropdown.Trigger>
			<Dropdown.Portal>
				<Dropdown.Positioner>
					<Dropdown.Popup>
						<Dropdown.List>
							{VALID.map(({ key }) => (
								<Dropdown.Item data-things-invite-valid-item={key} key={key} value={key}>
									<Dropdown.ItemText>{label(key)}</Dropdown.ItemText>
								</Dropdown.Item>
							))}
						</Dropdown.List>
					</Dropdown.Popup>
				</Dropdown.Positioner>
			</Dropdown.Portal>
		</Dropdown.Root>
	);
}

/** What a newcomer given `role` by a link to `target` (or this place) would see here, per thing, in words. */
function Preview({
	workspace,
	role,
	target,
}: {
	readonly workspace: WorkspaceId;
	readonly role: Rung;
	readonly target: ThingId | undefined;
}) {
	const { t } = useMessages(page);
	const text = useMessageText();
	const names = useNames();
	const kinds = useWatch(useHeld(ThingKindsView, {})?.kinds);
	const listed = useThings(workspace);
	const rows = listed.kind === "ready" ? listed.rows : undefined;
	const tables = useMemo(() => previewTables(), []);
	const lines = useMemo(
		() =>
			kinds === undefined || rows === undefined
				? undefined
				: [...invitePreview(rows, kinds, tables, role, target)].sort((a, b) => compareNames(a.row, b.row)),
		[kinds, rows, tables, role, target],
	);
	if (lines === undefined) return null;
	return (
		<Stack data-things-invite-preview="" gap="xSmall">
			<Text>{t("previewTitle")}</Text>
			{lines.length === 0 ? <Text className={styles.hint}>{t("previewNothing")}</Text> : null}
			<ul className={styles.rows}>
				{lines.map(({ row, ticks }) => (
					<li className={styles.row} data-things-invite-preview-line={row.thing} key={row.thing}>
						{t("previewLine", names.thing(row.kind, row.name), ticks.map((tick) => text(tick.label)).join(", "))}
					</li>
				))}
			</ul>
		</Stack>
	);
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
