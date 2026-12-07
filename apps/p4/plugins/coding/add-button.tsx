// The Add button of a settings screen's section (ERNDL-1279): it opens the add dialog of the level, narrowed to `kind`
// when given (a kind or an interface), and closes it when the thing is added or the dialog closed.

import { Button } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/p4/v1";
import { AddIcon, AddThing, type ListKind } from "@earendil-works/p4/v1/web";
import { useState } from "react";

/** The Add button of `level`'s add dialog over `kind`, with `label`; `marker` names it for tests. */
export function AddButton({
	level,
	kind,
	label,
	marker,
}: {
	readonly level: WorkspaceId;
	readonly kind?: ListKind;
	readonly label: string;
	readonly marker: string;
}) {
	const [adding, setAdding] = useState(false);
	return (
		<div>
			<Button data-coding-add={marker} hierarchy="secondary" iconStart={<AddIcon />} onClick={() => setAdding(true)}>
				{label}
			</Button>
			{adding ? (
				<AddThing kind={kind} onAdded={() => setAdding(false)} onClose={() => setAdding(false)} workspace={level} />
			) : null}
		</div>
	);
}
