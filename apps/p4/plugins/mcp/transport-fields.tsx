// How an MCP server is reached, as rows a person fills in: Connects through (a web address, or a program on This
// device), then the Address, or the Command (one line, quoted as a shell reads it) and its Folder (empty: This device's
// home). The fields hold text (`TransportDraft`, `transport-draft.ts`). Shared by the Make form and the Settings part;
// `TransportRows` shows the same as values, for the Settings part where it is read only.

import { InputRow, PickRow, RowList, RowNote, useMessages, ValueRow } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import type { McpTransport } from "./contract.ts";
import { messages } from "./messages.ts";
import { draftOf, type TransportDraft } from "./transport-draft.ts";

/** The rows: see the file's head. */
export function TransportFields({
	value,
	onChange,
}: {
	readonly value: TransportDraft;
	readonly onChange: (next: TransportDraft) => void;
}) {
	const { t } = useMessages(messages);
	const options = useMemo(
		() => [
			{ value: "http" as const, label: t("http") },
			{ value: "stdio" as const, label: t("stdio") },
		],
		[t],
	);
	return (
		<>
			<RowList data={{ "data-mcp-transport": value.kind }}>
				<PickRow
					data={{ "data-mcp-kind": "" }}
					label={t("connectsThrough")}
					onPick={(kind) => onChange({ ...value, kind })}
					options={options}
					value={value.kind}
				/>
				{value.kind === "http" ? (
					<InputRow
						data={{ "data-mcp-url": "" }}
						label={t("url")}
						onChange={(url) => onChange({ ...value, url })}
						placeholder={t("urlPlaceholder")}
						value={value.url}
					/>
				) : (
					<>
						<InputRow
							data={{ "data-mcp-command": "" }}
							label={t("command")}
							onChange={(command) => onChange({ ...value, command })}
							placeholder={t("commandPlaceholder")}
							value={value.command}
						/>
						<InputRow
							data={{ "data-mcp-folder": "" }}
							label={t("folder")}
							onChange={(folder) => onChange({ ...value, folder })}
							placeholder={t("folderPlaceholder")}
							value={value.folder}
						/>
					</>
				)}
			</RowList>
			{value.kind === "stdio" ? <RowNote>{t("stdioLine")}</RowNote> : null}
		</>
	);
}

/** How `transport` reaches the server, as values (see the file's head). */
export function TransportRows({ transport }: { readonly transport: McpTransport }) {
	const { t } = useMessages(messages);
	const shown = draftOf(transport);
	return (
		<RowList data={{ "data-mcp-transport": shown.kind }}>
			<ValueRow label={t("connectsThrough")} value={t(shown.kind)} />
			{shown.kind === "http" ? (
				<ValueRow data={{ "data-mcp-url": "" }} label={t("url")} value={shown.url} />
			) : (
				<>
					<ValueRow data={{ "data-mcp-command": "" }} label={t("command")} value={shown.command} />
					<ValueRow
						data={{ "data-mcp-folder": "" }}
						label={t("folder")}
						value={shown.folder === "" ? t("folderPlaceholder") : shown.folder}
					/>
				</>
			)}
		</RowList>
	);
}
