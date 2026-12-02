// `WorkspaceSwitcher` (the token is `/v1/web`'s, `contract.web.ts`): Elanor's project switcher over the person's
// topmost workspaces and Home (an interim until the switcher lists the apps the reader can reach, ERNDL-1409). Only
// places that open are listed, in one list by name: Pi's children the person is present in, and below each one they
// hold inert (a level on the way to where they are present, which opens nothing) its own places, walked down a level
// at a time (one hold per inert level on the person's paths). The frame holds those levels for the page's life
// (`PlacesHold`), so opening the menu fetches nothing and a navigation keeps the holds. A pick navigates to the
// workspace's own address (the page host writes its view in place) or to home.

import { ProjectSwitcher } from "@earendil-works/elanor-react";
import type { ChildRow } from "@earendil-works/p4/v1";
import {
	compareNames,
	homePath,
	navigate,
	targetPath,
	useMessages,
	usePopup,
	useWatch,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { Fragment, type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { messages } from "./messages.ts";
import styles from "./workspace-switcher.module.css";

/** No rows yet (a level's hold or its children loading). */
const NO_ROWS: readonly ChildRow[] = [];

/** `workspace`'s children as the person sees them (Pi's when left out); none while they load. */
function useLevel(workspace?: string): readonly ChildRow[] {
	const held = useWorkspace(workspace);
	return useWatch(held.kind === "ready" ? held.ref.children : undefined)?.rows ?? NO_ROWS;
}

/**
 * The places the person can open (see the file's head), each drawn by `place`, in one list by name: every level on
 * the way held (`Level`), each reporting its present rows here.
 */
export function Places({ place }: { readonly place: (row: ChildRow) => ReactNode }) {
	const [levels, setLevels] = useState<ReadonlyMap<string, readonly ChildRow[]>>(NO_LEVELS);
	const report = useCallback((workspace: string, rows: readonly ChildRow[] | undefined) => {
		setLevels((before) => {
			const after = new Map(before);
			if (rows === undefined) after.delete(workspace);
			else after.set(workspace, rows);
			return after;
		});
	}, []);
	const rows = useMemo(() => [...levels.values()].flat().sort(compareNames), [levels]);
	return (
		<>
			<Level report={report} workspace="" />
			{rows.map((row) => (
				<Fragment key={row.id}>{place(row)}</Fragment>
			))}
		</>
	);
}

/** The places' levels for the page's life (the frame's hold): opening the switcher or the places sheet fetches nothing. */
export function PlacesHold() {
	return <Level report={ignore} workspace="" />;
}

/** No level reported yet. */
const NO_LEVELS: ReadonlyMap<string, readonly ChildRow[]> = new Map();

/** A level nobody lists (the frame's hold). */
const ignore = () => {};

/**
 * Level `workspace` (`""`: Pi's) held: its present rows reported to `report` (until it goes), and each inert row's
 * own level held in its stead.
 */
function Level({
	workspace,
	report,
}: {
	readonly workspace: string;
	readonly report: (workspace: string, rows: readonly ChildRow[] | undefined) => void;
}) {
	const rows = useLevel(workspace === "" ? undefined : workspace);
	const present = useMemo(() => rows.filter((row) => row.presence.kind === "present"), [rows]);
	useEffect(() => {
		report(workspace, present);
		return () => report(workspace, undefined);
	}, [workspace, present, report]);
	return (
		<>
			{rows.map((row) =>
				row.presence.kind === "inert" ? <Level key={row.id} report={report} workspace={row.id} /> : null,
			)}
		</>
	);
}

/** The switcher: `current` on its trigger, Home and the roots in its menu. */
export function WorkspaceSwitcherPart({ current }: { readonly current: string }) {
	const { t } = useMessages(messages);
	const roots = useLevel();
	const popup = usePopup();
	return (
		<ProjectSwitcher.Root {...popup}>
			<ProjectSwitcher.Trigger className={styles.trigger} data-switcher="">
				<span className={styles.label}>{current}</span>
			</ProjectSwitcher.Trigger>
			<ProjectSwitcher.Portal>
				<ProjectSwitcher.Positioner align="start" sideOffset={4}>
					<ProjectSwitcher.Popup data-switcher-popup="">
						<ProjectSwitcher.Item data-switcher-home="" onClick={() => navigate(homePath([]))}>
							{t("home")}
						</ProjectSwitcher.Item>
						{roots.length > 0 ? (
							<>
								<ProjectSwitcher.Separator />
								<ProjectSwitcher.Group>
									<ProjectSwitcher.GroupLabel>{t("workspaces")}</ProjectSwitcher.GroupLabel>
									<Places
										place={(row) => (
											<ProjectSwitcher.Item
												data-switcher-root={row.id}
												onClick={() => navigate(targetPath({ kind: "workspace", workspace: row.id }))}
											>
												{row.name}
											</ProjectSwitcher.Item>
										)}
									/>
								</ProjectSwitcher.Group>
							</>
						) : null}
					</ProjectSwitcher.Popup>
				</ProjectSwitcher.Positioner>
			</ProjectSwitcher.Portal>
		</ProjectSwitcher.Root>
	);
}
