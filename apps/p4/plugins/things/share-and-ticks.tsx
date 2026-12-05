// `ShareAndTicks` (target §11, §18): the Who may table of a thing (the workspace's own when `thing` is it), on
// `useWhoMay`. One line per party (Everyone here, Agents, then persons, groups and named session agents), one column
// per tick; a cell shows ✓ (given here), ✕ (withheld here), a greyed ✓ (another route gives it), empty, or locked (an
// owner's Manage ticks), its reason as a tooltip, and a click writes the first value its `next` offers (the cycle the
// server computed; nothing offered: no click). On a workspace the Make grants fold into one Make column whose
// cell reads All, Some or None and opens a popover (a sheet on a phone) with a row per `@make:*`, each interface with
// its kinds, and the other kinds, each cycling as any cell. A party is added through the picker: its line shows until
// a cell is set for it. Two layouts, `table` and `cards` (one card per party), by the viewport (cards on a phone's)
// unless `layout` names one. The warnings of target §11 are ERNDL-1250's.

import { Button, Card, Heading, Popover, Stack, Table, Tooltip } from "@earendil-works/elanor-react";
import type {
	Cell,
	CellValue,
	Column,
	Context,
	KindName,
	Line,
	MessageData,
	Party,
	PartyKey,
	ThingOrWorkspaceId,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import {
	CheckIcon,
	ChevronRightIcon,
	CloseIcon,
	PersonAddIcon,
	SheetFrame,
	useAction,
	useHeld,
	useMessages,
	useMessageText,
	useNarrowViewport,
	useRegistry,
	useSheet,
	useWatch,
	useWhoMay,
	type WhoMayParties,
} from "@earendil-works/p4/v1/web";
import { type ReactElement, type ReactNode, useState } from "react";
import { ActionError } from "./action-error.tsx";
import { NO_KIND } from "./contract.ts";
import { useDialog } from "./dialog.ts";
import { ThingKindsView } from "./kinds-view.ts";
import { page } from "./page-messages.ts";
import styles from "./page-parts.module.css";
import { usePartyLabel } from "./party-label.ts";
import { PartyPicker } from "./party-picker.tsx";
import { ThingPages, WorkspacePages } from "./thing-page.ts";

/** A line as the table draws it: the server's, or one the picker added that has no cell set yet. */
type Shown = {
	readonly party: Party;
	readonly partyKey: PartyKey;
	readonly label: string;
	readonly cells: Line["cells"];
};

/** The Who may table of `thing` in `workspace`. */
export function ShareAndTicks({
	workspace,
	thing,
	layout,
	ticks,
	parties,
}: {
	readonly workspace: WorkspaceId;
	readonly thing: ThingOrWorkspaceId;
	readonly layout?: "table" | "cards";
	readonly ticks?: readonly string[];
	readonly parties?: WhoMayParties;
}) {
	const { t } = useMessages(page);
	const text = useMessageText();
	const narrow = useNarrowViewport();
	const form = useWhoMay(workspace, thing, { ticks, parties });
	const action = useAction();
	const [added, setAdded] = useState<readonly Shown[]>([]);
	const [adding, setAdding] = useState(false);
	const partyLabel = usePartyLabel();
	if (form.kind !== "ready") return null;
	const tickColumns = form.ticks.filter((column) => column.kind === "tick");
	const makeColumns = form.ticks.filter((column) => column.kind === "make");
	const present = new Set(form.lines.map((line) => line.partyKey));
	const pending = added.filter((line) => !present.has(line.partyKey));
	// Each line labelled in the reader's words where the server sends no label (the fixed lines, an unnamed agent).
	const lines: readonly Shown[] = [...form.lines, ...pending].map((line) => ({
		...line,
		label: partyLabel(line.party, line.label),
	}));
	const cellAt = (line: Shown, tick: string): Cell | undefined =>
		line.cells[tick] ?? (present.has(line.partyKey) ? undefined : PENDING);
	const write = (party: Party, tick: string, value: CellValue) =>
		action.run((ctx: Context) => form.set(party, tick, value, ctx));
	const cellOf = (line: Shown, column: Column): ReactNode => (
		<CellButton
			cell={cellAt(line, column.name)}
			label={column.kind === "tick" ? text(column.label) : column.name}
			onWrite={(value) => write(line.party, column.name, value)}
		/>
	);
	const makeOf = (line: Shown): ReactNode =>
		makeColumns.length === 0 ? null : (
			<MakeCell
				cellAt={(tick) => cellAt(line, tick)}
				columns={makeColumns}
				line={line}
				narrow={narrow}
				onWrite={(tick, value) => write(line.party, tick, value)}
			/>
		);
	const cards = (layout ?? (narrow ? "cards" : "table")) === "cards";
	return (
		<div className={styles.part} data-things-who-may={cards ? "cards" : "table"}>
			<ActionError text={action.error} />
			{cards ? (
				<Stack gap="small">
					{lines.map((line) => (
						<Card data-things-line={line.partyKey} key={line.partyKey}>
							<Stack gap="xSmall">
								<Heading level={5}>{line.label}</Heading>
								{tickColumns.map((column) => (
									<div className={styles.row} key={column.name}>
										<span className={styles.name}>
											{column.kind === "tick" ? text(column.label) : column.name}
										</span>
										{cellOf(line, column)}
									</div>
								))}
								{makeColumns.length === 0 ? null : (
									<div className={styles.row}>
										<span className={styles.name}>{t("makeColumn")}</span>
										{makeOf(line)}
									</div>
								)}
							</Stack>
						</Card>
					))}
				</Stack>
			) : (
				<Table.Container>
					<Table.Root>
						<Table.Head>
							<Table.Row>
								<Table.HeaderCell>{t("party")}</Table.HeaderCell>
								{tickColumns.map((column) => (
									<Table.HeaderCell key={column.name}>
										{column.kind === "tick" ? text(column.label) : column.name}
									</Table.HeaderCell>
								))}
								{makeColumns.length === 0 ? null : <Table.HeaderCell>{t("makeColumn")}</Table.HeaderCell>}
							</Table.Row>
						</Table.Head>
						<Table.Body>
							{lines.map((line) => (
								<Table.Row data-things-line={line.partyKey} key={line.partyKey}>
									<Table.Cell>{line.label}</Table.Cell>
									{tickColumns.map((column) => (
										<Table.Cell data-things-cell={column.name} key={column.name}>
											{cellOf(line, column)}
										</Table.Cell>
									))}
									{makeColumns.length === 0 ? null : (
										<Table.Cell data-things-cell="@make">{makeOf(line)}</Table.Cell>
									)}
								</Table.Row>
							))}
						</Table.Body>
					</Table.Root>
				</Table.Container>
			)}
			<Stack direction="row" gap="small" wrap="wrap">
				{form.moreAfter ? (
					<Button
						data-things-more="lines"
						density="compact"
						hierarchy="tertiary"
						onClick={() => action.run((ctx) => form.more(ctx))}
					>
						{t("more")}
					</Button>
				) : null}
				<Button
					data-things-add-party=""
					hierarchy="secondary"
					iconStart={<PersonAddIcon />}
					onClick={() => setAdding(true)}
				>
					{t("addParty")}
				</Button>
			</Stack>
			{adding ? (
				<AddParty
					onClose={() => setAdding(false)}
					onPick={(party, partyKey, label) => setAdded([...added, { party, partyKey, label, cells: {} }])}
					workspace={workspace}
				/>
			) : null}
		</div>
	);
}

/**
 * The cell of a line the picker added before any cell of it is set: nothing given here, and a click gives (setting a
 * tick for a party is how its line is added, target §11); the server's answer replaces it.
 */
const PENDING: Cell = {
	local: "none",
	effective: false,
	others: false,
	look: "empty",
	next: ["given"],
	canTurn: { on: true, off: false },
};

/** One cell's control: its look, its reason as a tooltip; a click writes the first value `next` offers. */
function CellButton({
	cell,
	label,
	onWrite,
}: {
	readonly cell: Cell | undefined;
	readonly label: string;
	readonly onWrite: (value: CellValue) => void;
}) {
	const { t } = useMessages(page);
	const text = useMessageText();
	// A column whose audience doesn't cover the party has no cell for it.
	if (cell === undefined) return null;
	const next = cell.next[0];
	const button = (
		<Button
			aria-label={t(LOOKS[cell.look], label)}
			className={styles.cell}
			data-look={cell.look}
			data-things-next={next ?? ""}
			density="compact"
			disabled={next === undefined}
			hierarchy="tertiary"
			onClick={() => {
				if (next !== undefined) onWrite(next);
			}}
		>
			{glyphOf(cell.look)}
		</Button>
	);
	return cell.reason === undefined ? button : <Reason reason={cell.reason} text={text} trigger={button} />;
}

/** Each cell look's words, for its label. */
const LOOKS = {
	given: "cellGiven",
	withheld: "cellWithheld",
	inherited: "cellInherited",
	empty: "cellEmpty",
	locked: "cellLocked",
} as const;

/** A cell's look as a glyph: ✓, ✕, a greyed ✓, nothing, or a locked ✓. */
function glyphOf(look: Cell["look"]): ReactNode {
	switch (look) {
		case "given":
		case "inherited":
		case "locked":
			return <CheckIcon />;
		case "withheld":
			return <CloseIcon />;
		case "empty":
			return null;
	}
}

/** `trigger` with `reason` as its tooltip. */
function Reason({
	reason,
	text,
	trigger,
}: {
	readonly reason: MessageData;
	readonly text: (message: MessageData) => string;
	readonly trigger: ReactElement;
}) {
	return (
		<Tooltip.Root>
			<Tooltip.Trigger delay={300} render={trigger} />
			<Tooltip.Portal>
				<Tooltip.Positioner side="top">
					<Tooltip.Popup>{text(reason)}</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
}

/**
 * A line's one Make cell: All (`@make:*` in effect), Some (any other Make grant in effect) or None; it opens the
 * Make grants, each a cell: in a popover on a wide viewport, in a sheet on a phone's. One opened stays a sheet until it
 * closes while this cell stays mounted (cards a caller chose), also when the viewport widens; where the cards turn into
 * the table, the cell unmounts and takes its sheet with it.
 */
function MakeCell({
	line,
	columns,
	cellAt,
	narrow,
	onWrite,
}: {
	readonly line: Shown;
	readonly cellAt: (tick: string) => Cell | undefined;
	readonly columns: readonly Column[];
	readonly narrow: boolean;
	readonly onWrite: (tick: string, value: CellValue) => void;
}) {
	const { t } = useMessages(page);
	const sheet = useSheet();
	const any = columns.find((column) => column.kind === "make" && column.makes === NO_KIND);
	const all = any !== undefined && cellAt(any.name)?.effective === true;
	const some = columns.some((column) => cellAt(column.name)?.effective === true);
	const summary = all ? t("makeAll") : some ? t("makeSome") : t("makeNone");
	const grants = <MakeGrants cellAt={cellAt} columns={columns} onWrite={onWrite} />;
	// An open sheet stays a sheet across a rotation: its entry is in the history, so Back must find it shown.
	if (narrow || sheet.isOpen(MAKE_SHEET))
		return (
			<>
				<Button
					data-things-make={line.partyKey}
					density="compact"
					hierarchy="secondary"
					iconEnd={<ChevronRightIcon />}
					onClick={() => sheet.open(MAKE_SHEET)}
				>
					{summary}
				</Button>
				{sheet.isOpen(MAKE_SHEET) ? (
					<SheetFrame onClose={sheet.close} title={t("makeFor", line.label)}>
						{grants}
					</SheetFrame>
				) : null}
			</>
		);
	return (
		<Popover.Root>
			<Popover.Trigger
				data-things-make={line.partyKey}
				render={<Button density="compact" hierarchy="secondary" iconEnd={<ChevronRightIcon />} />}
			>
				{summary}
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Positioner align="start" sideOffset={4}>
					<Popover.Popup data-things-make-grants={line.partyKey}>
						<Popover.Title>{t("makeFor", line.label)}</Popover.Title>
						{grants}
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

/** The Make cell's sheet id. */
const MAKE_SHEET = "make";

/**
 * A line's Make grants, each a cell: `@make:*` first, then each interface's grant with the kinds implementing it
 * under it, then the other kinds' (thing kinds and workspace kinds), each named by its title.
 */
function MakeGrants({
	cellAt,
	columns,
	onWrite,
}: {
	readonly cellAt: (tick: string) => Cell | undefined;
	readonly columns: readonly Column[];
	readonly onWrite: (tick: string, value: CellValue) => void;
}) {
	const { t } = useMessages(page);
	const text = useMessageText();
	const view = useHeld(ThingKindsView, {});
	const kinds = useWatch(view?.kinds);
	const interfaces = useWatch(view?.interfaces);
	const things = useRegistry(ThingPages);
	const workspaces = useRegistry(WorkspacePages);
	const titleOf = (kind: KindName): string => {
		const title = things?.get(kind)?.value.title ?? workspaces?.get(kind)?.value.title;
		return kind === NO_KIND ? t("makeAnything") : title === undefined ? kind : text(title);
	};
	const make = columns.filter((column): column is Extract<Column, { kind: "make" }> => column.kind === "make");
	const faces = make.filter((column) => interfaces?.[column.makes] !== undefined);
	const under = (face: string) => make.filter((column) => kinds?.[column.makes]?.implements === face);
	const placed = new Set([...faces, ...faces.flatMap((face) => under(face.makes))].map((column) => column.name));
	const rest = make.filter((column) => column.makes !== NO_KIND && !placed.has(column.name));
	const row = (column: Extract<Column, { kind: "make" }>, nested: boolean) => (
		<div className={styles.row} data-things-make-grant={column.name} key={column.name}>
			<span className={nested ? `${styles.name} ${styles.nested}` : styles.name}>{titleOf(column.makes)}</span>
			<CellButton
				cell={cellAt(column.name)}
				label={titleOf(column.makes)}
				onWrite={(value) => onWrite(column.name, value)}
			/>
		</div>
	);
	return (
		<Stack gap="xSmall">
			{make.filter((column) => column.makes === NO_KIND).map((column) => row(column, false))}
			{faces.flatMap((face) => [row(face, false), ...under(face.makes).map((column) => row(column, true))])}
			{rest.map((column) => row(column, false))}
		</Stack>
	);
}

/**
 * The picker in a sheet: a party chosen gets a line here, until a cell is set for it; the sheet closes (it ends
 * without navigating), the dialog under it stays.
 */
function AddParty({
	workspace,
	onPick,
	onClose,
}: {
	readonly workspace: WorkspaceId;
	readonly onPick: (party: Party, key: PartyKey, label: string) => void;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(page);
	const { sheet, open } = useDialog(onClose);
	if (!open) return null;
	return (
		<SheetFrame onClose={sheet.close} title={t("addParty")}>
			<div className={styles.fields} data-things-add-party-sheet="">
				<PartyPicker
					label={t("search")}
					onPick={(row) => {
						onPick(row.party, row.partyKey, row.name);
						sheet.close();
					}}
					purpose="people"
					workspace={workspace}
				/>
			</div>
		</SheetFrame>
	);
}
