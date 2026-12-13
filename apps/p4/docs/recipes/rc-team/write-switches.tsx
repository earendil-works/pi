// "May write": one switch per person with a role here, on Share's list for one notebook (`usePeople`): on gives them
// Participant on the notebook alone (a role on one thing, enough for its Write), off takes that row away again.
import { SelectionControlAndLabel, Switch } from "@earendil-works/elanor-react";
import { participant, reaches, type WorkspaceId } from "@earendil-works/p4/v1";
import type { NotebookId } from "@earendil-works/p4/v1/notes";
import { useAction, usePeople, useWorkspace } from "@earendil-works/p4/v1/web";

/** The switches: on where the person's role on the notebook reaches Participant; drawn for Share holders only. */
export function WriteSwitches({
	workspace,
	notebook,
}: {
	readonly workspace: WorkspaceId;
	readonly notebook: NotebookId;
}) {
	const people = usePeople(workspace, { thing: notebook });
	const hold = useWorkspace(workspace, NO_READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const share = held?.can.share; // undefined without Share
	const action = useAction(held);
	if (people.kind !== "ready" || share === undefined) return null;
	return people.rows
		.filter((row) => row.party.kind === "person")
		.map((row) => (
			<SelectionControlAndLabel
				key={row.partyKey}
				control={
					<Switch.Root
						data-team-may-write={row.partyKey}
						checked={reaches(row.role, participant)}
						onCheckedChange={(on) =>
							action.run((ctx) =>
								on
									? share.setRole({ party: row.party, role: participant, thing: notebook }, ctx)
									: share.unsetRole({ party: row.party, thing: notebook }, ctx),
							)
						}
					>
						<Switch.Thumb />
					</Switch.Root>
				}
			>
				{row.name}
			</SelectionControlAndLabel>
		));
}

/** Reads nothing of the workspace: Share is a grant, in `held.can`. */
const NO_READ = [] as const;
