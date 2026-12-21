// Share's three recipient tabs and the workspace drill-down for session agents. Under People's results, Invite by link
// (the search's words as the link's name); under Groups', New group, where the caller offers one.

import { Stack, Tabs } from "@earendil-works/elanor-react";
import { compareNames, foldName, PI_WORKSPACE, type PickerRow, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	ActionRow,
	FolderIcon,
	GroupIcon,
	LinkIcon,
	RowHeading,
	RowList,
	SearchField,
	useMessages,
	useNames,
	useRolePlaces,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useAgentsPicker } from "@earendil-works/pi-roam/v1/web/kit";
import { Fragment, type ReactNode, useMemo } from "react";
import { useDebounced } from "./debounced.ts";
import { HoldError } from "./hold-error.tsx";
import { page } from "./page-messages.ts";
import { usePartyLabel } from "./party-label.ts";
import styles from "./party-picker.module.css";
import { DirectoryChoices, PartyChoice, PickerResults } from "./party-picker.tsx";

/** The recipient categories, in the order shown. */
export const RECIPIENT_TABS = { people: "pickerPeople", groups: "groups", agents: "pickerAgents" } as const;
type RecipientTab = keyof typeof RECIPIENT_TABS;
const TABS: readonly RecipientTab[] = ["people", "groups", "agents"];

type PlaceChoice = { readonly workspace?: WorkspaceId; readonly name: string };

/** The active tab, its searches, and any workspace chosen from the Agents tab. */
export type RecipientBrowse = {
	readonly tab: RecipientTab;
	readonly queries: Readonly<Record<RecipientTab, string>>;
	readonly place?: PlaceChoice;
	readonly placeQuery: string;
};

/** Add access always opens on People with a clear search. */
export const START_RECIPIENT_BROWSE: RecipientBrowse = {
	tab: "people",
	queries: { people: "", groups: "", agents: "" },
	placeQuery: "",
};

/** The picker row and the context the reader saw before choosing it. */
export type Recipient = { readonly row: PickerRow; readonly description?: string };

type PickerProps = {
	readonly workspace: WorkspaceId;
	readonly browse: RecipientBrowse;
	/** When sharing a session itself, its agents already have a role there. */
	readonly excludeSession?: WorkspaceId;
	readonly onBrowse: (next: RecipientBrowse) => void;
	readonly onPick: (recipient: Recipient) => void;
};

/** What the picker offers past the directory: a link for someone new, a group made (where the caller allows). */
type PickerExits = {
	readonly onInvite: (note: string) => void;
	readonly onMakeGroup: ((name: string) => void) | undefined;
};

/** Draws the active source in one sheet, with a single search field. */
export function RecipientPicker(props: PickerProps & PickerExits & { readonly autoFocus?: boolean }) {
	const { browse, onBrowse } = props;
	const { t } = useMessages(page);
	const setQuery = (tab: RecipientTab, query: string) =>
		onBrowse({ ...browse, queries: { ...browse.queries, [tab]: query } });
	return (
		<div data-things-picker="recipients">
			{browse.place === undefined ? (
				<Tabs.Root
					onValueChange={(value) => {
						const tab = TABS.find((key) => key === value);
						if (tab !== undefined) onBrowse({ ...browse, tab });
					}}
					value={browse.tab}
				>
					<Tabs.List aria-label={t("pickerRecipientType")} className={styles.recipientTabs}>
						{TABS.map((tab) => (
							<Tabs.Tab data-things-recipient-tab={tab} key={tab} value={tab}>
								{t(RECIPIENT_TABS[tab])}
							</Tabs.Tab>
						))}
						<Tabs.Indicator />
					</Tabs.List>
					{TABS.map((tab) => (
						<Tabs.Panel key={tab} value={tab}>
							{tab === "agents" ? (
								<AgentPicker {...props} />
							) : (
								<RecipientSearch
									autoFocus={tab === "people" && props.autoFocus}
									label={t(tab === "people" ? "pickerSearchPeople" : "pickerSearchGroups")}
									onChange={(query) => setQuery(tab, query)}
									query={browse.queries[tab]}
								>
									<DirectoryChoices
										kind={tab === "people" ? "person" : "group"}
										onPick={(row, description) => props.onPick({ row, description })}
										query={browse.queries[tab]}
										workspace={props.workspace}
									/>
									<PickerExit
										onInvite={props.onInvite}
										onMakeGroup={props.onMakeGroup}
										query={browse.queries[tab]}
										tab={tab}
									/>
								</RecipientSearch>
							)}
						</Tabs.Panel>
					))}
				</Tabs.Root>
			) : (
				<AgentPicker {...props} />
			)}
		</div>
	);
}

/**
 * The way on past the directory under a tab's results: on People, Invite by link; on Groups, New group where offered;
 * each named by the search's words.
 */
function PickerExit({
	tab,
	query,
	onInvite,
	onMakeGroup,
}: PickerExits & { readonly tab: "people" | "groups"; readonly query: string }) {
	const { t } = useMessages(page);
	const name = query.trim();
	if (tab === "people")
		return (
			<RowList>
				<ActionRow
					data={{ "data-things-picker-invite": "" }}
					Icon={LinkIcon}
					label={t("inviteByLink", name)}
					onChoose={() => onInvite(name)}
				/>
			</RowList>
		);
	if (onMakeGroup === undefined) return null;
	return (
		<RowList>
			<ActionRow
				data={{ "data-things-make-group-open": "" }}
				Icon={GroupIcon}
				label={t("newGroupNamed", name)}
				onChoose={() => onMakeGroup(name)}
			/>
		</RowList>
	);
}

