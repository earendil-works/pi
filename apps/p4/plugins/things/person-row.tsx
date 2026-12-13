// A person's row on a Settings face's list (a group's members, the people a link brought): their initial in a circle
// (`usePartyMark`, as Share and who is here show people), their name, an optional value at the end; with `onChoose`,
// the whole row its button, with `href` its link.

import type { PersonId } from "@earendil-works/p4/v1";
import { ValueRow } from "@earendil-works/p4/v1/web";
import type { ReactNode } from "react";
import { usePartyMark } from "./party-label.ts";

/** Person `person`'s row, named `name` (see the file's head). */
export function PersonRow({
	person,
	name,
	value,
	onChoose,
	href,
	data,
}: {
	readonly person: PersonId;
	readonly name: string;
	readonly value?: ReactNode;
	readonly onChoose?: () => void;
	/** The row a link to the person's page (`useLinks().href`). */
	readonly href?: string;
	readonly data?: Readonly<Record<`data-${string}`, string>>;
}) {
	const Icon = usePartyMark({ kind: "person", person }, name);
	return <ValueRow data={data} href={href} Icon={Icon} label={name} onChoose={onChoose} value={value} />;
}
