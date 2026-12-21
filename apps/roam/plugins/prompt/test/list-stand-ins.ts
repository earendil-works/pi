// The prompt plugin's location lists on page stand-ins: a list's rows at each location a case asks for, each a list of
// its own the case serves, the rows placed in their order (`position`).

import type { OrderedMember, Schema, Static } from "@earendil-works/pi-roam/v1";
import { type StandInList, standInRows } from "@earendil-works/pi-roam/v1/testing/page";

/** A list's rows at each of `folders` (`rowsOf`'s entries there, placed), and the list served at a folder asked. */
export function listsByFolder<S extends Schema>(
	name: string,
	order: OrderedMember<S>,
	folders: readonly string[],
	rowsOf: (folder: string) => readonly Omit<Static<S>, "position">[],
): { readonly served: readonly StandInList<S>[]; at(folder: string): StandInList<S> } {
	const lists = new Map(
		folders.map((folder, at) => [
			folder,
			// A row of the list's schema: its entry with its place.
			standInRows(
				`${name}-${at}`,
				order,
				rowsOf(folder).map((row, position) => ({ ...row, position }) as Static<S>),
			),
		]),
	);
	return {
		served: [...lists.values()],
		at: (folder) => {
			const list = lists.get(folder);
			if (list === undefined) throw new Error(`stand-ins: no ${name} asked at "${folder}"`);
			return list;
		},
	};
}
