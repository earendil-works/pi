// The newest count a person has seen on a tally, written by whatever shows it.
import { isChordError, MyMarks } from "@earendil-works/p4/v1";
import { messageOf, useAction, useHeld } from "@earendil-works/p4/v1/web";
import { SeenAt } from "./contract.ts";

/** A function that marks `shown` as the newest count the person saw on `tally` in `workspace`. */
export function useMarkSeen(workspace: string, tally: string): (shown: number) => void {
	const marks = useHeld(MyMarks, {});
	const action = useAction();
	return (shown) =>
		action.run((ctx) =>
			marks!.set({ workspace, row: tally, mark: SeenAt.name, value: shown }, ctx).catch((error: unknown) => {
				if (!(isChordError(error, "invalid") && messageOf(error)?.key === "markBelow")) throw error;
			}),
		);
}
