// MCP server Settings: status, tools, connection actions and configuration (`configuration-editor.tsx`); on top, for a
// service that takes only the person's own app, the walkthrough to its sign-in (`service-setup.tsx`), as the fields
// stand. A config file fixes the transport but leaves the own app's secret, the alias, sign-in and Reconnect available.
// A managed server instead uses its source's address and sign-in, with a link to Radius Settings when the reader can
// open it.

import { Chip, CodeSnippet, CopyButton, Notice, Stack, Text } from "@earendil-works/elanor-react";
import { type Context, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { AttemptId } from "@earendil-works/pi-roam/v1/auth";
import { RadiusAccount, messages as radiusMessages } from "@earendil-works/pi-roam/v1/radius";
import {
	type Access,
	type Action,
	ActionRow,
	ErrorLine,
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
import { memo, useCallback, useId, useState } from "react";
import { ConfigurationEditor } from "./configuration-editor.tsx";
import type { McpServerId, McpServerKind, McpStatus, McpTool, McpTransport, McpTransportInput } from "./contract.ts";
import { messages } from "./messages.ts";
import { asksSignIn, MCP_FLOW, needsApp, sameApp, sameTransport, statusProblem } from "./own.ts";
import styles from "./server-settings.module.css";
import { ServiceSetup, ServiceSignIn, type SetupEnd, type SetupSave } from "./service-setup.tsx";
import { serviceOf } from "./services.ts";
import { type SignInAsk, SignInRow } from "./sign-in-row.tsx";
import { checkedTransport, draftOf, nameOf, serviceOfDraft, type TransportDraft } from "./transport-draft.ts";
import { TransportRows } from "./transport-fields.tsx";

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
	const secretSet = useWatch(editing?.clientSecretSet) === true;
	const edit = readOnly ? undefined : editing;
	const connection = useAction(edit);
	const saving = useAction(edit);
	// The transport typed and not saved yet (`undefined`: none, the saved one is followed).
	const [edited, setEdited] = useState<TransportDraft>();
	const form = useId();
	// Whether the whole walkthrough shows, and what the person's own last save wrote (see `needed` below).
	const [walking, setWalking] = useState(false);
	const [ownSave, setOwnSave] = useState<McpTransportInput>();
	if (status === undefined || tools === undefined || alias === undefined) return null;
	const configuration = source === null ? (transport ?? null) : null;
	const signIn: SignInAsk =
		configuration?.kind !== "http" || needsApp(configuration)
			? "none"
			: asksSignIn(status)
				? "ask"
				: signedIn === true
					? "again"
					: "none";
	const draft = configuration === null ? undefined : (edited ?? draftOf(configuration));
	const service = edit === undefined || draft === undefined ? undefined : serviceOfDraft(draft);
	// The whole walkthrough shows where the saved server is no such service's yet, or names no app; then it stays
	// until the person's own save (`ownSave`, what it wrote) or a connection, so nothing moves under her as others save.
	const needed =
		service !== undefined &&
		configuration !== null &&
		(configuration.kind !== "http" || serviceOf(configuration.url) !== service || needsApp(configuration));
	const ended =
		status.kind === "connected" ||
		(ownSave !== undefined && configuration !== null && sameApp(ownSave, configuration));
	if (needed !== walking && (needed || ended)) setWalking(needed);
	const whole = service !== undefined && (needed || (kept === null && walking && !ended));
	const end =
		service === undefined || configuration === null || draft === undefined
			? undefined
			: endOf(configuration, draft, status, whole, { form, pending: saving.pending });
	const clientIdAbove = whole && kept === null;
	return (
		<Stack align="stretch" data-mcp-settings gap="small">
			{service === undefined || end === undefined || draft === undefined ? null : !whole ? (
				<ServiceSignIn end={end} service={service} />
			) : kept !== null ? (
				<ServiceSetup end={{ kind: "file", kept }} service={service} />
			) : (
				<ServiceSetup
					clientId={{ value: draft.clientId, onChange: (clientId) => setEdited({ ...draft, clientId }) }}
					end={end}
					service={service}
				/>
			)}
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
					signedIn={configuration?.kind === "http" && signedIn === true}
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
							<TransportRows
								secret={
									<ValueRow
										data={{ "data-mcp-client-secret": "" }}
										label={t("clientSecret")}
										value={t(secretSet ? "clientSecretSet" : "clientSecretNotSet")}
									/>
								}
								transport={configuration}
							/>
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
							clientIdAbove={clientIdAbove}
							edited={edited}
							form={form}
							kept={kept}
							onEdit={setEdited}
							onSaved={setOwnSave}
							secretSet={secretSet}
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

/**
 * What is left to a service's sign-in, for a server saved as `saved` with its fields as `draft` and its connection as
 * `status` (`undefined`: nothing). While the walkthrough shows `whole`, it always ends in something.
 */
function endOf(
	saved: McpTransport,
	draft: TransportDraft,
	status: McpStatus,
	whole: boolean,
	form: Pick<SetupSave, "form" | "pending">,
): Extract<SetupEnd, { readonly kind: "save" | "signIn" }> | undefined {
	const checked = checkedTransport(draft);
	const same = checked.kind === "ready" && sameTransport(checked.transport, saved);
	const signIn = whole || asksSignIn(status);
	if (same || (checked.kind === "missing" && !whole)) return signIn ? { kind: "signIn" } : undefined;
	// Another port alone asks nobody to sign in.
	return signIn || (checked.kind === "ready" && !sameApp(checked.transport, saved))
		? { kind: "save", ...form, disabled: checked.kind === "missing" }
		: undefined;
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

/** Actions on the saved connection, shown alongside its status; `signedIn`: a sign-in is kept, whatever the status. */
function ConnectionActions({
	action,
	disabled,
	edit,
	signedIn,
	signIn,
	thing,
	transport,
}: {
	readonly action: Action;
	readonly disabled: boolean;
	readonly edit: Edit;
	readonly signedIn: boolean;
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
				{signedIn ? (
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
			ownApp={transport.oauth !== undefined}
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
