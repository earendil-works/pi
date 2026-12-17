// The session's content, grouped by the place where each thing lives.

import { Button, Stack } from "@earendil-works/elanor-react";
import { compareNames, type KindName, type ThingId, type ThingListRow, type WorkspaceId } from "@earendil-works/p4/v1";
import {
	AddIcon,
	AddThing,
	ErrorLine,
	LayersIcon,
	locatedThing,
	Menu,
	RowHeading,
	RowList,
	RowNote,
	useKindIcon,
	useLocate,
	useMessages,
	useNames,
	useRegistry,
	useThings,
	useWatch,
	useWorkspace,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { isConfiguration, ThingPages } from "@earendil-works/p4/v1/web/kit";
import { ThingRowActions } from "@earendil-works/p4/v1/web/things";
import {
	type SidePartProps,
	type SideTabNameProps,
	sidePart,
	useSessionSide,
} from "@earendil-works/p4/v1/web/transcript";
import { useLayoutEffect, useMemo, useState } from "react";
import { ShelfPart } from "./contract.web.ts";
import { messages } from "./messages.ts";

/** The session's readable content, using the kind registration that distinguishes content from configuration. */
function useShelfThings(workspace: WorkspaceId): ReturnType<typeof useThings> {
	const things = useThings(workspace);
	const pages = useRegistry(ThingPages);
	return useMemo(() => {
		if (things.kind !== "ready") return things;
		if (pages === undefined) return { kind: "loading" };
		return {
			kind: "ready",
			rows: things.rows.filter(
				(row) =>
					row.available &&
					row.letIn &&
					!row.fixed &&
					!row.hidden &&
					row.blocked === null &&
					!isConfiguration(pages.get(row.kind)?.value),
			),
		};
	}, [things, pages]);
}

function ShelfView({ session }: SidePartProps<undefined>) {
	const side = useSessionSide();
	return <WorkspaceShelf onOpen={(thing) => side?.open(thing)} workspace={session} />;
}

/** The content and make offers of a place, with navigation supplied by the placing view. */
export function WorkspaceShelf({
	onOpen,
	workspace,
}: {
	readonly onOpen: (thing: ThingId) => void;
	readonly workspace: WorkspaceId;
}) {
	const { t } = useMessages(messages);
	const things = useShelfThings(workspace);
	return (
		<Stack align="stretch" data-coding-shelf="" gap="small">
			{things.kind === "failed" ? (
				<ErrorLine text={things.error} />
			) : things.kind === "loading" ? (
				<RowNote>{t("loading")}</RowNote>
			) : things.kind === "unavailable" ? (
				<RowNote>{t("notAvailable")}</RowNote>
			) : things.rows.length === 0 ? (
				<RowNote>{t("shelfEmpty")}</RowNote>
			) : (
				<ShelfList onOpen={onOpen} rows={things.rows} workspace={workspace} />
			)}
			{things.kind === "ready" ? <NewShelfItem workspace={workspace} /> : null}
		</Stack>
	);
}

/** Content made here first, then the contributing places from nearest to farthest. */
function shelfGroups(rows: readonly ThingListRow[]): ReadonlyMap<WorkspaceId | null, ThingListRow[]> {
	const groups = new Map<WorkspaceId | null, ThingListRow[]>();
	for (const row of rows.toSorted((a, b) => b.level - a.level || compareNames(a, b))) {
		const group = groups.get(row.from);
		if (group === undefined) groups.set(row.from, [row]);
		else group.push(row);
	}
	return groups;
}

function ShelfList({
	workspace,
	rows,
	onOpen,
}: {
	readonly workspace: WorkspaceId;
	readonly rows: readonly ThingListRow[];
	readonly onOpen: (thing: ThingId) => void;
}) {
	const { t } = useMessages(messages);
	const names = useNames();
	const iconOf = useKindIcon();
	const located = useLocate({ kind: "workspace", workspace });
	const [chosen, setChosen] = useState<ThingId>();
	const selected = rows.find((row) => row.thing === chosen);
	const places = new Map(
		located.kind === "ready" ? located.path.map((step) => [step.workspace, names.place(step.kind, step.name)]) : [],
	);
	return (
		<>
			{Array.from(shelfGroups(rows), ([from, group]) => {
				const source = from === null ? undefined : places.get(from);
				const heading =
					from === null
						? t("loadoutFromHere")
						: source === undefined
							? t("loadoutInherited")
							: t("loadoutFrom", source);
				return (
					<section aria-label={heading} data-shelf-source="" key={from ?? workspace}>
						<RowHeading>{heading}</RowHeading>
						<RowList>
							{group.map((row) => {
								const name = names.thing(row.kind, row.name);
								return (
									<ValueRow
										data={{ "data-shelf-item": row.thing }}
										description={names.kind(row.kind)}
										Icon={iconOf(row.kind)}
										key={row.thing}
										label={name}
										more={{
											label: t("shelfMoreFor", name),
											onChoose: () => setChosen(row.thing),
											data: { "data-shelf-more": row.thing },
										}}
										onChoose={() => onOpen(row.thing)}
									/>
								);
							})}
						</RowList>
					</section>
				);
			})}
			{selected === undefined ? null : (
				<ShelfActions
					from={places.get(selected.from ?? workspace) ?? ""}
					onClose={() => setChosen(undefined)}
					onOpen={() => onOpen(selected.thing)}
					row={selected}
					workspace={workspace}
				/>
			)}
		</>
	);
}

/** Use the source's actions where the reader can open the item there, else the session's actions. */
function ShelfActions({
	workspace,
	row,
	from,
	onClose,
	onOpen,
}: {
	readonly workspace: WorkspaceId;
	readonly row: ThingListRow;
	readonly from: string;
	readonly onClose: () => void;
	readonly onOpen: () => void;
}) {
	const at = useLocate(row.from === null ? undefined : { kind: "thing", thing: row.thing, workspace: row.from });
	if (row.from !== null && at.kind === "loading") return null;
	const own = locatedThing(at);
	const source =
		at.kind === "ready" &&
		at.path.at(-1)?.present === true &&
		own?.from === null &&
		own.available &&
		own.letIn &&
		!own.hidden &&
		own.blocked === null
			? own
			: undefined;
	return (
		<ThingRowActions
			from={from}
			onClose={onClose}
			onOpen={onOpen}
			row={source ?? row}
			workspace={source === undefined ? workspace : (row.from ?? workspace)}
		/>
	);
}

const NO_READ = [] as const;

/** The existing make form for each content kind offered at this session. */
function NewShelfItem({ workspace }: { readonly workspace: WorkspaceId }) {
	const { t } = useMessages(messages);
	const names = useNames();
	const iconOf = useKindIcon();
	const pages = useRegistry(ThingPages);
	const place = useWorkspace(workspace, NO_READ);
	const can = place.kind === "ready" ? place.held.can : undefined;
	const makes = useWatch(pages !== undefined && can?.make !== undefined ? can.present?.makes : undefined);
	const [adding, setAdding] = useState<KindName>();
	if (pages === undefined || makes === undefined) return null;
	const kinds = makes
		.flatMap((kind) => {
			return isConfiguration(pages.get(kind)?.value) ? [] : [{ kind, name: names.kind(kind) }];
		})
		.sort((a, b) => a.name.localeCompare(b.name));
	if (kinds.length === 0) return null;
	const close = () => setAdding(undefined);
	return (
		<Stack align="start">
			<Menu.Root>
				<Menu.Trigger
					render={<Button data-shelf-new="" density="compact" hierarchy="tertiary" iconStart={<AddIcon />} />}
				>
					{t("settingsNewHere")}
				</Menu.Trigger>
				<Menu.Portal>
					<Menu.Positioner align="start" sideOffset={4}>
						<Menu.Popup>
							{kinds.map(({ kind, name }) => {
								const Icon = iconOf(kind);
								return (
									<Menu.Item data-shelf-make={kind} icon={<Icon />} key={kind} onClick={() => setAdding(kind)}>
										{name}
									</Menu.Item>
								);
							})}
						</Menu.Popup>
					</Menu.Positioner>
				</Menu.Portal>
			</Menu.Root>
			{adding === undefined ? null : (
				<AddThing
					kind={{ kind: "thing", name: adding }}
					onAdded={close}
					onClose={close}
					start={{ kind: adding }}
					workspace={workspace}
				/>
			)}
		</Stack>
	);
}

/** The tab counts content made here. The + menu always says Shelf. */
function ShelfTab({ session, onName }: SideTabNameProps<undefined>) {
	const { t, locale } = useMessages(messages);
	const things = useShelfThings(session);
	const count = things.kind === "ready" ? things.rows.filter((row) => row.from === null).length : 0;
	const title = count === 0 ? undefined : t("shelfCount", count.toLocaleString(locale));
	useLayoutEffect(() => onName(title), [onName, title]);
	return null;
}

export const shelfPart = sidePart({
	token: ShelfPart,
	title: messages.message("shelf"),
	icon: LayersIcon,
	component: ShelfView,
	tabName: ShelfTab,
	route: {
		parse: (piece) => (piece.length === 0 ? { value: undefined, inner: [] } : undefined),
		format: () => [],
	},
});
