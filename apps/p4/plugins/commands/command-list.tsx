// The keys editor's list of commands (target §21, "Commands and keys"), in groups under their plugins' titles, the
// entries no plugin declares last, in two forms. On a desktop each group a grid of four columns, a command a row as a
// setting's: its title over the first two, a column of room, its keys in the last (`CommandKeys`: the keys, their
// sources, ×, +, Restore and Reset, in place; a key being added takes the row's whole width under the title); below
// 40rem of the grid's width the keys stack under the title. On a phone each group a list: a command's
// title, every key's caps side by side at the end; a tap opens the command's sheet with its keys (`CommandKeys`
// again). A person's entry naming a command no plugin declares has Reset in place of keys.

import { Button, Grid } from "@earendil-works/elanor-react";
import {
	ErrorLine,
	RowHeading,
	RowList,
	RowSheet,
	ShapesIcon,
	useAction,
	useMessages,
	ValueRow,
	WarningIcon,
} from "@earendil-works/p4/v1/web";
import { memo, useId, useState } from "react";
import { CommandKeys, type KeysWrite } from "./command-keys.tsx";
import type { EditorGroup, EditorRow } from "./editor-rows.ts";
import { KeyCaps } from "./key-caps.tsx";
import { withoutEntry } from "./key-entries.ts";
import styles from "./keys-editor.module.css";
import { messages } from "./messages.ts";

/** What a list of commands takes. */
export type CommandListProps = {
	readonly groups: readonly EditorGroup[];
	readonly apple: boolean;
	readonly owner: boolean;
	readonly titleOf: (command: string) => string;
	readonly write: KeysWrite;
};

/** The desktop's commands: each group a grid under its heading, a command a row (see the file's head). */
export function CommandGrid({ groups, ...shared }: CommandListProps) {
	return groups.map((group) => <GridGroup group={group} key={group.key} {...shared} />);
}

/** A group of the desktop's commands: its heading, its commands' rows. */
function GridGroup({
	group,
	apple,
	owner,
	titleOf,
	write,
}: Omit<CommandListProps, "groups"> & { readonly group: EditorGroup }) {
	const heading = useId();
	return (
		<section className={styles.group} data-keys-group={group.heading}>
			<RowHeading>
				<span id={heading}>{group.heading}</span>
			</RowHeading>
			<Grid.Root aria-labelledby={heading} className={styles.commands} columns={4} data-keys-list="" render={<ul />}>
				{group.rows.map((row) => (
					<Grid.Subgrid
						className={styles.command}
						data-key-command={row.command}
						key={row.command}
						render={<li />}
					>
						<Grid.Item className={styles.title} span={TITLE}>
							{row.kind === "declared" ? row.title : row.command}
						</Grid.Item>
						<Grid.Item className={styles.keysCell} span={KEYS} start={END}>
							{row.kind === "declared" ? (
								<CommandKeys apple={apple} owner={owner} row={row} titleOf={titleOf} write={write} />
							) : (
								<UnknownReset command={row.command} write={write} />
							)}
						</Grid.Item>
					</Grid.Subgrid>
				))}
			</Grid.Root>
		</section>
	);
}

/** A command's title's columns: the row's whole width in a narrow grid, else the first two of four. */
const TITLE = { base: "full", xSmall: 2 } as const;

/** A command's keys: under the title in a narrow grid, else the last of four columns, as a setting's control. */
const KEYS = { base: "full", xSmall: 1 } as const;

const END = { xSmall: "end" } as const;

/** Reset of a person's entry for a command no plugin declares: the entry deleted. */
function UnknownReset({ command, write }: { readonly command: string; readonly write: KeysWrite }) {
	const { t } = useMessages(messages);
	const action = useAction();
	return (
		<div className={styles.acts}>
			<Button
				aria-label={t("editorResetCommand", command)}
				className={`${styles.touch} ${styles.quiet}`}
				data-key-reset={command}
				density="compact"
				disabled={action.pending}
				hierarchy="tertiary"
				onClick={() => action.run((ctx) => write((entries) => withoutEntry(entries, command), ctx))}
			>
				{t("editorReset")}
			</Button>
			<ErrorLine text={action.error} />
		</div>
	);
}

/** The phone's commands: each group a list under its heading; a tap opens a command's sheet. */
export function CommandList({ groups, apple, owner, titleOf, write }: CommandListProps) {
	const [open, setOpen] = useState<string | undefined>(undefined);
	// Looked up in the rows of now: the sheet follows the command's keys as they change.
	const shown =
		open === undefined ? undefined : groups.flatMap((group) => group.rows).find((row) => row.command === open);
	return (
		<>
			{groups.map((group) => (
				<section className={styles.group} data-keys-group={group.heading} key={group.key}>
					<RowHeading>{group.heading}</RowHeading>
					<RowList data={{ "data-keys-list": "" }}>
						{group.rows.map((row) => (
							<ListRow apple={apple} key={row.command} onOpen={setOpen} row={row} />
						))}
					</RowList>
				</section>
			))}
			{shown === undefined ? null : (
				<RowSheet
					data={{ "data-key-sheet": shown.command }}
					Icon={shown.kind === "declared" ? ShapesIcon : WarningIcon}
					line={shown.kind === "declared" ? shown.plugin : <UnknownLine />}
					onClose={() => setOpen(undefined)}
					title={shown.kind === "declared" ? shown.title : shown.command}
				>
					{() =>
						shown.kind === "declared" ? (
							<CommandKeys apple={apple} owner={owner} row={shown} titleOf={titleOf} write={write} />
						) : (
							<UnknownReset command={shown.command} write={write} />
						)
					}
				</RowSheet>
			)}
		</>
	);
}

function UnknownLine() {
	const { t } = useMessages(messages);
	return <>{t("editorUnknown")}</>;
}

/** A command's row of the phone's list: its title, its keys' caps at the end; a tap opens its sheet. */
const ListRow = memo(function ListRow({
	row,
	apple,
	onOpen,
}: {
	readonly row: EditorRow;
	readonly apple: boolean;
	readonly onOpen: (command: string) => void;
}) {
	const { t } = useMessages(messages);
	return (
		<ValueRow
			data={{ "data-key-command": row.command, "data-key-open": row.command }}
			label={row.kind === "declared" ? row.title : row.command}
			onChoose={() => onOpen(row.command)}
			value={
				row.kind === "unknown" ? undefined : row.keys.length === 0 ? (
					t("editorNoKey")
				) : (
					<span className={styles.caps}>
						{row.keys.map(({ bound }) => (
							<KeyCaps apple={apple} className={styles.keyCaps} key={bound.text} steps={bound.steps} />
						))}
					</span>
				)
			}
		/>
	);
});
