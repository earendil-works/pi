// A badge view of persons, beside the things plugin's own person page: their row as Share shows it, and their
// own details (only they and the owners see those).
import { Heading, Stack } from "@earendil-works/elanor-react";
import { PersonDetails, type PersonViewProps, useLocate } from "@earendil-works/p4/v1/web";

/** A person's badge: their name where the reader sees them, and their details for themself and the owners. */
export function Badge({ workspace, person }: PersonViewProps) {
	const located = useLocate({ kind: "person", workspace, person }); // their row as Share shows it (the page host's hold)
	if (located.kind !== "ready" || located.placement !== "people") return null;
	return (
		<Stack gap="small">
			<Heading level={1} size={3}>
				{located.row.name}
			</Heading>
			<PersonDetails person={person} /> {/* their own details: themself and the owners only */}
		</Stack>
	);
}
