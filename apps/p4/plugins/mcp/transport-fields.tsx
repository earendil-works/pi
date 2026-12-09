// How an MCP server is reached, as rows a person fills in: Connects through (a web address, or a program on This
// device), then the Address, or the Command (one line, quoted as a shell reads it) and its Folder (empty: This device's
// home). The fields hold text (`TransportDraft`, `transport-draft.ts`). Shared by the Make form and the Settings part.

import { InputRow, PickRow, RowList, RowNote, useMessages } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import { messages } from "./messages.ts";
import type { TransportDraft } from "./transport-draft.ts";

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
