// The MCP server's Settings face: the status line under its name (`McpServerStatus`: Connected with its tools' count,
// Connecting…, Can't connect, Needs a sign-in), and its Settings part (`McpServerSettings`): what went wrong in plain
// words with the details to expand or copy, "Tools 3 ›" opening the tools the server lists in a sheet, then for Edit
// (unless the part is read-only) how it is reached (`TransportFields`) with Save once changed, Sign in while the server
// asks for it, Sign in again and Sign out while a sign-in is kept (Auth's sign-in form in a sheet,
// started through the server, its finished attempt handed to `signIn`), and Reconnect; read only (shown from above),
// how it is reached as values (`TransportRows`), nothing to press. A server signed in through a
// sign-in source (Radius's) says so, and offers Reconnect alone: its address and sign-in are the source's.
// A reader without Edit sees the status, the problem and the tools. One column, desktop and phone alike.

import { Button, CodeSnippet, Collapsible, CopyButton, Stack, Text } from "@earendil-works/elanor-react";
import { type Context, PAGE_SIGN_IN_STORAGE, type Problem } from "@earendil-works/p4/v1";
import type { AttemptId } from "@earendil-works/p4/v1/auth";
import {
	type Access,
	ActionRow,
	ErrorLine,
	type Held,
	KeyIcon,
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
import { SignInForm } from "@earendil-works/p4/v1/web/auth";
import { PANE_OPENS } from "@earendil-works/p4/v1/web/layout";
import { memo, useMemo, useState } from "react";
import type { McpServerKind, McpStatus, McpTool, McpTransport } from "./contract.ts";
import { messages } from "./messages.ts";
import { MCP_FLOW, OAUTH, OAUTH_START_PATH, sameTransport, statusProblem } from "./own.ts";
import styles from "./server-settings.module.css";
import { checkedTransport, draftOf, nameOf } from "./transport-draft.ts";
import { TransportFields, TransportRows } from "./transport-fields.tsx";

/** The tools' sheet. */
const TOOLS_SHEET = "tools";

/** The sign-in's sheet. */
const SIGN_IN_SHEET = "sign-in";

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

/** The sign-in methods an HTTP page offers. */
const HTTP_PAGE_METHODS = [OAUTH];

/** The Settings part: see the file's head. */
export function McpServerSettings({ workspace, thing, held, readOnly }: ThingSettingsProps<typeof McpServerKind>) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	const read = held.can.read;
	const status = useWatch(read?.status);
	const tools = useWatch(read?.tools);
	const source = useWatch(read?.source);
	const text = useMessageText();
	const editing = held.can.edit;
	const transport = useWatch(editing?.transport);
	const signedIn = useWatch(editing?.signedIn);
	const edit = readOnly ? undefined : editing;
	const action = useAction(held);
	// The HTTPS start is authenticated over HTTP to pick up Pi's admitted origin. Both starts go through Edit.
	const forThing = useMemo(() => {
		if (edit === undefined) return undefined;
		const https = location.protocol === "https:";
		return {
			thing,
			start: async (method: string, context: Context) => {
				const token = sessionStorage.getItem(PAGE_SIGN_IN_STORAGE);
				if (!https || method !== OAUTH || token === null) return edit.startSignIn({ method }, context);
				const path = `${OAUTH_START_PATH}/${encodeURIComponent(workspace)}/${encodeURIComponent(thing)}`;
				const response = await fetch(path, {
					method: "POST",
					headers: { Authorization: `Bearer ${token}` },
					signal: context.abortSignal,
				});
				if (!response.ok) throw new Error(t("signInStartFailed"));
				return (await response.json()) as AttemptId;
			},
		};
	}, [edit, thing, workspace, t]);
	if (status === undefined || tools === undefined) return null;
	const problem = statusProblem(status);
	const signIn: SignInRow =
		transport?.kind !== "http" ? "none" : status.kind === "signIn" ? "ask" : signedIn === true ? "again" : "none";
	return (
		<Stack align="stretch" data-mcp-settings gap="small">
			{problem === null ? null : <ProblemLines problem={problem} retrying={status.kind === "failed"} />}
			<RowList>
				<ValueRow
					data={{ ...PANE_OPENS, "data-mcp-tools-open": "" }}
					label={t("tools")}
					onChoose={() => sheet.open(TOOLS_SHEET)}
					value={String(tools.length)}
				/>
			</RowList>
			{source === undefined || source === null ? null : (
				<Text className={styles.muted} data-mcp-source>
					{t("signedInThrough", text(source.label))}
				</Text>
			)}
			{edit === undefined || source === undefined || source === null ? null : (
				<Reconnecting edit={edit} held={held} />
			)}
			{readOnly && source === null && transport !== undefined && transport !== null ? (
				<TransportRows transport={transport} />
			) : null}
			{edit === undefined || source !== null || transport === undefined || transport === null ? null : (
				<Editing
					edit={edit}
					held={held}
					onSignIn={() => sheet.open(SIGN_IN_SHEET)}
					signIn={signIn}
					transport={transport}
				/>
			)}
			{edit !== undefined && transport?.kind === "http" && sheet.isOpen(SIGN_IN_SHEET) ? (
				<SheetFrame onClose={sheet.close} title={t("signInAction")}>
					<SignInForm
						flow={MCP_FLOW}
						forThing={forThing}
						// A page not served over HTTPS has no HTTPS return: its browser method returns locally already.
						methods={location.protocol === "https:" ? undefined : HTTP_PAGE_METHODS}
						name={nameOf(transport)}
						onDone={async (attempt) => {
							const signed = await action.run((ctx) => edit.signIn({ attempt }, ctx));
							if (signed.kind === "done") sheet.close();
						}}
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

/** The server as the Settings part holds it: what its calls act on. */
type HeldServer = Held<typeof McpServerKind.contract>;

/**
 * Which sign-in rows Settings shows: Sign in (the server asks for one), Sign in again with Sign out (one is kept), or
 * none.
 */
type SignInRow = "ask" | "again" | "none";

/** How the server is reached, Save once changed, the sign-in's rows (`signIn`, opening with `onSignIn`), Reconnect. */
function Editing({
	edit,
	held,
	transport,
	signIn,
	onSignIn,
}: {
	readonly edit: Edit;
	readonly held: HeldServer;
	readonly transport: McpTransport;
	readonly signIn: SignInRow;
	readonly onSignIn: () => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction(held);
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
				{signIn === "none" ? null : (
					<ActionRow
						data={{ ...PANE_OPENS, "data-mcp-sign-in": signIn }}
						Icon={KeyIcon}
						label={t(signIn === "ask" ? "signInAction" : "signInAgainAction")}
						onChoose={onSignIn}
					/>
				)}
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

/** Reconnect alone, for a server whose address and sign-in its source keeps. */
function Reconnecting({ edit, held }: { readonly edit: Edit; readonly held: HeldServer }) {
	const { t } = useMessages(messages);
	const action = useAction(held);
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
