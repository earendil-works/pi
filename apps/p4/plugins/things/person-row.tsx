// A person's row on a Settings face's list (a group's members, the people a link brought): their initial in a circle
// (`usePartyMark`, as Share and who is here show people), their name, an optional value at the end; with `onChoose`,
// the whole row its button, with `href` its link (to the person's page), never both.

import type { PersonId } from "@earendil-works/p4/v1";
import { ValueRow } from "@earendil-works/p4/v1/web";
import type { ReactNode } from "react";
import { usePartyMark } from "./party-label.ts";

/** Person `person`'s row, named `name` (see the file's head). */
export function PersonRow({
	person,
	name,
	...row
}: {
	readonly person: PersonId;
	readonly name: string;
	readonly value?: ReactNode;
	readonly data?: Readonly<Record<`data-${string}`, string>>;
} /** A link to the person's page (`useLinks().href`), or a press, never both. */ & (
	| { readonly href?: string; readonly onChoose?: never }
	| { readonly href?: never; readonly onChoose?: () => void }
)) {
	const Icon = usePartyMark({ kind: "person", person }, name);
	return <ValueRow {...row} Icon={Icon} label={name} />;
}
