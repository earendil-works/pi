// `WhoIsHere` (target §18): the persons, groups and agent parties put in here or coming down (`useWorkspacePeople`,
// labels under the hidden-names rule; a guest gets their own row only), for a Manage people holder each from above
// with its switch (`hideParty`, the hidden ones folded), Take out for one put in here (never a session's own agent in
// its session), the workspace's default "Show people from above", Make group, Add (someone already on this Pi, through
// the picker, U69) and Invite. Paged with "More", no counts.

import {
	Button,
	Collapsible,
	Field,
	Input,
	SelectionControlAndLabel,
	Stack,
	Switch,
} from "@earendil-works/elanor-react";
import { type Context, type PartyRow, type PickerRow, withTicks } from "@earendil-works/p4/v1";
import {
	ChevronRightIcon,
	FromLabel,
	Invite,
	PersonAddIcon,
	SheetFrame,
	useAction,
	useMessages,
	usePicker,
	useWatch,
	useWorkspace,
	useWorkspacePeople,
} from "@earendil-works/p4/v1/web";
import { useRef, useState } from "react";
import { useDebounced } from "./debounced.ts";
import { useDialog } from "./dialog.ts";
import { page } from "./page-messages.ts";
import styles from "./page-parts.module.css";
import { useNarrow } from "./use-narrow.ts";

/** Who is here in `workspace`. */
export function WhoIsHere({ workspace }: { readonly workspace: string }) {
	const { t } = useMessages(page);
	const box = useRef<HTMLElement>(null);
	const narrow = useNarrow(box);
	const held = useWorkspace(workspace);
	const ws = held.kind === "ready" ? held.ref : undefined;
	const info = useWatch(ws?.info);
	const manage = ws && withTicks(ws, "managePeople");
	const people = useWorkspacePeople(workspace);
	const action = useAction();
	const [dialog, setDialog] = useState<"add" | "group" | "invite" | undefined>(undefined);
	if (people.kind !== "ready") return null;
	const row = (party: PartyRow) => (
		<li className={styles.row} data-narrow={narrow ? "" : undefined} data-things-party={party.key} key={party.key}>
			<span className={styles.name}>{party.label}</span>
			{party.from.kind === "here" ? null : <FromLabel origin={party.from} />}
			{manage === undefined ? null : party.from.kind === "here" ? (
				// A session's own agent stays in its session.
				party.party.kind === "agent" && party.party.session === workspace ? null : (
					<Button
						data-things-take-out={party.key}
						density="compact"
						hierarchy="tertiary"
						onClick={() => action.run((ctx) => manage.takeOut({ party: party.party }, ctx))}
					>
						{t("takeOut")}
					</Button>
				)
			) : (
				<Switch.Root
					aria-label={t("shownHere")}
					checked={!party.hidden}
					data-things-hide-party={party.key}
					onCheckedChange={(shown) => action.run((ctx) => manage.hideParty({ party: party.party, shown }, ctx))}
				>
					<Switch.Thumb />
				</Switch.Root>
			)}
		</li>
	);
	const shown = people.rows.filter((party) => !party.hidden);
	const hidden = people.rows.filter((party) => party.hidden);
	return (
		<section
			className={styles.part}
			data-narrow={narrow ? "" : undefined}
			data-things-who-is-here={workspace}
			ref={box}
		>
			{manage === undefined ? null : (
				<div className={styles.head}>
					{info === undefined ? (
						<span />
					) : (
						<SelectionControlAndLabel
							control={
								<Switch.Root
									checked={info.showsPeople}
									data-things-shows-people=""
									onCheckedChange={(shown) => action.run((ctx) => manage.setShowsPeople({ shown }, ctx))}
								>
									<Switch.Thumb />
								</Switch.Root>
							}
						>
							{t("showsPeople")}
						</SelectionControlAndLabel>
					)}
					<Stack direction="row" gap="small" wrap="wrap">
						<Button
							data-things-add-person=""
							hierarchy="secondary"
							iconStart={<PersonAddIcon />}
							onClick={() => setDialog("add")}
						>
							{t("addPerson")}
						</Button>
						<Button data-things-make-group="" hierarchy="secondary" onClick={() => setDialog("group")}>
							{t("makeGroup")}
						</Button>
						<Button data-things-invite-open="" hierarchy="secondary" onClick={() => setDialog("invite")}>
							{t("invite")}
						</Button>
					</Stack>
				</div>
			)}
			{action.error === undefined ? null : (
				<p className={styles.error} data-things-error="">
					{t("failed", action.error)}
				</p>
			)}
			{people.rows.length === 0 ? <p className={styles.faded}>{t("nobodyHere")}</p> : null}
			<ul className={styles.rows}>{shown.map(row)}</ul>
			{hidden.length === 0 ? null : (
				<Collapsible.Root>
					<Collapsible.Trigger className={styles.fold} data-things-hidden-fold={"people"}>
						<ChevronRightIcon />
						{t("hidden")}
					</Collapsible.Trigger>
					<Collapsible.Panel>
						<ul className={styles.rows}>{hidden.map(row)}</ul>
					</Collapsible.Panel>
				</Collapsible.Root>
			)}
			{people.moreAfter ? (
				<Button
					data-things-more="people"
					density="compact"
					hierarchy="tertiary"
					onClick={() => action.run((ctx) => people.more(ctx))}
				>
					{t("more")}
				</Button>
			) : null}
			{manage !== undefined && dialog === "add" ? (
				<AddPerson
					onClose={() => setDialog(undefined)}
					onPick={(party, ctx) => manage.putIn({ party: party.party }, ctx)}
					workspace={workspace}
				/>
			) : null}
			{manage !== undefined && dialog === "invite" ? (
				<Invite onClose={() => setDialog(undefined)} workspace={workspace} />
			) : null}
			{manage !== undefined && dialog === "group" ? (
				<MakeGroup onClose={() => setDialog(undefined)} onMake={(name, ctx) => manage.makeGroup({ name }, ctx)} />
			) : null}
		</section>
	);
}

