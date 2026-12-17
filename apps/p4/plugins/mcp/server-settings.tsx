// The MCP server's Settings face: its status line (`McpServerStatus`) and its Settings part (`McpServerSettings`).
// The sign-in's rows are the server's own while it has an HTTP address, its steps in place under them. A server signed in through a sign-in
// source (Radius's) offers Reconnect alone: its address and sign-in are the source's. A server kept from an mcp.json file
// (`kept`) shows how it is reached read only (the face's kept line says where it is set); its alias, sign-in and
// Reconnect stay.
// Its alias is edited beside how it is reached, saved by the same Save. One column, desktop and phone.

import { Button, CodeSnippet, Collapsible, CopyButton, Stack, Text } from "@earendil-works/elanor-react";
import type { Context, KeptFrom, Problem } from "@earendil-works/p4/v1";
import type { AttemptId } from "@earendil-works/p4/v1/auth";
import {
	type Access,
	ActionRow,
	ErrorLine,
	InputRow,
	LogoutIcon,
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
import { memo, useCallback, useContext, useMemo, useState } from "react";
import type { McpServerId, McpServerKind, McpStatus, McpTool, McpTransport } from "./contract.ts";
import { McpToolsNavigation } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { MCP_FLOW, sameTransport, statusProblem } from "./own.ts";
import styles from "./server-settings.module.css";
import { type SignInAsk, SignInRow } from "./sign-in-row.tsx";
import { checkedTransport, draftOf, nameOf } from "./transport-draft.ts";
import { TransportFields, TransportRows } from "./transport-fields.tsx";

/** The tools' sheet. */
const TOOLS_SHEET = "tools";

/** The status line under the server's name: see the file's head. */
export function McpServerStatus({ held }: ThingSettingsProps<typeof McpServerKind>) {
	const read = held.can.read;
	const status = useWatch(read?.status);
	const tools = useWatch(read?.tools);
	if (status === undefined || tools === undefined) return null;
	return <StatusLine count={tools.length} status={status.kind} />;
}

/** A connection's status in one line: its dot, then Connected with its tools' `count`, Connecting…, Can't connect. */
export function StatusLine({ status, count }: { readonly status: McpStatus["kind"]; readonly count: number }) {
	const { t } = useMessages(messages);
	return (
		<Text data-mcp-status={status}>
			<StatusDot status={status} />
			{status === "connected" ? t("connectedTools", count) : t(status)}
		</Text>
	);
}

/** A status's dot: green when connected, muted while connecting, the warning colour otherwise. */
export function StatusDot({ status }: { readonly status: McpStatus["kind"] }) {
	return <span className={styles.dot} data-status={status} />;
}

/** The Settings part: see the file's head. */
export function McpServerSettings({ thing, held, readOnly, kept }: ThingSettingsProps<typeof McpServerKind>) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	const openTools = useContext(McpToolsNavigation);
	const read = held.can.read;
	const status = useWatch(read?.status);
	const tools = useWatch(read?.tools);
	const source = useWatch(read?.source);
	const alias = useWatch(read?.alias);
	const text = useMessageText();
	const editing = held.can.edit;
	const transport = useWatch(editing?.transport);
	const signedIn = useWatch(editing?.signedIn);
	const edit = readOnly ? undefined : editing;
	if (status === undefined || tools === undefined || alias === undefined) return null;
	const problem = statusProblem(status);
	const signIn: SignInAsk =
		transport?.kind !== "http" ? "none" : status.kind === "signIn" ? "ask" : signedIn === true ? "again" : "none";
	return (
		<Stack align="stretch" data-mcp-settings gap="small">
			{problem === null ? null : <ProblemLines problem={problem} retrying={status.kind === "failed"} />}
			<RowList>
				<ValueRow
					data={{ "data-mcp-tools-open": "" }}
					label={t("tools")}
					onChoose={openTools ?? (() => sheet.open(TOOLS_SHEET))}
					value={String(tools.length)}
				/>
			</RowList>
			{source === undefined || source === null ? null : (
				<Text className={styles.muted} data-mcp-source>
					{t("signedInThrough", text(source.label))}
				</Text>
			)}
			{edit === undefined || source === undefined || source === null ? null : <Reconnecting edit={edit} />}
			{readOnly && source === null && transport !== undefined && transport !== null ? (
				<>
					<TransportRows transport={transport} />
					<RowList>
						<ValueRow
							data={{ "data-mcp-alias": "" }}
							label={t("alias")}
							value={alias === "" ? t("aliasPlaceholder") : alias}
						/>
					</RowList>
				</>
			) : null}
			{edit === undefined || source !== null || transport === undefined || transport === null ? null : (
				<Editing alias={alias} edit={edit} kept={kept} signIn={signIn} thing={thing} transport={transport} />
			)}
			{openTools === undefined && sheet.isOpen(TOOLS_SHEET) ? (
				<SheetFrame onClose={sheet.close} title={t("tools")}>
					<ToolList tools={tools} />
				</SheetFrame>
			) : null}
		</Stack>
	);
}