/** Keeps the search and results in the same positions across recipient types. */
function RecipientSearch({
	label,
	query,
	onChange,
	autoFocus = false,
	heading,
	children,
}: {
	readonly label: string;
	readonly query: string;
	readonly onChange: (query: string) => void;
	readonly autoFocus?: boolean;
	readonly heading?: string;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(page);
	return (
		<Stack align="stretch" className={styles.recipientPane} gap="xSmall">
			{heading === undefined ? null : <RowHeading>{heading}</RowHeading>}
			<SearchField
				autoFocus={autoFocus}
				clearLabel={t("clearRecipientSearch")}
				data={{ "data-things-picker-query": "" }}
				onChange={onChange}
				placeholder={label}
				value={query}
			/>
			<div className={styles.recipientResults}>{children}</div>
		</Stack>
	);
}

/** Shows workspace choices only when the reader has named workspaces, with search across all sessions above them. */
function AgentPicker({ browse, excludeSession, onBrowse, onPick, workspace }: PickerProps) {
	const { t } = useMessages(page);
	const names = useNames();
	const held = useRolePlaces(PI_WORKSPACE, { containers: true });
	const rows = held.kind === "ready" ? held.rows : undefined;
	const places = useMemo(
		() =>
			rows
				?.map((row) => ({
					workspace: row.workspace,
					name: [...row.path.slice(1, -1).map((part) => part.name), names.place(row.kind, row.name)].join(" › "),
					root: row.path.length <= 1,
				}))
				.sort(compareNames) ?? [],
		[rows, names],
	);
	const multi = places.some((place) => !place.root);
	const { place } = browse;
	const parent = place?.workspace;
	const query = place === undefined ? browse.queries.agents : browse.placeQuery;
	const showWorkspaces = multi && place === undefined && query.trim() === "";
	const allSessions: PlaceChoice = { name: t("pickerAllSessions") };
	const heading =
		parent === undefined ? place?.name : (places.find((row) => row.workspace === parent)?.name ?? place?.name);
	return (
		<RecipientSearch
			heading={heading}
			label={parent === undefined && multi ? t("pickerSearchWorkspaces") : t("pickerSearchSessions")}
			onChange={(query) =>
				onBrowse(
					place === undefined
						? { ...browse, queries: { ...browse.queries, agents: query } }
						: { ...browse, placeQuery: query },
				)
			}
			query={query}
		>
			<HoldError hold={held} />
			{showWorkspaces ? (
				<PickerResults>
					<RowHeading>{t("pickerBrowseWorkspaces")}</RowHeading>
					<RowList>
						{[...places, allSessions].map((choice) => (
							<ValueRow
								data={{ "data-things-picker-place": choice.workspace ?? "" }}
								Icon={choice.workspace === undefined ? undefined : FolderIcon}
								key={choice.workspace ?? ""}
								label={choice.name}
								onChoose={() => onBrowse({ ...browse, place: choice, placeQuery: "" })}
							/>
						))}
					</RowList>
				</PickerResults>
			) : held.kind !== "loading" ? (
				<AgentResults
					excludeSession={excludeSession}
					multiple={multi}
					onPick={onPick}
					parent={parent}
					places={places}
					query={query}
					workspace={workspace}
				/>
			) : null}
		</RecipientSearch>
	);
}

/** The paged results, with workspace headings when searching across workspaces. */
function AgentResults({
	workspace,
	excludeSession,
	parent,
	query,
	places,
	multiple,
	onPick,
}: Pick<PickerProps, "workspace" | "excludeSession" | "onPick"> & {
	readonly parent?: WorkspaceId;
	readonly query: string;
	readonly places: readonly PlaceChoice[];
	readonly multiple: boolean;
}) {
	const { t } = useMessages(page);
	const label = usePartyLabel();
	const asked = useDebounced(query);
	const agents = useAgentsPicker(workspace, { query: asked, parent });
	if (agents.kind !== "ready") return <HoldError hold={agents} />;
	const prefix = foldName(query.trim());
	const matching = agents.rows.filter((row) => {
		if (row.party.kind === "agent" && row.party.session === excludeSession) return false;
		return (
			prefix === "" ||
			(!row.unnamed &&
				(foldName(row.name).startsWith(prefix) ||
					(parent === undefined && foldName(row.place?.name ?? "").startsWith(prefix))))
		);
	});
	const byWorkspace = multiple && parent === undefined && prefix !== "";
	const names = new Map(places.map((place) => [place.workspace, place.name]));
	const groups = Map.groupBy(matching, (row) => (byWorkspace ? row.place?.workspace : undefined));
	return (
		<PickerResults
			empty={asked === query && matching.length === 0}
			key={asked}
			more={asked === query ? agents : undefined}
		>
			{[...groups].map(([key, rows]) => (
				<Fragment key={key ?? ""}>
					{byWorkspace ? (
						<RowHeading>{(names.get(key) ?? rows[0]?.place?.name) || t("pickerOtherSessions")}</RowHeading>
					) : null}
					<RowList>
						{rows.map((row) => {
							const where = names.get(row.place?.workspace) ?? row.place?.name;
							const started = row.madeAt === undefined ? undefined : t("pickerSessionStarted", row.madeAt);
							const description =
								multiple && where && started ? t("pickerSessionContext", where, started) : started;
							return (
								<PartyChoice
									description={parent === undefined && !byWorkspace ? description : started}
									key={row.partyKey}
									name={label(row.party, row.name)}
									onPick={() => onPick({ row, description })}
									row={row}
								/>
							);
						})}
					</RowList>
				</Fragment>
			))}
		</PickerResults>
	);
}
