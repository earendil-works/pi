// The keys editor's list of commands (target §21, "Commands and keys"), one row per command, in two forms. On a desktop
// a table, Command (its title over its plugin's) | Keys (`CommandKeys`: the keys, their sources, ×, +, Reset, in
// place). On a phone a list: the title over the plugin's, every key's caps side by side at the end; a tap opens the
// command's sheet with its keys (`CommandKeys` again). A person's entry naming a command no plugin declares is a row of
// its own, saying so, with Reset.

import { Button, Table } from "@earendil-works/elanor-react";
import {
	ErrorLine,
	RowList,
	RowSheet,
	ShapesIcon,
	useAction,
	useMessages,
	ValueRow,
	WarningIcon,
} from "@earendil-works/p4/v1/web";
import { memo, useState } from "react";
import { CommandKeys, type KeysWrite } from "./command-keys.tsx";
import type { EditorRow } from "./editor-rows.ts";
import { KeyCaps } from "./key-caps.tsx";
import { withoutEntry } from "./key-entries.ts";
import styles from "./keys-editor.module.css";
import { messages } from "./messages.ts";

/** What a list of commands takes. */
export type CommandListProps = {
	readonly rows: readonly EditorRow[];
	readonly apple: boolean;
	readonly owner: boolean;
	readonly titleOf: (command: string) => string;
	readonly write: KeysWrite;
};

/** The desktop's table of commands. */
export function CommandTable({ rows, apple, owner, titleOf, write }: CommandListProps) {
	const { t } = useMessages(messages);
	return (
		<Table.Container aria-label={t("editorTitle")}>
			<Table.Root data-keys-list="">
				<Table.Head>
					<Table.Row>
						<Table.HeaderCell>{t("editorCommand")}</Table.HeaderCell>
						<Table.HeaderCell>{t("editorKeys")}</Table.HeaderCell>
					</Table.Row>
				</Table.Head>
				<Table.Body>
					{rows.map((row) => (
						<Table.Row data-key-command={row.command} key={row.command}>
							{row.kind === "declared" ? (
								<>
									<Table.Cell>
										<Table.CellPrimary>{row.title}</Table.CellPrimary>
										<Table.CellSecondary>{row.plugin}</Table.CellSecondary>
									</Table.Cell>
									<Table.Cell>
										<CommandKeys apple={apple} owner={owner} row={row} titleOf={titleOf} write={write} />
									</Table.Cell>
								</>
							) : (
								<>
									<Table.Cell>
										<Table.CellPrimary>{row.command}</Table.CellPrimary>
										<Table.CellSecondary>{t("editorUnknown")}</Table.CellSecondary>
									</Table.Cell>
									<Table.Cell>
										<UnknownReset command={row.command} write={write} />
									</Table.Cell>
								</>
							)}
						</Table.Row>
					))}
				</Table.Body>
			</Table.Root>
		</Table.Container>
	);
}

/** Reset of a person's entry for a command no plugin declares: the entry deleted. */
function UnknownReset({ command, write }: { readonly command: string; readonly write: KeysWrite }) {
	const { t } = useMessages(messages);
	const action = useAction();
	return (
		<div className={styles.acts}>
			<Button
				className={styles.touch}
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

/** The phone's list of commands; a tap opens a command's sheet. */
export function CommandList({ rows, apple, owner, titleOf, write }: CommandListProps) {
	const [open, setOpen] = useState<string | undefined>(undefined);
	// Looked up in the rows of now: the sheet follows the command's keys as they change.
	const shown = open === undefined ? undefined : rows.find((row) => row.command === open);
	return (
		<>
			<RowList data={{ "data-keys-list": "" }}>
				{rows.map((row) => (
					<ListRow apple={apple} key={row.command} onOpen={setOpen} row={row} />
				))}
			</RowList>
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

/** A command's row of the phone's list: its title over its plugin's, its keys' caps at the end; a tap opens its sheet. */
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
			label={
				<span className={styles.lines}>
					<span className={styles.title}>{row.kind === "declared" ? row.title : row.command}</span>
					<span className={styles.detail}>{row.kind === "declared" ? row.plugin : t("editorUnknown")}</span>
				</span>
			}
			onChoose={() => onOpen(row.command)}
			value={
				row.kind === "unknown" ? undefined : row.keys.length === 0 ? (
					t("editorNoKey")
				) : (
					<span className={styles.caps}>
						{row.keys.map(({ bound }) => (
							<KeyCaps apple={apple} key={bound.text} steps={bound.steps} />
						))}
					</span>
				)
			}
		/>
	);
});
