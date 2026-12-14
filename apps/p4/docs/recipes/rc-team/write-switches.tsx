// "May write": one switch per person with a role here, on Share's list for one notebook (`usePeople`): on gives them
// Participant on the notebook alone (a role on one thing, enough for its Write), off takes that row away again. A
// switch changes only the row it writes: where Write comes from elsewhere (a role from above, a higher row of their
// own here) it shows on and can't be turned off here. A refused change says why below the switches.
import { SelectionControlAndLabel, Stack, Switch } from "@earendil-works/elanor-react";
import { participant, reaches, type ShareRow, type WorkspaceId } from "@earendil-works/p4/v1";
import type { NotebookId } from "@earendil-works/p4/v1/notes";
import { ErrorLine, useAction, useErrorText, usePeople, useWorkspace } from "@earendil-works/p4/v1/web";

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
	const errorText = useErrorText();
	if (share === undefined) return null;
	if (people.kind === "failed") return <ErrorLine text={errorText(people.error)} />;
	if (people.kind !== "ready") return null;
	return (
		<Stack gap="xSmall">
			{people.rows
				.filter((row) => row.party.kind === "person")
				.map((row) => (
					<SelectionControlAndLabel
						key={row.partyKey}
						control={
							<Switch.Root
								data-team-may-write={row.partyKey}
								checked={switchOf(row).on}
								// One change at a time; and none where this switch's row isn't what gives Write.
								disabled={action.pending || switchOf(row).fixed}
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
				))}
			<ErrorLine text={action.error} />
		</Stack>
	);
}

/**
 * How `row`'s switch stands: on where their role on the notebook reaches Participant; fixed (on, and off would not take
 * Write away, or would take more) unless their Write is the row the switch writes, their own Participant row there.
 */
export function switchOf(row: ShareRow): { readonly on: boolean; readonly fixed: boolean } {
	const on = reaches(row.role, participant);
	return { on, fixed: on && !(row.rowHere && row.set === participant) };
}

/** Reads nothing of the workspace: Share is a grant, in `held.can`. */
const NO_READ = [] as const;
