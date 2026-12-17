// The MCP servers in a session's Settings. An inherited server is enabled or disabled at the session's workspace.

import { Button, ButtonLink, Stack, Switch } from "@earendil-works/elanor-react";
import { idOf, type ManagedRow, mayMake, type SessionId, type ThingId, type WorkspaceId } from "@earendil-works/p4/v1";
import { MCP_FILES_KIND, McpServerKind, messages as mcpMessages } from "@earendil-works/p4/v1/mcp";
import {
	ActionRow,
	AddIcon,
	DataObjectIcon,
	ErrorLine,
	inEffectOf,
	LanIcon,
	locatedThing,
	PlugConnectIcon,
	RowHeading,
	RowList,
	RowNote,
	ThingPart,
	useAction,
	useFilePolicy,
	useLinks,
	useLocate,
	useManagedThings,
	useMessages,
	useNames,
	useRegistry,
	useThing,
	useWatch,
	useWorkspace,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { ThingPages } from "@earendil-works/p4/v1/web/kit";
import { McpToolList, McpToolsNavigation, useSessionFileServerNames } from "@earendil-works/p4/v1/web/mcp";
import type { ReactNode } from "react";
import { LoadoutHeader } from "./loadout-header.tsx";
import styles from "./loadout-pane.module.css";
import { messages } from "./messages.ts";

const SETTINGS = { kind: "settings" } as const;
const MAKES = ["makes"] as const;
const SERVER_READ = ["status", "tools"] as const;
const NO_READ = [] as const;
const FILES = { kind: "thing", name: MCP_FILES_KIND } as const;

/** Opens the MCP category and counts the servers enabled in this session. */
export function McpSettingsRow({ session, onChoose }: { readonly session: SessionId; readonly onChoose: () => void }) {
	const { t, locale } = useMessages(messages);
	const pages = useRegistry(ThingPages);
	const servers = useManagedThings(session, { kind: McpServerKind });
	const installed = pages?.get(McpServerKind.name) !== undefined;
	const files = useSessionFileServerNames(installed ? session : undefined);
	if (!installed) return null;
	let value: string | undefined;
	if (servers.kind === "ready") {
		const enabled = new Set(servers.rows.filter(serverApplies).map((row) => row.name));
		for (const name of files) enabled.add(name);
		value = enabled.size.toLocaleString(locale);
	}
	return (
		<ValueRow
			data={{ "data-loadout-mcp": "" }}
			Icon={LanIcon}
			label={t("loadoutMcp")}
			onChoose={onChoose}
			value={value}
		/>
	);
}

/** Lists servers by source and opens their details within the pane. */
export function McpSettingsList({
	session,
	onFiles,
	onNew,
	onServer,
}: {
	readonly session: SessionId;
	readonly onFiles: () => void;
	readonly onNew: () => void;
	readonly onServer: (thing: ThingId) => void;
}) {
	const { t, locale } = useMessages(messages);
	const names = useNames();
	const located = useLocate({ kind: "workspace", workspace: session });
	const pages = useRegistry(ThingPages);
	const servers = useManagedThings(session, { kind: McpServerKind });
	const workspace = useWorkspace(session, MAKES);
	const policy = useFilePolicy(McpServerKind.name);
	const hide = workspace.kind === "ready" ? workspace.held.can.hide : undefined;
	const action = useAction(hide);
	if (servers.kind === "failed") return <ErrorLine text={servers.error} />;
	if (servers.kind === "loading" || pages === undefined) return <RowNote>{t("loading")}</RowNote>;
	if (servers.kind !== "ready" || pages.get(McpServerKind.name) === undefined) {
		return <RowNote>{t("notAvailable")}</RowNote>;
	}
	const places = new Map(
		located.kind === "ready"
			? located.path.map(({ workspace, kind, name }) => [workspace, names.place(kind, name)])
			: [],
	);
	const groups = serversBySource(servers.rows, locale);
	const canMake = workspace.kind === "ready" && mayMake(workspace.held.data.makes, McpServerKind);
	return (
		<Stack align="stretch" aria-busy={action.pending} data-loadout-mcp-list="" gap="small">
			{groups.size === 0 ? <RowNote>{t("loadoutMcpNone")}</RowNote> : null}
			{Array.from(groups, ([from, rows]) => {
				const place = from === null ? undefined : places.get(from);
				const source =
					from === null
						? t("loadoutFromHere")
						: place === undefined
							? t("loadoutInherited")
							: t("loadoutFrom", place);
				return (
					<section aria-label={source} data-loadout-mcp-source="" key={from ?? session}>
						<RowHeading>{source}</RowHeading>
						<RowList>
							{rows.map((row) => {
								const locked = policy === "loading" || (policy?.seed === row.thing && policy.lock !== null);
								return (
									<ServerRow
										disabled={action.pending}
										key={row.thing}
										onOpen={() => onServer(row.thing)}
										onTurn={
											from === null || hide === undefined || locked || row.blocked !== null
												? undefined
												: (shown) =>
														void action.run((ctx) => hide.hideThing({ thing: row.thing, shown }, ctx))
										}
										row={row}
										session={session}
									/>
								);
							})}
						</RowList>
					</section>
				);
			})}
			<ErrorLine text={action.error} />
			<FileServersRow onOpen={onFiles} session={session} />
			{canMake ? (
				<RowList>
					<ActionRow
						data={{ "data-loadout-mcp-new": "" }}
						Icon={AddIcon}
						label={t("loadoutMcpNew")}
						onChoose={onNew}
					/>
				</RowList>
			) : null}
		</Stack>
	);
}

/** Shows the server or its tools. An inherited server is edited only at its source. */
export function McpServerDetail({
	session,
	thing,
	onBack,
	screen,
}: {
	readonly session: SessionId;
	readonly thing: ThingId;
	readonly onBack: () => void;
	readonly screen: { readonly kind: "server"; readonly onTools: () => void } | { readonly kind: "tools" };
}) {
	const { t } = useMessages(messages);
	const { t: mcp } = useMessages(mcpMessages);
	const names = useNames();
	const links = useLinks();
	const located = useLocate({ kind: "thing", workspace: session, thing });
	const row = locatedThing(located);
	const server = row?.kind === McpServerKind.name && row.available && row.letIn ? row : undefined;
	const serverId = server === undefined ? undefined : idOf(McpServerKind, server);
	const owner = located.kind === "ready" ? located.path.find((step) => step.workspace === server?.from) : undefined;
	const ownerName = owner === undefined ? undefined : names.place(owner.kind, owner.name);
	const ownerAt = owner?.present === true ? owner.workspace : undefined;
	// A disabled server cannot be held here. A reader let in at its source can still inspect it there.
	const readAt = server?.hidden === true ? ownerAt : session;
	const reading = useThing(McpServerKind, readAt ?? session, readAt === undefined ? undefined : serverId, NO_READ);
	const read = reading.kind === "ready" ? reading.held.can.read : undefined;
	const showTools = screen.kind === "tools";
	const tools = useWatch(showTools ? read?.tools : undefined);
	const atOwner = useThing(
		McpServerKind,
		ownerAt ?? session,
		showTools || ownerAt === undefined ? undefined : serverId,
		NO_READ,
	);
	const editableAtOwner = atOwner.kind === "ready" && atOwner.held.can.edit !== undefined;
	let details: ReactNode;
	let status: ReactNode;
	if (located.kind === "failed") details = <ErrorLine text={located.error} />;
	else if (reading.kind === "failed") details = <ErrorLine text={reading.error} />;
	else if (
		located.kind === "loading" ||
		(server !== undefined && readAt !== undefined && reading.kind === "loading")
	) {
		details = <RowNote>{t("loading")}</RowNote>;
	} else if (readAt !== undefined && read !== undefined) {
		if (screen.kind === "tools") {
			details = tools === undefined ? <RowNote>{t("loading")}</RowNote> : <McpToolList tools={tools} />;
		} else {
			status = <ThingPart part="Status" thing={thing} workspace={readAt} />;
			details = (
				<McpToolsNavigation.Provider value={screen.onTools}>
					<ThingPart part="Settings" readOnly={server?.from !== null} thing={thing} workspace={readAt} />
				</McpToolsNavigation.Provider>
			);
		}
	} else details = <RowNote>{t("notAvailable")}</RowNote>;
	return (
		<>
			<LoadoutHeader
				Icon={PlugConnectIcon}
				backLabel={showTools ? (server?.name ?? mcp("kindTitle")) : t("loadoutMcp")}
				onBack={onBack}
				status={status}
				subtitle={showTools || ownerName === undefined ? undefined : t("loadoutFrom", ownerName)}
				title={showTools ? mcp("tools") : (server?.name ?? mcp("kindTitle"))}
			/>
			{server?.hidden ? <RowNote>{t("hiddenHere")}</RowNote> : null}
			{details}
			{!showTools && ownerAt !== undefined && ownerName !== undefined && editableAtOwner ? (
				<div>
					<ButtonLink
						data-loadout-mcp-edit-source=""
						density="compact"
						hierarchy="tertiary"
						href={links.href({ kind: "thing", workspace: ownerAt, thing }, SETTINGS)}
					>
						{t("loadoutMcpEditSource", ownerName)}
					</ButtonLink>
				</div>
			) : null}
		</>
	);
}

/** Embeds the effective files setting as seen from this session, so it shows the session's actual file servers. */
export function McpFilesDetail({ session, onBack }: { readonly session: SessionId; readonly onBack: () => void }) {
	const { t } = useMessages(messages);
	const { t: mcp } = useMessages(mcpMessages);
	const files = useManagedThings(session, { kind: FILES });
	const file = files.kind === "ready" ? inEffectOf(files.rows, MCP_FILES_KIND) : undefined;
	return (
		<>
			<LoadoutHeader Icon={DataObjectIcon} backLabel={t("loadoutMcp")} onBack={onBack} title={mcp("filesTitle")} />
			{files.kind === "failed" ? <ErrorLine text={files.error} /> : null}
			{files.kind === "loading" ? <RowNote>{t("loading")}</RowNote> : null}
			{files.kind === "unavailable" ? <RowNote>{t("notAvailable")}</RowNote> : null}
			{files.kind === "ready" && file === undefined ? <RowNote>{mcp("filesNone")}</RowNote> : null}
			{file === undefined ? null : (
				<ThingPart part="Settings" readOnly={file.from !== null} thing={file.thing} workspace={session} />
			)}
		</>
	);
}

/** Groups servers from Global down the workspace path, with the session's own servers last. */
function serversBySource(rows: readonly ManagedRow[], locale: string | undefined) {
	const groups = new Map<WorkspaceId | null, ManagedRow[]>();
	for (const row of rows.toSorted((a, b) => a.level - b.level || a.name.localeCompare(b.name, locale))) {
		const group = groups.get(row.from);
		if (group === undefined) groups.set(row.from, [row]);
		else group.push(row);
	}
	return groups;
}

/** Which servers in the listing can supply tools in this session. */
function serverApplies(row: ManagedRow): boolean {
	return row.available && row.letIn && !row.hidden && row.blocked === null;
}

/** A server's status and two independent controls for opening its detail and enabling it here. */
function ServerRow({
	row,
	session,
	disabled,
	onOpen,
	onTurn,
}: {
	readonly row: ManagedRow;
	readonly session: SessionId;
	readonly disabled: boolean;
	readonly onOpen: () => void;
	readonly onTurn: ((shown: boolean) => void) | undefined;
}) {
	const { t } = useMessages(messages);
	const { t: mcp } = useMessages(mcpMessages);
	const server = useThing(
		McpServerKind,
		session,
		serverApplies(row) ? idOf(McpServerKind, row) : undefined,
		SERVER_READ,
	);
	let description: string | undefined;
	if (row.hidden) description = t("hiddenHere");
	else if (row.blocked !== null || !row.available) description = t("notAvailable");
	else if (server.kind === "ready") {
		const { status, tools } = server.held.data;
		description = status.kind === "connected" ? t("loadoutMcpTools", tools.length) : mcp(status.kind);
	}
	return (
		<ValueRow
			control={
				onTurn === undefined ? undefined : (
					<Switch.Root
						aria-label={t(row.hidden ? "loadoutMcpEnable" : "loadoutMcpDisable", row.name)}
						checked={!row.hidden}
						data-loadout-mcp-switch={row.thing}
						disabled={disabled}
						onCheckedChange={onTurn}
					>
						<Switch.Thumb />
					</Switch.Root>
				)
			}
			data={{ "data-loadout-mcp-server": row.thing }}
			description={description}
			Icon={PlugConnectIcon}
			label={
				row.letIn && row.available ? (
					<Button
						className={styles.inlineName}
						data-loadout-mcp-open=""
						density="compact"
						hierarchy="tertiary"
						onClick={onOpen}
					>
						{row.name}
					</Button>
				) : (
					row.name
				)
			}
		/>
	);
}

/** The effective mcp.json setting opens in the session so its existing view can show this session's file servers. */
function FileServersRow({ session, onOpen }: { readonly session: SessionId; readonly onOpen: () => void }) {
	const { t } = useMessages(messages);
	const { t: mcp } = useMessages(mcpMessages);
	const files = useManagedThings(session, { kind: FILES });
	const file = files.kind === "ready" ? inEffectOf(files.rows, MCP_FILES_KIND) : undefined;
	return (
		<section aria-label={t("loadoutMcpFromFile")}>
			<RowHeading>{t("loadoutMcpFromFile")}</RowHeading>
			{files.kind === "failed" ? <ErrorLine text={files.error} /> : null}
			<RowList>
				<ValueRow
					data={{ "data-loadout-mcp-files": "" }}
					description={file === undefined && files.kind === "ready" ? mcp("filesNone") : undefined}
					Icon={DataObjectIcon}
					label={mcp("filesTitle")}
					onChoose={file === undefined ? undefined : onOpen}
				/>
			</RowList>
		</section>
	);
}
