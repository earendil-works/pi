// A thing's or a place's name as the title of its Settings face and of a host's header that titles that face
// (`ThingTitle`, `WorkspaceTitle`, behind `/v1/web`'s tokens: the coding app's headers), through the one in-place title
// (`TitleInPlace`): plain text, pressed a text field in place where the reader may rename (a thing: the workspace's
// Rename on a thing living here the reader is let in on; a place: its own Rename); Enter or leaving it saves a changed
// name, Escape cancels, a refusal shows under it with the text kept. A thing's renamable title registers the start of
// its edit in the scope around it while mounted (`title-scope.ts`), so its Settings face's Rename row starts it.

import type { ManagedRow, ThingId, WorkspaceId } from "@earendil-works/p4/v1";
import { locatedThing, useLocate, useNames, useWorkspace } from "@earendil-works/p4/v1/web";
import { useMemo, useState } from "react";
import { TitleInPlace } from "./title-in-place.tsx";
import { useTitleStart } from "./title-scope.ts";
import { INFO } from "./workspace-info.ts";

/**
 * Thing `thing`'s name as seen from `workspace`, for a host's header that titles its Settings face: plain text in the
 * header's type, pressed (where the workspace gives Rename) a text field in place, as the face's own title.
 */
export function ThingTitle({ workspace, thing }: { readonly workspace: WorkspaceId; readonly thing: ThingId }) {
	const located = useLocate({ kind: "thing", workspace, thing });
	const row = locatedThing(located);
	return row === undefined ? null : <Name inline row={row} workspace={workspace} />;
}

/**
 * Place `workspace`'s name, for a host's header that titles its Settings face (a place's, a session's): plain text in
 * the header's type, pressed (with the place's Rename) a text field in place.
 */
export function WorkspaceTitle({ workspace }: { readonly workspace: WorkspaceId }) {
	return <PlaceName inline workspace={workspace} />;
}

/** The place's name as the title (the root's word for the root); with its Rename, renamed in place, never the root. */
export function PlaceName({
	workspace,
	inline = false,
}: {
	readonly workspace: WorkspaceId;
	/** In a host's header: the header's own type, not a heading of the face's. */
	readonly inline?: boolean;
}) {
	const held = useWorkspace(workspace, INFO);
	const ready = held.kind === "ready" ? held.held : undefined;
	const info = ready?.data.info;
	const names = useNames();
	// The root's stored name is no one's to read, so no one renames it here.
	const rename = info?.parent === null ? undefined : ready?.can.rename;
	if (info === undefined) return null;
	return (
		<TitleInPlace
			inline={inline}
			name={names.place(info.kind, info.name)}
			onRename={rename === undefined ? undefined : (name, ctx) => rename.setName({ name }, ctx)}
		/>
	);
}

/**
 * The thing's name as the title; with the workspace's Rename (a thing living here, let in), renamed in place, the start
 * of its edit registered in the scope around it (its Settings face's Rename row starts it).
 */
export function Name({
	workspace,
	row,
	inline = false,
}: {
	readonly workspace: WorkspaceId;
	readonly row: ManagedRow;
	/** In a host's header: the header's own type, not a heading of the face's. */
	readonly inline?: boolean;
}) {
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
			inline={inline}
			name={name}
			onRename={
				rename === undefined ? undefined : (name, ctx) => rename.renameThing({ thing: row.thing, name }, ctx)
			}
		/>
	);
}

/** A hold reading no member. */
const NO_READ = [] as const;
