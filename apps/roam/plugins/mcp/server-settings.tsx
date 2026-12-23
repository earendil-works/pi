// MCP server Settings: status, tools, connection actions and configuration. One Save writes the alias and transport.
// A config file fixes the transport but leaves the alias, sign-in and Reconnect available. A managed server instead
// uses its source's address and sign-in, with a link to Radius Settings when the reader can open it.

import { Button, Chip, CodeSnippet, CopyButton, Form, Notice, Stack, Text } from "@earendil-works/elanor-react";
import { type Context, type KeptFrom, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { AttemptId } from "@earendil-works/pi-roam/v1/auth";
import { RadiusAccount, messages as radiusMessages } from "@earendil-works/pi-roam/v1/radius";
import {
	type Access,
	type Action,
	ActionRow,
	ErrorLine,
	InputRow,
	LogoutIcon,
	PlugConnectIcon,
	RefreshIcon,
	RowHeading,
	RowList,
	RowNote,
	RowSheet,
	TextRow,
	type ThingSettingsProps,
	useAction,
	useLinks,
	useMessages,
	useMessageText,
	useThings,
	useWatch,
	useWorkspace,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { memo, useCallback, useMemo, useState } from "react";
import type { McpServerId, McpServerKind, McpStatus, McpTool, McpTransport } from "./contract.ts";
import { messages } from "./messages.ts";
import { asksSignIn, MCP_FLOW, sameTransport, statusProblem } from "./own.ts";
import styles from "./server-settings.module.css";
import { type SignInAsk, SignInRow } from "./sign-in-row.tsx";
import { checkedTransport, draftOf, nameOf } from "./transport-draft.ts";
import { TransportFields, TransportRows } from "./transport-fields.tsx";

/** The status line under the server's name: see the file's head. */
export function McpServerStatus({ held }: ThingSettingsProps<typeof McpServerKind>) {
	const read = held.can.read;
	const status = useWatch(read?.status);
	const tools = useWatch(read?.tools);
	if (status === undefined || tools === undefined) return null;
	return <StatusLine count={tools.length} status={status.kind} />;
}

const statusSemantics = {
	signIn: "warning",
	failed: "negative",
} as const;

/** A connection's status in one line, with its tool count when connected. */
export function StatusLine({ status, count }: { readonly status: McpStatus["kind"]; readonly count: number }) {
	const { t } = useMessages(messages);
	if (status === "connecting" || status === "connected") {
		return (
			<Text data-mcp-status={status}>
				<span aria-hidden="true" className={styles.dot} data-status={status} />
				{status === "connected" ? t("connectedTools", count) : t("connecting")}
			</Text>
		);
	}
	return (
		<Chip.Root data-mcp-status={status} density="compact" semantic={statusSemantics[status]} variant="soft">
			<Chip.Label>{t(status)}</Chip.Label>
		</Chip.Root>
	);
}

// Read exposes the source's label, not its server-side ID. Match the registered message, not translated text.
// `kept` identifies a config file, not a sign-in source.
const RADIUS_SOURCE = radiusMessages.message("mcpSource");

/** The Settings part: see the file's head. */
export function McpServerSettings({ thing, held, readOnly, kept }: ThingSettingsProps<typeof McpServerKind>) {
	const { t } = useMessages(messages);
	const [showTools, setShowTools] = useState(false);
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
	const connection = useAction(edit);
	const saving = useAction(edit);
	if (status === undefined || tools === undefined || alias === undefined) return null;
	const configuration = source === null ? (transport ?? null) : null;
	const signIn: SignInAsk =
		configuration?.kind !== "http" ? "none" : asksSignIn(status) ? "ask" : signedIn === true ? "again" : "none";
	return (
		<Stack align="stretch" data-mcp-settings gap="small">
			<RowList>
				<ValueRow
					data={{ "data-mcp-tools-open": "" }}
					label={t("tools")}
					onChoose={() => setShowTools(true)}
					value={String(tools.length)}
				/>
			</RowList>
			<ConnectionNotice status={status} />
			{source === undefined || source === null ? null : (
				<>
					<RowNote data={{ "data-mcp-source": "" }}>{t("managedBy", text(source.label))}</RowNote>
					{source.label.namespace === RADIUS_SOURCE.namespace && source.label.key === RADIUS_SOURCE.key ? (
						<GlobalRadius />
					) : null}
				</>
			)}
			{edit === undefined || source === undefined || (source === null && configuration === null) ? null : (
				<ConnectionActions
					action={connection}
					disabled={saving.pending}
					edit={edit}
					signIn={signIn}
					thing={thing}
					transport={configuration}
				/>
			)}
			{configuration === null ? null : (
				<Stack align="stretch" gap="small">
					<RowHeading>{t("configuration")}</RowHeading>
					{edit === undefined ? (
						<>
							<TransportRows transport={configuration} />
							<RowList>
								<ValueRow
									data={{ "data-mcp-alias": "" }}
									label={t("alias")}
									value={alias === "" ? t("aliasPlaceholder") : alias}
								/>
							</RowList>
						</>
					) : (
						<ConfigurationEditor
							action={saving}
							alias={alias}
							disabled={connection.pending}
							edit={edit}
							kept={kept}
							transport={configuration}
						/>
					)}
				</Stack>
			)}
			{showTools ? (
				<RowSheet
					Icon={PlugConnectIcon}
					line={<StatusLine count={tools.length} status={status.kind} />}
					onClose={() => setShowTools(false)}
					title={t("tools")}
				>
					{() => <ToolList tools={tools} />}
				</RowSheet>
			) : null}
		</Stack>
	);
}

/** A shared server can be visible outside Global. Only list accounts for readers present there. */
function GlobalRadius() {
	const hold = useWorkspace(PI_WORKSPACE, ["info"]);
	const info = hold.kind === "ready" ? hold.held.data.info : undefined;
	return info?.present === true ? <OpenRadius pi={info.workspace} /> : null;
}

/** The Global listing only returns the Radius account if this reader can open it. */
function OpenRadius({ pi }: { readonly pi: WorkspaceId }) {
	const { t } = useMessages(radiusMessages);
	const links = useLinks();
	const accounts = useThings(pi, { kind: RadiusAccount });
	const account = accounts.kind === "ready" ? accounts.rows[0] : undefined;
	return account === undefined ? null : (
		<RowList>
			<ValueRow
				data={{ "data-mcp-account": "" }}
				label={t("openSettings")}
				href={links.href({ kind: "thing", workspace: pi, thing: account.thing }, { kind: "settings" })}
			/>
		</RowList>
	);
}

/** A connection problem beyond the sign-in requirement already shown by the status and action. */
export function ConnectionNotice({ status }: { readonly status: McpStatus }) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const problem = statusProblem(status);
	if (problem === null) return null;
	const { message, details } = problem;
	if (message.namespace === messages.namespace && message.key === "signInNeeded") return null;
	const title = text(message);
	return (
		<Notice.Root
			data-mcp-problem={message.key}
			live={false}
			semantic={status.kind === "signIn" ? "warning" : "negative"}
		>
			<Notice.Icon />
			{details === "" ? (
				<Notice.Title>{title}</Notice.Title>
			) : (
				<Notice.Trigger data-mcp-details-toggle>{title}</Notice.Trigger>
			)}
			{status.kind === "failed" ? <Notice.Count>{t("retrying")}</Notice.Count> : null}
			{details === "" ? null : (
				<Notice.Detail>
					<Stack align="start" gap="xxSmall">
						<CodeSnippet data-mcp-details>{details}</CodeSnippet>
						<CopyButton aria-label={t("details")} copiedLabel={t("copied")} value={details} />
					</Stack>
				</Notice.Detail>
			)}
		</Notice.Root>
	);
}

/** The server as Edit gives it. */
type Edit = Access<typeof McpServerKind.contract, "edit">;

/**
 * The transport (read only for one `kept` from a file) and alias share one save action.
 */
function ConfigurationEditor({
	action,
	disabled,
	edit,
	transport,
	alias,
	kept,
}: {
	readonly action: Action;
	readonly disabled: boolean;
	readonly edit: Edit;
	readonly transport: McpTransport;
	readonly alias: string;
	readonly kept: KeptFrom | null;
}) {
	const { t } = useMessages(messages);
	// Follow the saved transport while there is no draft.
	const [editedTransport, setEditedTransport] = useState<ReturnType<typeof draftOf>>();
	const [editedAlias, setEditedAlias] = useState<string>();
	const [showTransportError, setShowTransportError] = useState(false);
	const saved = useMemo(() => draftOf(transport), [transport]);
	const draft = editedTransport ?? saved;
	const checked = useMemo(() => checkedTransport(draft), [draft]);
	const nextAlias = editedAlias?.trim();
	const aliasChanged = nextAlias !== undefined && nextAlias !== alias;
	const transportChanged =
		kept === null &&
		editedTransport !== undefined &&
		(checked.kind === "missing" || !sameTransport(checked.transport, transport));
	const changed = aliasChanged || transportChanged;
	const save = async () => {
		if (!changed || disabled || action.pending) return;
		if (transportChanged && checked.kind === "missing") {
			setShowTransportError(true);
			return;
		}
		setShowTransportError(false);
		await action.run(async (ctx) => {
			// Changing the transport can reconnect the server. Write the alias first and clear each draft only on success.
			if (aliasChanged) {
				await edit.setAlias({ alias: nextAlias }, ctx);
				setEditedAlias((now) => (now === editedAlias ? undefined : now));
			}
			if (transportChanged && checked.kind === "ready") {
				await edit.setTransport({ transport: checked.transport }, ctx);
				setEditedTransport((now) => (now === editedTransport ? undefined : now));
			}
		});
	};
	return (
		<Form aria-label={t("configuration")} onFormSubmit={() => void save()}>
			<Stack align="stretch" gap="small">
				{kept === null ? (
					<>
						<TransportFields onChange={setEditedTransport} value={draft} />
						<ErrorLine text={showTransportError && checked.kind === "missing" ? t(checked.key) : undefined} />
					</>
				) : (
					// Read only: the Settings face's kept line says where it is set.
					<div data-mcp-kept={kept.layer}>
						<TransportRows transport={transport} />
					</div>
				)}
				<RowList>
					<InputRow
						data={{ "data-mcp-alias": "" }}
						label={t("alias")}
						onChange={setEditedAlias}
						placeholder={t("aliasPlaceholder")}
						value={editedAlias ?? alias}
					/>
				</RowList>
				<RowNote>{t("aliasLine")}</RowNote>
				<ErrorLine text={action.error} />
				<Stack align="end">
					<Button data-mcp-save disabled={!changed || disabled} pending={action.pending} type="submit">
						{t("save")}
					</Button>
				</Stack>
			</Stack>
		</Form>
	);
}

/** Actions on the saved connection, shown alongside its status. */
function ConnectionActions({
	action,
	disabled,
	edit,
	signIn,
	thing,
	transport,
}: {
	readonly action: Action;
	readonly disabled: boolean;
	readonly edit: Edit;
	readonly signIn: SignInAsk;
	readonly thing: McpServerId;
	readonly transport: McpTransport | null;
}) {
	const { t } = useMessages(messages);
	return (
		<>
			{transport?.kind !== "http" || signIn === "none" ? null : (
				<SignIn edit={edit} signIn={signIn} thing={thing} transport={transport} />
			)}
			<RowList>
				{signIn === "again" ? (
					<ActionRow
						data={{ "data-mcp-sign-out": "" }}
						disabled={disabled || action.pending}
						Icon={LogoutIcon}
						label={t("signOut")}
						onChoose={() => action.run((ctx) => edit.signOut({}, ctx))}
					/>
				) : null}
				<ActionRow
					data={{ "data-mcp-reconnect": "" }}
					disabled={disabled || action.pending}
					Icon={RefreshIcon}
					label={t("reconnect")}
					onChoose={() => action.run((ctx) => edit.reconnect(ctx))}
				/>
			</RowList>
			<ErrorLine text={action.error} />
		</>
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

/**
 * The tools the server lists, each its name (or title) and description. Memoized, and each tool's row by its fields:
 * an open sheet doesn't draw its tools again while only the connection changes, nor an unchanged tool when one changes
 * (a file server's status arrives as new objects with every change).
 */
export const ToolList = memo(function ToolList({ tools }: { readonly tools: readonly McpTool[] }) {
	const { t } = useMessages(messages);
	if (tools.length === 0) return <Text>{t("noTools")}</Text>;
	return (
		<RowList>
			{tools.map(({ name, title, description }) => (
				<ToolRow description={description} key={name} name={name} title={title} />
			))}
		</RowList>
	);
});

/** One tool: its title (else its name) and its description. */
const ToolRow = memo(function ToolRow({ name, title, description }: McpTool) {
	const label = title === "" ? name : title;
	return (
		<TextRow
			data={{ "data-mcp-tool": name }}
			empty=""
			text={description === "" ? label : `${label}\n${description}`}
			whole
		/>
	);
});
