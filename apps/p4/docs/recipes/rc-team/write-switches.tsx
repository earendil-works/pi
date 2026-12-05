// "May write": one switch per person for a notebook's Write, on Who may's headless form (`useWhoMay`).
import { SelectionControlAndLabel, Switch } from "@earendil-works/elanor-react";
import { type NotebookId, partyKey, type WorkspaceId } from "@earendil-works/p4/v1";
import { useAction, useMessageText, useWhoMay } from "@earendil-works/p4/v1/web";

/** The switches: on where the person has Write by any route; off withholds it, on gives it back. */
export function WriteSwitches({
	workspace,
	notebook,
}: {
	readonly workspace: WorkspaceId;
	readonly notebook: NotebookId;
}) {
	const form = useWhoMay(workspace, notebook, { ticks: ["write"], parties: ["person"] });
	const action = useAction();
	const text = useMessageText();
	if (form.kind !== "ready") return null;
	return form.lines.map((line) => {
		const cell = line.cells.write;
		if (cell === undefined) return null;
		return (
			<SelectionControlAndLabel
				key={partyKey(line.party)}
				control={
					<Switch.Root
						data-team-may-write={line.partyKey}
						checked={cell.effective}
						disabled={cell.effective ? !cell.canTurn.off : !cell.canTurn.on}
						title={cell.reason === undefined ? undefined : text(cell.reason)}
						onCheckedChange={(on) => action.run((ctx) => form.toggle(line.party, "write", on, ctx))}
					>
						<Switch.Thumb />
					</Switch.Root>
				}
			>
				{line.label}
			</SelectionControlAndLabel>
		);
	});
}