/** What went wrong, in plain words, whether Pi tries again, and the details behind a toggle with a copy button. */
export function ProblemLines({ problem, retrying }: { readonly problem: Problem; readonly retrying: boolean }) {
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

/** The server as Edit gives it. */
type Edit = Access<typeof McpServerKind.contract, "edit">;

/**
 * How the server is reached (read only for one `kept` from a file) and its alias (as edited, else the server's own,
 * followed: another editor's change shows), Save once changed, the sign-in's rows (`signIn`) with its steps in place for
 * an HTTP server, Reconnect.
 */
function Editing({
	thing,
	edit,
	transport,
	alias,
	signIn,
	kept,
}: {
	readonly thing: McpServerId;
	readonly edit: Edit;
	readonly transport: McpTransport;
	readonly alias: string;
	readonly signIn: SignInAsk;
	readonly kept: KeptFrom | null;
}) {
	const { t } = useMessages(messages);
	const action = useAction(edit);
	// What the person typed; none: the server's transport and alias, as they change.
	const [edited, setEdited] = useState<ReturnType<typeof draftOf> | undefined>(undefined);
	const [aliasEdited, setAliasEdited] = useState<string | undefined>(undefined);
	const saved = useMemo(() => draftOf(transport), [transport]);
	const draft = edited ?? saved;
	const aliasDraft = aliasEdited ?? alias;
	const checked = useMemo(() => checkedTransport(draft), [draft]);
	const moved = kept === null && checked.kind === "ready" && !sameTransport(checked.transport, transport);
	const renamed = aliasDraft.trim() !== alias;
	return (
		<Stack align="stretch" gap="small">
			{kept === null ? (
				<>
					<TransportFields onChange={setEdited} value={draft} />
					{checked.kind === "missing" ? <RowNote>{t(checked.key)}</RowNote> : null}
				</>
			) : (
				// Read only: the Settings face's kept line says where it is set (`KeptLine`, worded by its layer).
				<div data-mcp-kept={kept.layer}>
					<TransportRows transport={transport} />
				</div>
			)}
			<RowList>
				<InputRow
					data={{ "data-mcp-alias": "" }}
					label={t("alias")}
					onChange={setAliasEdited}
					placeholder={t("aliasPlaceholder")}
					value={aliasDraft}
				/>
			</RowList>
			<RowNote>{t("aliasLine")}</RowNote>
			<div>
				<Button
					data-mcp-save
					disabled={!(moved || (renamed && checked.kind === "ready")) || action.pending}
					onClick={async () => {
						if (checked.kind !== "ready") return;
						const sent = { edited, aliasEdited };
						const result = await action.run(async (ctx) => {
							if (moved) await edit.setTransport({ transport: checked.transport }, ctx);
							if (renamed) await edit.setAlias({ alias: aliasDraft.trim() }, ctx);
						});
						// Saved: the fields follow the server again, unless typed on since.
						if (result.kind !== "done") return;
						setEdited((now) => (now === sent.edited ? undefined : now));
						setAliasEdited((now) => (now === sent.aliasEdited ? undefined : now));
					}}
				>
					{t("save")}
				</Button>
			</div>
			{transport.kind !== "http" || signIn === "none" ? null : (
				<SignIn edit={edit} signIn={signIn} thing={thing} transport={transport} />
			)}
			<RowList>
				{signIn === "again" ? (
					<ActionRow
						data={{ "data-mcp-sign-out": "" }}
						disabled={action.pending}
						Icon={LogoutIcon}
						label={t("signOut")}
						onChoose={() => action.run((ctx) => edit.signOut({}, ctx))}
					/>
				) : null}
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

/** An MCP server's sign-in row, through its Edit. */
function SignIn({
	thing,
	edit,
	transport,
	signIn,
}: {
	readonly thing: McpServerId;
	readonly edit: Edit;
	readonly transport: Extract<McpTransport, { readonly kind: "http" }>;
	readonly signIn: Exclude<SignInAsk, "none">;
}) {
	const start = useCallback((method: string, context: Context) => edit.startSignIn({ method }, context), [edit]);
	const finish = useCallback((attempt: AttemptId, context: Context) => edit.signIn({ attempt }, context), [edit]);
	return (
		<SignInRow
			finish={finish}
			flow={MCP_FLOW}
			name={nameOf(transport)}
			of={edit}
			signIn={signIn}
			start={start}
			thing={thing}
		/>
	);
}

/** Reconnect alone, for a server whose address and sign-in its source keeps. */
function Reconnecting({ edit }: { readonly edit: Edit }) {
	const { t } = useMessages(messages);
	const action = useAction(edit);
	return (
		<Stack align="stretch" gap="small">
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

/**
 * The tools the server lists, each its name (or title) and description. Memoized, and each tool's row by its fields:
 * an open sheet doesn't draw its tools again while only the connection changes, nor an unchanged tool when one changes
 * (a file server's status arrives as new objects with every change).
 */
export const ToolList = memo(function ToolList({ tools }: { readonly tools: readonly McpTool[] }) {
	const { t } = useMessages(messages);
	if (tools.length === 0) return <Text>{t("noTools")}</Text>;
	return (
		<ul className={styles.tools}>
			{tools.map(({ name, title, description }) => (
				<ToolRow description={description} key={name} name={name} title={title} />
			))}
		</ul>
	);
});

/** One tool: its title (else its name) and its description. */
const ToolRow = memo(function ToolRow({ name, title, description }: McpTool) {
	return (
		<li className={styles.tool} data-mcp-tool={name}>
			<span className={styles.name}>{title === "" ? name : title}</span>
			{description === "" ? null : <span className={styles.muted}>{description}</span>}
		</li>
	);
});
