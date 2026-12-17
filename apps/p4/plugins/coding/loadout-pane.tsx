// The session's Settings side view, with a summary and one detail at a time.

import { Button, Stack } from "@earendil-works/elanor-react";
import { idOf, type SessionId, type ThingId, type ThingListRow } from "@earendil-works/p4/v1";
import { CODING_TOOLS, type CodingTool, CodingToolsKind, messages as toolsMessages } from "@earendil-works/p4/v1/tools";
import {
	BuildIcon,
	ConfirmPopover,
	ErrorLine,
	type Held,
	LanIcon,
	LayersIcon,
	overrideStateOf,
	plugin,
	type RouteShape,
	RowHeading,
	RowList,
	RowNote,
	SwitchRow,
	useAction,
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
import { LoadoutHeader } from "./loadout-header.tsx";
import { McpFilesDetail, McpServerDetail, McpSettingsList, McpSettingsRow } from "./loadout-mcp.tsx";
import { McpSettingsMake } from "./loadout-mcp-make.tsx";
import { messages } from "./messages.ts";

type LoadoutPage =
	| { readonly kind: "overview" | "coding-tools" | "mcp" | "mcp-new" | "mcp-files" }
	| { readonly kind: "mcp-server"; readonly thing: ThingId };

/** Loadout's address inside one session tab. */
const loadoutRoute: RouteShape<LoadoutPage> = {
	parse: (piece) => {
		if (piece.length === 0) return { value: { kind: "overview" }, inner: [] };
		if (piece.length === 1 && (piece[0] === "coding-tools" || piece[0] === "mcp")) {
			return { value: { kind: piece[0] }, inner: [] };
		}
		if (piece[0] !== "mcp") return undefined;
		if (piece.length === 2 && piece[1] === "new") return { value: { kind: "mcp-new" }, inner: [] };
		if (piece.length === 2 && piece[1] === "files") return { value: { kind: "mcp-files" }, inner: [] };
		// Thing ids are opaque nonempty segments. The detail checks the kind and access at this session.
		if (piece.length === 3 && piece[1] === "server" && piece[2]) {
			return { value: { kind: "mcp-server", thing: piece[2] as ThingId }, inner: [] };
		}
		return undefined;
	},
	format: (value) => {
		switch (value.kind) {
			case "overview":
				return [];
			case "mcp-new":
				return ["mcp", "new"];
			case "mcp-files":
				return ["mcp", "files"];
			case "mcp-server":
				return ["mcp", "server", value.thing];
			default:
				return [value.kind];
		}
	},
};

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
	const overview = () => route.go({ kind: "overview" });
	const returnToMcp = () => route.replace({ kind: "mcp" });
	switch (route.value.kind) {
		case "overview":
			return (
				<>
					<RowHeading>{t("loadoutCanUse")}</RowHeading>
					<CodingToolsPane session={session} route={route} />
				</>
			);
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
			return <McpServerDetail onBack={returnToMcp} session={session} thing={route.value.thing} />;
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
	const { t } = useMessages(messages);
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
			<RowList>
				<ValueRow
					data={{ "data-loadout-coding-tools": "" }}
					description={tools.kind === "ready" ? undefined : note}
					Icon={BuildIcon}
					label={toolsText("kindTitle")}
					onChoose={() => route.go({ kind: "coding-tools" })}
					value={
						tools.kind === "ready"
							? t(
									"loadoutEnabledCount",
									CODING_TOOLS.length - tools.held.data.disabled.length,
									CODING_TOOLS.length,
								)
							: undefined
					}
				/>
				<McpSettingsRow onChoose={() => route.go({ kind: "mcp" })} session={session} />
			</RowList>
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

/** Settings opens as a single view from a session's Add a view menu. */
export const loadoutPart = sidePart({
	token: plugin("pi.coding").sidePart<LoadoutPage>("loadout"),
	title: messages.message("settings"),
	icon: LayersIcon,
	component: LoadoutPane,
	route: loadoutRoute,
});