/** The Add sheet (U69): the picker searched and paged; a choice is put in, and the sheet ends with `finish`. */
function AddPerson({
	workspace,
	onPick,
	onClose,
}: {
	readonly workspace: string;
	readonly onPick: (party: PickerRow, ctx: Context) => Promise<unknown>;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(page);
	const { sheet, open } = useDialog(onClose);
	const [query, setQuery] = useState("");
	const picker = usePicker(workspace, { query: useDebounced(query), purpose: "party" });
	const action = useAction();
	if (!open) return null;
	return (
		<SheetFrame onClose={sheet.close} title={t("addPerson")}>
			<div className={styles.fields} data-things-add-person-sheet="">
				<Field.Root>
					<Field.Label>{t("search")}</Field.Label>
					<Input data-things-picker-query="" onValueChange={(value: string) => setQuery(value)} value={query} />
				</Field.Root>
				{action.error === undefined ? null : (
					<p className={styles.error} data-things-error="">
						{t("failed", action.error)}
					</p>
				)}
				{picker.kind !== "ready" ? null : (
					<ul className={styles.rows}>
						{picker.rows.map((row) => (
							<li className={styles.row} key={row.key}>
								<Button
									data-things-pick={row.key}
									hierarchy="tertiary"
									onClick={() =>
										action.run(async (ctx) => {
											await onPick(row, ctx);
											sheet.finish(() => {});
										})
									}
								>
									{row.label}
								</Button>
							</li>
						))}
					</ul>
				)}
				{picker.kind === "ready" && picker.moreAfter ? (
					<Button density="compact" hierarchy="tertiary" onClick={() => action.run((ctx) => picker.more(ctx))}>
						{t("more")}
					</Button>
				) : null}
			</div>
		</SheetFrame>
	);
}

/** The Make group sheet: a name, then the group (managed here, put in here). */
function MakeGroup({
	onMake,
	onClose,
}: {
	readonly onMake: (name: string, ctx: Context) => Promise<unknown>;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(page);
	const { sheet, open } = useDialog(onClose);
	const [name, setName] = useState("");
	const action = useAction();
	if (!open) return null;
	return (
		<SheetFrame onClose={sheet.close} title={t("makeGroup")}>
			<div className={styles.fields} data-things-make-group-sheet="">
				<Field.Root>
					<Field.Label>{t("groupName")}</Field.Label>
					<Input data-things-group-name="" onValueChange={(value: string) => setName(value)} value={name} />
				</Field.Root>
				{action.error === undefined ? null : (
					<p className={styles.error} data-things-error="">
						{t("failed", action.error)}
					</p>
				)}
				<Stack direction="row" gap="small">
					<Button
						data-things-make-group-save=""
						disabled={name.trim() === "" || action.pending}
						onClick={() =>
							action.run(async (ctx) => {
								await onMake(name.trim(), ctx);
								sheet.finish(() => {});
							})
						}
					>
						{t("makeGroup")}
					</Button>
					<Button hierarchy="secondary" onClick={sheet.close}>
						{t("cancel")}
					</Button>
				</Stack>
			</div>
		</SheetFrame>
	);
}
