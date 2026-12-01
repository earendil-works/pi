// `ShareAndTicks` (target §11, §18): the Who may table of a thing (the workspace's own when `thing` is it), on
// `useWhoMay`. One line per party (Everyone here, Agents, then persons, groups and named session agents), one column
// per tick; a cell shows ✓ (given here), ✕ (withheld here), a greyed ✓ (another route gives it), empty, or locked (an
// owner's Manage ticks), its reason as a tooltip, and a click writes the first value its `next` offers (the cycle the
// server computed; nothing offered: no click). On a workspace the Make grants fold into one Make column (U66) whose
// cell reads All, Some or None and opens a popover (a sheet on a phone) with a row per `@make:*`, each interface with
// its kinds, and the other kinds, each cycling as any cell. A party is added through the picker: its line shows until
// a cell is set for it. Two layouts, `table` and `cards` (one card per party), by the component's own width unless
// `layout` names one (U67). The warnings of target §11 are ERNDL-1250's.

import { Button, Card, Field, Heading, Input, Popover, Stack, Table, Tooltip } from "@earendil-works/elanor-react";
import {
	type Cell,
	type CellValue,
	type Column,
	type Context,
	type Line,
	type MessageData,
	type Party,
	partyKey,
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
	usePicker,
	useRegistry,
	useSheet,
	useWatch,
	useWhoMay,
	type WhoMayParties,
} from "@earendil-works/p4/v1/web";
import { type ReactElement, type ReactNode, useRef, useState } from "react";
import { useDebounced } from "./debounced.ts";
import { useDialog } from "./dialog.ts";
import { ThingKindsView } from "./kinds-view.ts";
import { page } from "./page-messages.ts";
import styles from "./page-parts.module.css";
import { ThingPages, WorkspacePages } from "./thing-page.ts";
import { useNarrow } from "./use-narrow.ts";

/** A line as the table draws it: the server's, or one the picker added that has no cell set yet. */
type Shown = { readonly party: Party; readonly key: string; readonly label: string; readonly cells: Line["cells"] };

