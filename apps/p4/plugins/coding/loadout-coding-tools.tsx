// Coding tool settings shared by the Global and session views.

import { Button } from "@earendil-works/elanor-react";
import { idOf, type ThingListRow, type WorkspaceId } from "@earendil-works/p4/v1";
import { CODING_TOOLS, type CodingTool, CodingToolsKind, messages as toolsMessages } from "@earendil-works/p4/v1/tools";
import {
	BuildIcon,
	ConfirmPopover,
	ErrorLine,
	type Held,
	overrideStateOf,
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
import { messages } from "./messages.ts";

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

/** Reads the effective coding tools at the workspace and opens their detail within the Settings tab. */
export function CodingToolsSettings({
	workspace,
	onOpen,
	showDisabledHere = true,
	current,
}: {
	readonly workspace: WorkspaceId;
	readonly onOpen?: () => void;
	readonly showDisabledHere?: boolean;
	readonly current?: boolean;
}) {
	const { t, locale } = useMessages(messages);
	const { t: toolsText } = useMessages(toolsMessages);
	const names = useNames();
	const listed = useManagedThings(workspace, { kind: CodingToolsKind });
	const state =
		listed.kind === "ready" ? overrideStateOf(listed.rows, CodingToolsKind.name, NONE, NO_ACTIONS) : undefined;
	const effective = state?.inEffect;
	const thing = effective === undefined ? undefined : idOf(CodingToolsKind, effective);
	const tools = useThing(CodingToolsKind, workspace, thing, TOOL_READ);
	const here = state?.here === true;
	const inherited = state?.after;
	const from = (here ? inherited : effective)?.from;
	const located = useLocate(
		onOpen !== undefined || from === null || from === undefined ? undefined : { kind: "workspace", workspace },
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
	if (onOpen !== undefined) {
		return (
			<ValueRow
				data={{ "data-loadout-coding-tools": "", "data-current": current ? "" : undefined }}
				Icon={BuildIcon}
				label={toolsText("kindTitle")}
				onChoose={onOpen}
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
			workspace={workspace}
			showDisabledHere={showDisabledHere}
			source={source}
		/>
	);
}

/** The first change to inherited tools copies their switches into an override at this workspace. */
function CodingToolsDetail({
	here,
	held,
	inherited,
	local,
	workspace,
	source,
	showDisabledHere,
}: {
	readonly here: boolean;
	readonly held: Held<typeof CodingToolsKind.contract, typeof TOOL_READ>;
	readonly inherited: ThingListRow | undefined;
	readonly local: ThingListRow | undefined;
	readonly workspace: WorkspaceId;
	readonly showDisabledHere: boolean;
	readonly source: string;
}) {
	const { t } = useMessages(messages);
	const { t: toolsText } = useMessages(toolsMessages);
	const makeIn = useMakeIn();
	const place = useWorkspace(local === undefined ? workspace : undefined, MAKES);
	const mayMake = place.kind === "ready" && place.held.data.makes.includes(CodingToolsKind.name);
	const edit = here ? held.can.edit : undefined;
	const action = useAction(here ? held : place.kind === "ready" ? place.held : undefined);
	const above = useThing(
		CodingToolsKind,
		workspace,
		here && inherited !== undefined ? idOf(CodingToolsKind, inherited) : undefined,
		TOOL_READ,
	);
	const restoreAt = useWorkspace(here && inherited !== undefined ? workspace : undefined, NONE);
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
						makeIn(workspace, CodingToolsKind, { name: toolsText("kindTitle"), input: { disabled } }, ctx),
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
						showDisabledHere &&
						here &&
						disabled &&
						(inherited === undefined || inheritedOff?.includes(tool) === false);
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
