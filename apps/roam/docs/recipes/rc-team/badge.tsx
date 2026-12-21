// A badge view of persons, beside the things plugin's own person page: their row as Share shows it (where the host
// placed them), and their own details (only they and the owners see those).
import { Heading, Stack } from "@earendil-works/elanor-react";
import { PersonDetails, type PersonViewProps } from "@earendil-works/pi-roam/v1/web";

/** A person's badge: their name where the reader sees them, and their details for themself and the owners. */
export function Badge({ person, located }: PersonViewProps) {
	return (
		<Stack gap="small">
			<Heading level={1} size={3}>
				{located.row.name}
			</Heading>
			<PersonDetails person={person} /> {/* their own details: themself and the owners only */}
		</Stack>
	);
}