/** The Who may table of `thing` in `workspace`. */
export function ShareAndTicks({
	workspace,
	thing,
	layout,
	ticks,
	parties,
}: {
	readonly workspace: string;
	readonly thing: string;
	readonly layout?: "table" | "cards";
	readonly ticks?: readonly string[];
	readonly parties?: WhoMayParties;
}) {
	const { t } = useMessages(page);
	const text = useMessageText();
	const box = useRef<HTMLDivElement>(null);
	const narrow = useNarrow(box);
	const form = useWhoMay(workspace, thing, { ticks, parties });
	const action = useAction();
	const [added, setAdded] = useState<readonly Shown[]>([]);
	const [adding, setAdding] = useState(false);
	if (form.kind !== "ready") return <div ref={box} />;
	const tickColumns = form.ticks.filter((column) => column.kind === "tick");
	const makeColumns = form.ticks.filter((column) => column.kind === "make");
	const present = new Set(form.lines.map((line) => line.key));
	const pending = added.filter((line) => !present.has(line.key));
	const lines: readonly Shown[] = [...form.lines, ...pending];
	const cellAt = (line: Shown, tick: string): Cell | undefined =>
		line.cells[tick] ?? (pending.includes(line) ? PENDING : undefined);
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
		<div className={styles.part} data-things-who-may={cards ? "cards" : "table"} ref={box}>
			{action.error === undefined ? null : (
				<p className={styles.error} data-things-error="">
					{t("failed", action.error)}
				</p>
			)}
			{cards ? (
				<Stack gap="small">
					{lines.map((line) => (
						<Card data-things-line={line.key} key={line.key}>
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
								<Table.Row data-things-line={line.key} key={line.key}>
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
					onPick={(party, key, label) => setAdded([...added, { party, key, label, cells: {} }])}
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
	const looks = {
		given: "cellGiven",
		withheld: "cellWithheld",
		inherited: "cellInherited",
		empty: "cellEmpty",
		locked: "cellLocked",
	} as const;
	const next = cell.next[0];
	const button = (
		<Button
			aria-label={t(looks[cell.look], label)}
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
 * A line's one Make cell (U66): All (`@make:*` in effect), Some (any other Make grant in effect) or None; it opens the
 * Make grants, each a cell: in a popover on a wide container, in a sheet on a narrow one.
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
	const any = columns.find((column) => column.kind === "make" && column.of === "");
	const all = any !== undefined && cellAt(any.name)?.effective === true;
	const some = columns.some((column) => cellAt(column.name)?.effective === true);
	const summary = all ? t("makeAll") : some ? t("makeSome") : t("makeNone");
	const grants = <MakeGrants cellAt={cellAt} columns={columns} onWrite={onWrite} />;
	if (narrow)
		return (
			<>
				<Button
					data-things-make={line.key}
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
				data-things-make={line.key}
				render={<Button density="compact" hierarchy="secondary" iconEnd={<ChevronRightIcon />} />}
			>
				{summary}
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Positioner align="start" sideOffset={4}>
					<Popover.Popup data-things-make-grants={line.key}>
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
	const titleOf = (of: string): string => {
		const title = things?.get(of)?.value.title ?? workspaces?.get(of)?.value.title;
		return of === "" ? t("makeAnything") : title === undefined ? of : text(title);
	};
	const make = columns.filter((column): column is Extract<Column, { kind: "make" }> => column.kind === "make");
	const faces = make.filter((column) => interfaces?.[column.of] !== undefined);
	const under = (face: string) => make.filter((column) => kinds?.[column.of]?.implements === face);
	const placed = new Set([...faces, ...faces.flatMap((face) => under(face.of))].map((column) => column.name));
	const rest = make.filter((column) => column.of !== "" && !placed.has(column.name));
	const row = (column: Extract<Column, { kind: "make" }>, nested: boolean) => (
		<div className={styles.row} data-things-make-grant={column.name} key={column.name}>
			<span className={nested ? `${styles.name} ${styles.nested}` : styles.name}>{titleOf(column.of)}</span>
			<CellButton
				cell={cellAt(column.name)}
				label={titleOf(column.of)}
				onWrite={(value) => onWrite(column.name, value)}
			/>
		</div>
	);
	return (
		<Stack gap="xSmall">
			{make.filter((column) => column.of === "").map((column) => row(column, false))}
			{faces.flatMap((face) => [row(face, false), ...under(face.of).map((column) => row(column, true))])}
			{rest.map((column) => row(column, false))}
		</Stack>
	);
}

/** The picker in a sheet: a party chosen gets a line here, until a cell is set for it. */
function AddParty({
	workspace,
	onPick,
	onClose,
}: {
	readonly workspace: string;
	readonly onPick: (party: Party, key: string, label: string) => void;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(page);
	const { sheet, open } = useDialog(onClose);
	const [query, setQuery] = useState("");
	const picker = usePicker(workspace, { query: useDebounced(query), purpose: "party" });
	const action = useAction();
	if (!open) return null;
	return (
		<SheetFrame onClose={sheet.close} title={t("addParty")}>
			<div className={styles.fields} data-things-add-party-sheet="">
				<Field.Root>
					<Field.Label>{t("search")}</Field.Label>
					<Input data-things-picker-query="" onValueChange={(value: string) => setQuery(value)} value={query} />
				</Field.Root>
				{picker.kind !== "ready" ? null : (
					<ul className={styles.rows}>
						{picker.rows.map((row) => (
							<li className={styles.row} key={row.key}>
								<Button
									data-things-pick={row.key}
									hierarchy="tertiary"
									onClick={() => {
										onPick(row.party, partyKey(row.party), row.label);
										sheet.finish(() => {});
									}}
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
