// A reference's pill (a workspace, a session, a model, a machine, a file): its kind's icon and its words, the same in
// the composer's field, in its `@` list and in a sent message.

import { Chip } from "@earendil-works/elanor-react";
import { AutoAwesomeIcon, ChatBubbleIcon, ComputerIcon, DescriptionIcon, FolderIcon } from "@earendil-works/p4/v1/web";
import type { ReferenceKind } from "./references.ts";

/** A reference's pill: its kind's icon and `label`. */
export function ReferencePill(props: { readonly kind: ReferenceKind; readonly label: string }) {
	return (
		<Chip.Root data-chip-kind="ref" data-ref={props.kind} density="compact" variant="soft">
			<Chip.Icon>
				<ReferenceIcon kind={props.kind} />
			</Chip.Icon>
			<Chip.Label>{props.label}</Chip.Label>
		</Chip.Root>
	);
}

/** A reference kind's icon. */
export function ReferenceIcon({ kind }: { readonly kind: ReferenceKind }) {
	switch (kind) {
		case "workspace":
			return <FolderIcon />;
		case "session":
			return <ChatBubbleIcon />;
		case "model":
			return <AutoAwesomeIcon />;
		case "machine":
			return <ComputerIcon />;
		case "file":
			return <DescriptionIcon />;
	}
}
