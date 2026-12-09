// The MCP server's Settings face: the status line under its name (`McpServerStatus`: Connected with its tools' count,
// Connecting…, Can't connect, Needs a sign-in), and its Settings part (`McpServerSettings`): what went wrong in plain
// words with the details to expand or copy, "Tools 3 ›" opening the tools the server lists in a sheet, then for Edit
// (unless the part is read-only) how it is reached (`TransportFields`) with Save once changed, Sign in while the server
// asks for it (the providers plugin's sign-in form in a sheet, its finished attempt handed to `signIn`), and Reconnect.
// A reader without Edit sees the status, the problem and the tools. One column, desktop and phone alike.

import { Button, CodeSnippet, Collapsible, CopyButton, Stack, Text } from "@earendil-works/elanor-react";
import { type WithTicks, withTicks } from "@earendil-works/p4/v1";
import {
	ActionRow,
	ErrorLine,
	KeyIcon,
	RefreshIcon,
	RowList,
	RowNote,
	SheetFrame,
	SignInForm,
	type ThingSettingsProps,
	useAction,
	useMessages,
	useMessageText,
	useSheet,
	useWatch,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { useMemo, useState } from "react";
import {
	MCP_FLOW,
	type McpServerKind,
	type McpTool,
	type McpTransport,
	type Problem,
	statusProblem,
} from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./server-settings.module.css";
import { checkedTransport, draftOf, nameOf, sameTransport } from "./transport-draft.ts";
import { TransportFields } from "./transport-fields.tsx";

/** The tools' sheet. */
const TOOLS_SHEET = "tools";

/** The sign-in's sheet. */
const SIGN_IN_SHEET = "sign-in";

/** The status line under the server's name: see the file's head. */
export function McpServerStatus({ ref }: ThingSettingsProps<typeof McpServerKind>) {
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
export function McpServerSettings({ thing, ref, readOnly }: ThingSettingsProps<typeof McpServerKind>) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	const read = withTicks(ref, "read");
	const status = useWatch(read?.status);
	const tools = useWatch(read?.tools);
	const edit = readOnly ? undefined : withTicks(ref, "edit");
	const transport = useWatch(edit?.transport);
	const action = useAction();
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
				<Editing
					edit={edit}
					key={thing}
					onSignIn={status.kind === "signIn" ? () => sheet.open(SIGN_IN_SHEET) : undefined}
					transport={transport}
				/>
			)}
			{edit !== undefined && transport?.kind === "http" && sheet.isOpen(SIGN_IN_SHEET) ? (
				<SheetFrame onClose={sheet.close} title={t("signInAction")}>
					<SignInForm
						flow={MCP_FLOW}
						onDone={(attempt) =>
							action.run(async (ctx) => {
								await edit.signIn({ attempt }, ctx);
								sheet.close();
							})
						}
						providerName={nameOf(transport)}
						thing={thing}
					/>
					<ErrorLine text={action.error} />
				</SheetFrame>
			) : null}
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
type Edit = WithTicks<typeof McpServerKind.contract, ["edit"]>;

/** How the server is reached, Save once changed, Sign in (with `onSignIn`: the server asks for it), and Reconnect. */
function Editing({
	edit,
	transport,
	onSignIn,
}: {
	readonly edit: Edit;
	readonly transport: McpTransport;
	readonly onSignIn: (() => void) | undefined;
}) {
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
				{onSignIn === undefined ? null : (
					<ActionRow
						data={{ "data-mcp-sign-in": "" }}
						Icon={KeyIcon}
						label={t("signInAction")}
						onChoose={onSignIn}
					/>
				)}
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
