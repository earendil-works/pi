// The MCP server's Settings face: the status line under its name (`McpServerStatus`: Connected with its tools' count,
// Connecting…, Can't connect, Needs a sign-in), and its Settings part (`McpServerSettings`): what went wrong in plain
// words with the details to expand or copy, "Tools 3 ›" opening the tools the server lists in a sheet, then for Edit
// (unless the part is read-only) how it is reached (`TransportFields`) with Save once changed, and Reconnect. A reader
// without Edit sees the status, the problem and the tools. One column, desktop and phone alike.

import { Button, CodeSnippet, Collapsible, CopyButton, Stack, Text } from "@earendil-works/elanor-react";
import { type WithTicks, withTicks } from "@earendil-works/p4/v1";
import {
	ActionRow,
	ErrorLine,
	RefreshIcon,
	RowList,
	RowNote,
	SheetFrame,
	type ThingSettingsProps,
	useAction,
	useMessages,
	useMessageText,
	useSheet,
	useWatch,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { useMemo, useState } from "react";
import { type McpServer, type McpTool, type McpTransport, type Problem, statusProblem } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./server-settings.module.css";
import { checkedTransport, draftOf, sameTransport } from "./transport-draft.ts";
import { TransportFields } from "./transport-fields.tsx";

/** The tools' sheet. */
const TOOLS_SHEET = "tools";

/** The status line under the server's name: see the file's head. */
export function McpServerStatus({ ref }: ThingSettingsProps<typeof McpServer>) {
	const { t } = useMessages(messages);
	const read = withTicks(ref, "read");
	const status = useWatch(read?.status);
	const tools = useWatch(read?.tools);
	if (status === undefined || tools === undefined) return null;
	return (
		<Text data-mcp-status={status.kind}>
			<span className={styles.dot} data-status={status.kind} />
			{status.kind === "connected" ? t("connectedTools", tools.length) : t(status.kind)}
		</Text>
	);
}

/** The Settings part: see the file's head. */
export function McpServerSettings({ thing, ref, readOnly }: ThingSettingsProps<typeof McpServer>) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	const read = withTicks(ref, "read");
	const status = useWatch(read?.status);
	const tools = useWatch(read?.tools);
	const edit = readOnly ? undefined : withTicks(ref, "edit");
	const transport = useWatch(edit?.transport);
	if (status === undefined || tools === undefined) return null;
	const problem = statusProblem(status);
	return (
		<Stack align="stretch" data-mcp-settings gap="small">
			{problem === null ? null : <ProblemLines problem={problem} retrying={status.kind === "failed"} />}
			<RowList>
				<ValueRow
					data={{ "data-mcp-tools-open": "" }}
					label={t("tools")}
					onChoose={() => sheet.open(TOOLS_SHEET)}
					value={String(tools.length)}
				/>
			</RowList>
			{edit === undefined || transport === undefined || transport === null ? null : (
				// Keyed by the thing: a host showing another thing in the same place gets a new form, never this draft.
				<Editing edit={edit} key={thing} transport={transport} />
			)}
			{sheet.isOpen(TOOLS_SHEET) ? (
				<SheetFrame onClose={sheet.close} title={t("tools")}>
					<ToolList tools={tools} />
				</SheetFrame>
			) : null}
		</Stack>
	);
}

/** What went wrong, in plain words, whether Pi tries again, and the details behind a toggle with a copy button. */
function ProblemLines({ problem, retrying }: { readonly problem: Problem; readonly retrying: boolean }) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	return (
		<Stack align="start" data-mcp-problem={problem.message.key} gap="xxSmall">
			<Text className={styles.problem}>{text(problem.message)}</Text>
			{retrying ? <Text className={styles.muted}>{t("retrying")}</Text> : null}
			{problem.details === "" ? null : (
				<Collapsible.Root>
					<Collapsible.Trigger data-mcp-details-toggle>{t("details")}</Collapsible.Trigger>
					<Collapsible.Panel>
						<Stack align="start" gap="xxSmall">
							<CodeSnippet data-mcp-details>{problem.details}</CodeSnippet>
							<CopyButton aria-label={t("details")} copiedLabel={t("copied")} value={problem.details} />
						</Stack>
					</Collapsible.Panel>
				</Collapsible.Root>
			)}
		</Stack>
	);
}

/** The server's reference with Edit. */
type Edit = WithTicks<typeof McpServer.contract, ["edit"]>;

/** How the server is reached, Save once changed, and Reconnect. */
function Editing({ edit, transport }: { readonly edit: Edit; readonly transport: McpTransport }) {
	const { t } = useMessages(messages);
	const action = useAction();
	const [draft, setDraft] = useState(() => draftOf(transport));
	const checked = useMemo(() => checkedTransport(draft), [draft]);
	const changed = checked.kind === "ready" && !sameTransport(checked.transport, transport);
	return (
		<Stack align="stretch" gap="small">
			<TransportFields onChange={setDraft} value={draft} />
			{checked.kind === "missing" ? <RowNote>{t(checked.key)}</RowNote> : null}
			<div>
				<Button
					data-mcp-save
					disabled={!changed || action.pending}
					onClick={() => {
						if (checked.kind === "ready")
							action.run((ctx) => edit.setTransport({ transport: checked.transport }, ctx));
					}}
				>
					{t("save")}
				</Button>
			</div>
			<RowList>
				<ActionRow
					data={{ "data-mcp-reconnect": "" }}
					disabled={action.pending}
					Icon={RefreshIcon}
					label={t("reconnect")}
					onChoose={() => action.run((ctx) => edit.reconnect(ctx))}
				/>
			</RowList>
			<ErrorLine text={action.error} />
		</Stack>
	);
}

/** The tools the server lists, each its name (or title) and description. */
function ToolList({ tools }: { readonly tools: readonly McpTool[] }) {
	const { t } = useMessages(messages);
	if (tools.length === 0) return <Text>{t("noTools")}</Text>;
	return (
		<ul className={styles.tools}>
			{tools.map((tool) => (
				<li className={styles.tool} data-mcp-tool={tool.name} key={tool.name}>
					<span className={styles.name}>{tool.title === "" ? tool.name : tool.title}</span>
					{tool.description === "" ? null : <span className={styles.muted}>{tool.description}</span>}
				</li>
			))}
		</ul>
	);
}
