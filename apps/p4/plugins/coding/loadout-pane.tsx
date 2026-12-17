// The session's Settings side view, with a summary and one detail at a time.

import { Button, Stack } from "@earendil-works/elanor-react";
import { idOf, type SessionId, type ThingListRow } from "@earendil-works/p4/v1";
import { PortsKind, messages as portMessages } from "@earendil-works/p4/v1/ports";
import { ModelProviderV5, messages as providerMessages } from "@earendil-works/p4/v1/providers";
import { SubagentToolsKind, messages as subagentMessages } from "@earendil-works/p4/v1/subagents";
import { CODING_TOOLS, type CodingTool, CodingToolsKind, messages as toolsMessages } from "@earendil-works/p4/v1/tools";
import {
	BuildIcon,
	ConfirmPopover,
	ErrorLine,
	type Held,
	LanIcon,
	overrideStateOf,
	RowHeading,
	RowList,
	RowNote,
	SettingsIcon,
	SwitchRow,
	useAction,
	useLinks,
	useLocate,
	useMakeIn,
	useManagedThings,
	useMessages,
	useNames,
	useThing,
	useWorkspace,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { type SidePartProps, sidePart } from "@earendil-works/p4/v1/web/transcript";
import { SessionSettingsPart } from "./contract.web.ts";
import { PortForwardSettingsScreen, PortForwardsSettingsRow, PortForwardsSettingsScreen } from "./loadout-forwards.tsx";
import { LoadoutHeader } from "./loadout-header.tsx";
import { KnowledgeRows, KnowledgeScreen } from "./loadout-knowledge.tsx";
import { LocationSettingsRow, LocationSettingsScreen } from "./loadout-location.tsx";
import { McpFilesDetail, McpServerDetail, McpSettingsList, McpSettingsRow } from "./loadout-mcp.tsx";
import { McpSettingsMake } from "./loadout-mcp-make.tsx";
import { ModelSettingsRow, ModelSettingsScreen } from "./loadout-model.tsx";
import {
	ModelProviderSettingsScreen,
	ModelProvidersSettingsRow,
	ModelProvidersSettingsScreen,
} from "./loadout-providers.tsx";
import { type LoadoutPage, loadoutRoute } from "./loadout-route.ts";
import { SubagentsSettingsRow, SubagentsSettingsScreen } from "./loadout-subagents.tsx";
import { SessionMakeScreen, SessionWorkspaceRows, SessionWorkspaceScreen } from "./loadout-workspace.tsx";
import { messages } from "./messages.ts";

/** All levels of Session Settings remain in the same side tab. */
function LoadoutPane(props: SidePartProps<LoadoutPage>) {
	return (
		<Stack align="stretch" data-coding-loadout={props.route.value.kind} gap="small">
			<LoadoutScreen {...props} />
		</Stack>
	);
}

/** The addressed screen and its parent navigation. */
function LoadoutScreen({ session, route }: SidePartProps<LoadoutPage>) {
	const { t } = useMessages(messages);
	const { t: toolsText } = useMessages(toolsMessages);
	const { t: ports } = useMessages(portMessages);
	const { t: providers } = useMessages(providerMessages);
	const { t: subagents } = useMessages(subagentMessages);
	const links = useLinks();
	const overview = () => route.replace({ kind: "overview" });
	const returnToMcp = () => route.replace({ kind: "mcp" });
	const toPorts = () => route.replace({ kind: "port-forwards" });
	const toProviders = () => route.replace({ kind: "providers" });
	const page = route.value;
	const settings = t("settings");
	switch (page.kind) {
		case "overview":
			return (
				<>
					<RowHeading>{t("settingsThinksWith")}</RowHeading>
					<RowList>
						<ModelSettingsRow onOpen={() => route.go({ kind: "model" })} session={session} />
						<ModelProvidersSettingsRow onOpen={() => route.go({ kind: "providers" })} session={session} />
					</RowList>
					<RowHeading>{t("loadoutCanUse")}</RowHeading>
					<RowList>
						<CodingToolsPane session={session} route={route} />
						<McpSettingsRow onChoose={() => route.go({ kind: "mcp" })} session={session} />
						<SubagentsSettingsRow onOpen={() => route.go({ kind: "subagents" })} session={session} />
					</RowList>
					<RowHeading>{t("settingsKnows")}</RowHeading>
					<RowList>
						<KnowledgeRows onOpen={(kind) => route.go({ kind })} session={session} />
					</RowList>
					<RowHeading>{t("settingsWorksOn")}</RowHeading>
					<RowList>
						<LocationSettingsRow onOpen={() => route.go({ kind: "location" })} session={session} />
						<PortForwardsSettingsRow onOpen={() => route.go({ kind: "port-forwards" })} session={session} />
					</RowList>
					<SessionWorkspaceRows onOpen={route.go} />
				</>
			);
		case "model":
			return <ModelSettingsScreen backLabel={settings} onBack={overview} session={session} />;
		case "providers":
			return (
				<ModelProvidersSettingsScreen
					backLabel={settings}
					onBack={overview}
					onNew={() => route.go({ kind: "make", scope: "providers" })}
					onProvider={(thing) => route.go({ kind: "provider", thing })}
					session={session}
				/>
			);
		case "provider":
		case "provider-section":
			return (
				<ModelProviderSettingsScreen
					backLabel={providers("modelProviders")}
					onBack={
						page.kind === "provider" ? toProviders : () => route.replace({ kind: "provider", thing: page.thing })
					}
					onSection={(section) => route.go({ kind: "provider-section", thing: page.thing, section })}
					section={page.kind === "provider-section" ? page.section : undefined}
					session={session}
					thing={page.thing}
				/>
			);
		case "subagents":
			return (
				<SubagentsSettingsScreen
					backLabel={settings}
					onBack={overview}
					onMake={() => route.go({ kind: "make", scope: "subagents", chosen: SubagentToolsKind.name })}
					session={session}
				/>
			);
		case "location":
			return <LocationSettingsScreen backLabel={settings} onBack={overview} session={session} />;
		case "port-forwards":
			return (
				<PortForwardsSettingsScreen
					backLabel={settings}
					onBack={overview}
					onForward={(machine, forward) => route.go({ kind: "port-forward", machine, forward })}
					onMake={() => route.go({ kind: "make", scope: "port-forwards", chosen: PortsKind.name })}
					session={session}
				/>
			);
		case "port-forward":
			return (
				<PortForwardSettingsScreen
					backLabel={ports("kindTitle")}
					forward={page.forward}
					machine={page.machine}
					onBack={toPorts}
					session={session}
				/>
			);
		case "instructions":
		case "agents-files":
		case "skills":
		case "templates":
			return (
				<KnowledgeScreen
					onBack={overview}
					onMade={route.replace}
					onOpen={route.go}
					page={{ kind: page.kind }}
					session={session}
				/>
			);
		case "knowledge-thing":
		case "knowledge-make":
			return (
				<KnowledgeScreen
					onBack={() =>
						route.replace(
							page.kind === "knowledge-make" && page.category === "instructions" && page.overrides !== undefined
								? { kind: "knowledge-thing", category: page.category, thing: page.overrides }
								: { kind: page.category },
						)
					}
					onMade={route.replace}
					onOpen={route.go}
					page={page}
					session={session}
				/>
			);
		case "disabled":
		case "things":
		case "share":
		case "manage":
		case "thing": {
			const parent =
				page.kind === "thing" || page.kind === "disabled"
					? "things"
					: page.kind === "things"
						? "manage"
						: "overview";
			return (
				<SessionWorkspaceScreen
					onBack={() => route.replace({ kind: parent })}
					onNew={() => route.go({ kind: "make", scope: "things" })}
					onOpen={route.go}
					page={page.kind === "thing" ? { kind: page.kind, thing: page.thing } : { kind: page.kind }}
					session={session}
				/>
			);
		}
		case "make": {
			const scope = {
				things: { label: t("settingsThings"), filter: undefined },
				providers: { label: providers("modelProviders"), filter: ModelProviderV5 },
				"port-forwards": { label: ports("kindTitle"), filter: PortsKind },
				subagents: { label: subagents("kindTitle"), filter: SubagentToolsKind },
			}[page.scope];
			const back =
				page.chosen !== undefined && (page.scope === "things" || page.scope === "providers")
					? { ...page, chosen: undefined }
					: ({ kind: page.scope } as const);
			return (
				<SessionMakeScreen
					backLabel={scope.label}
					chosen={page.chosen}
					filter={scope.filter}
					group={page.group}
					onAdded={(added) => {
						if (added.kind === "workspace") links.replace(added);
						else if (page.scope === "things") route.replace({ kind: "thing", thing: added.thing });
						else if (page.scope === "providers") route.replace({ kind: "provider", thing: added.thing });
						else route.replace({ kind: page.scope });
					}}
					onBack={() =>
						route.replace(
							page.group !== undefined && page.chosen === undefined ? { kind: "make", scope: page.scope } : back,
						)
					}
					onChoose={(chosen) => route.go({ ...page, chosen })}
					onGroup={(group) => route.go({ ...page, group })}
					session={session}
					stepBackLabel={
						page.scope === "things" || page.scope === "providers" ? t("settingsNewHere") : scope.label
					}
				/>
			);
		}
		case "coding-tools":
			return (
				<>
					<LoadoutHeader
						Icon={BuildIcon}
						backLabel={t("settings")}
						onBack={overview}
						subtitle={toolsText("toolsNote")}
						title={toolsText("kindTitle")}
					/>
					<CodingToolsPane session={session} route={route} />
				</>
			);
		case "mcp":
			return (
				<>
					<LoadoutHeader
						Icon={LanIcon}
						backLabel={t("settings")}
						onBack={overview}
						subtitle={t("loadoutMcpNote")}
						title={t("loadoutMcp")}
					/>
					<McpSettingsList
						onFiles={() => route.go({ kind: "mcp-files" })}
						onNew={() => route.go({ kind: "mcp-new" })}
						onServer={(thing) => route.go({ kind: "mcp-server", thing })}
						session={session}
					/>
				</>
			);
		case "mcp-new":
			return (
				<>
					<LoadoutHeader
						Icon={LanIcon}
						backLabel={t("loadoutMcp")}
						onBack={returnToMcp}
						title={t("loadoutMcpNewTitle")}
					/>
					<McpSettingsMake key={session} onMade={returnToMcp} session={session} />
				</>
			);
		case "mcp-server":
			return (
				<McpServerDetail
					onBack={returnToMcp}
					screen={{ kind: "server", onTools: () => route.go({ kind: "mcp-tools", thing: page.thing }) }}
					session={session}
					thing={page.thing}
				/>
			);
		case "mcp-tools":
			return (
				<McpServerDetail
					onBack={() => route.replace({ kind: "mcp-server", thing: page.thing })}
					screen={{ kind: "tools" }}
					session={session}
					thing={page.thing}
				/>
			);
		case "mcp-files":
			return <McpFilesDetail onBack={returnToMcp} session={session} />;
	}
}

const TOOL_READ = ["disabled"] as const;
const MAKES = ["makes"] as const;
const NONE = [] as const;
const NO_ACTIONS = { move: false, hide: false };
const TOOL_LABEL = {
	read: "toolRead",
	write: "toolWrite",
	edit: "toolEdit",
	bash: "toolBash",
} as const satisfies Record<CodingTool, string>;

/** Reads the effective coding tools at the session and opens their detail within the Settings tab. */
function CodingToolsPane({ session, route }: Pick<SidePartProps<LoadoutPage>, "session" | "route">) {
	const { t, locale } = useMessages(messages);
	const { t: toolsText } = useMessages(toolsMessages);
	const names = useNames();
	const listed = useManagedThings(session, { kind: CodingToolsKind });
	const state =
		listed.kind === "ready" ? overrideStateOf(listed.rows, CodingToolsKind.name, NONE, NO_ACTIONS) : undefined;
	const effective = state?.inEffect;
	const thing = effective === undefined ? undefined : idOf(CodingToolsKind, effective);
	const tools = useThing(CodingToolsKind, session, thing, TOOL_READ);
	const here = state?.here === true;
	const inherited = state?.after;
	const from = (here ? inherited : effective)?.from;
	const located = useLocate(
		route.value.kind === "overview" || from === null || from === undefined
			? undefined
			: { kind: "workspace", workspace: session },
	);
	const owner = located.kind === "ready" ? located.path.find((step) => step.workspace === from) : undefined;
	const ownerName = owner === undefined ? undefined : names.place(owner.kind, owner.name);
	const source =
		ownerName === undefined
			? t(here && inherited === undefined ? "loadoutHere" : "loadoutInherited")
			: t("loadoutFrom", ownerName);
	const error = listed.kind === "failed" ? listed.error : tools.kind === "failed" ? tools.error : undefined;
	const loading = listed.kind === "loading" || (thing !== undefined && tools.kind === "loading");
	const empty = listed.kind === "ready" && !listed.rows.some((row) => row.blocked === null && !row.hidden);
	const note = t(loading ? "loading" : empty ? "loadoutNoTools" : "notAvailable");
	if (route.value.kind === "overview") {
		return (
			<ValueRow
				data={{ "data-loadout-coding-tools": "" }}
				Icon={BuildIcon}
				label={toolsText("kindTitle")}
				onChoose={() => route.go({ kind: "coding-tools" })}
				value={
					tools.kind === "ready"
						? (CODING_TOOLS.length - tools.held.data.disabled.length).toLocaleString(locale)
						: t(loading ? "loading" : empty ? "loadoutNoneActive" : "notAvailable")
				}
			/>
		);
	}
	if (error !== undefined) return <ErrorLine text={error} />;
	if (tools.kind !== "ready" || state === undefined) return <RowNote>{note}</RowNote>;
	return (
		<CodingToolsDetail
			here={here}
			held={tools.held}
			inherited={inherited}
			local={state.mine}
			session={session}
			source={source}
		/>
	);
}

/** The first change to inherited tools copies their switches into an override at this session. */
function CodingToolsDetail({
	here,
	held,
	inherited,
	local,
	session,
	source,
}: {
	readonly here: boolean;
	readonly held: Held<typeof CodingToolsKind.contract, typeof TOOL_READ>;
	readonly inherited: ThingListRow | undefined;
	readonly local: ThingListRow | undefined;
	readonly session: SessionId;
	readonly source: string;
}) {
	const { t } = useMessages(messages);
	const { t: toolsText } = useMessages(toolsMessages);
	const makeIn = useMakeIn();
	const workspace = useWorkspace(local === undefined ? session : undefined, MAKES);
	const mayMake = workspace.kind === "ready" && workspace.held.data.makes.includes(CodingToolsKind.name);
	const edit = here ? held.can.edit : undefined;
	const action = useAction(here ? held : workspace.kind === "ready" ? workspace.held : undefined);
	const above = useThing(
		CodingToolsKind,
		session,
		here && inherited !== undefined ? idOf(CodingToolsKind, inherited) : undefined,
		TOOL_READ,
	);
	const restoreAt = useWorkspace(here && inherited !== undefined ? session : undefined, NONE);
	const move = restoreAt.kind === "ready" ? restoreAt.held.can.move : undefined;
	const inheritedOff = above.kind === "ready" ? above.held.data.disabled : undefined;
	const off = held.data.disabled;
	const onChange =
		edit === undefined && !mayMake
			? undefined
			: (tool: CodingTool, on: boolean) => {
					if (edit !== undefined) {
						void action.run((ctx) => edit.switchTool({ tool, on }, ctx));
						return;
					}
					const disabled = CODING_TOOLS.filter((name) => (name === tool ? !on : off.includes(name)));
					void action.run((ctx) =>
						makeIn(session, CodingToolsKind, { name: toolsText("kindTitle"), input: { disabled } }, ctx),
					);
				};
	return (
		<div aria-busy={action.pending} data-loadout-coding-detail="">
			<RowHeading>
				<span data-loadout-source="">{source}</span>
			</RowHeading>
			<RowList>
				{CODING_TOOLS.map((tool) => {
					const disabled = off.includes(tool);
					const disabledHere =
						here && disabled && (inherited === undefined || inheritedOff?.includes(tool) === false);
					return (
						<SwitchRow
							key={tool}
							checked={!disabled}
							data={{ "data-loadout-tool": tool }}
							description={disabledHere ? t("hiddenHere") : tool === "bash" ? "bash" : undefined}
							disabled={action.pending}
							label={toolsText(TOOL_LABEL[tool])}
							onChange={onChange === undefined ? undefined : (on) => onChange(tool, on)}
						/>
					);
				})}
			</RowList>
			{move !== undefined && local !== undefined && !local.fixed && local.kept === null ? (
				<ConfirmPopover
					act={t("loadoutUseInherited")}
					onConfirm={async (ctx) => {
						await move.removeThing({ thing: local.thing }, ctx);
					}}
					text={t("loadoutUseInheritedNote")}
					title={t("loadoutUseInheritedTitle")}
					trigger={
						<Button
							data-loadout-use-inherited=""
							density="compact"
							disabled={action.pending}
							hierarchy="tertiary"
						>
							{t("loadoutUseInherited")}
						</Button>
					}
				/>
			) : null}
			<ErrorLine text={action.error} />
		</div>
	);
}

/** Settings opens as a single view inside the session. */
export const loadoutPart = sidePart({
	token: SessionSettingsPart,
	title: messages.message("settings"),
	icon: SettingsIcon,
	component: LoadoutPane,
	route: loadoutRoute,
});
