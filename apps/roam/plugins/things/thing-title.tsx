// A thing's or a place's name as the title of its Settings face, through the one in-place title (`TitleInPlace`).
// A thing's renamable title registers the start of its edit in the scope around it while mounted (`title-scope.ts`), so
// its Settings face's Rename row starts it.

import type { ManagedRow, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useNames, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { useMemo, useState } from "react";
import { TitleInPlace } from "./title-in-place.tsx";
import { useTitleStart } from "./title-scope.ts";
import { INFO } from "./workspace-info.ts";

/** The place's name as the title (the root's word for the root); with its Rename, renamed in place, never the root. */
export function PlaceName({ workspace }: { readonly workspace: WorkspaceId }) {
	const held = useWorkspace(workspace, INFO);
	const ready = held.kind === "ready" ? held.held : undefined;
	const info = ready?.data.info;
	const names = useNames();
	// The root's stored name is no one's to read, so no one renames it here.
	const rename = info?.parent === null ? undefined : ready?.can.rename;
	if (info === undefined) return null;
	return (
		<TitleInPlace
			name={names.place(info.kind, info.name)}
			onRename={rename === undefined ? undefined : (name, ctx) => rename.setName({ name }, ctx)}
		/>
	);
}

/**
 * The thing's name as the title; with the workspace's Rename (a thing living here, let in), renamed in place, the start
 * of its edit registered in the scope around it (its Settings face's Rename row starts it).
 */
export function Name({ workspace, row }: { readonly workspace: WorkspaceId; readonly row: ManagedRow }) {
	const names = useNames();
	const held = useWorkspace(workspace, NO_READ);
	const rename =
		row.from === null && row.letIn ? (held.kind === "ready" ? held.held.can.rename : undefined) : undefined;
	const name = names.thing(row.kind, row.name);
	const draft = useState<string | undefined>(undefined);
	const [, setDraft] = draft;
	useTitleStart(useMemo(() => (rename === undefined ? undefined : () => setDraft(name)), [rename, setDraft, name]));
	return (
		<TitleInPlace
			draft={draft}
			name={name}
			onRename={
				rename === undefined ? undefined : (name, ctx) => rename.renameThing({ thing: row.thing, name }, ctx)
			}
		/>
	);
}

/** A hold reading no member. */
const NO_READ = [] as const;
