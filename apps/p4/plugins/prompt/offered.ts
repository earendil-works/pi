// What a holder of a skills or prompt templates list offers (the page's `@` and `/` completions and Settings lists, the
// worker's prompt section, skill mention and template fill alike): the entries the switches of the thing in effect turn
// on, the first of each name kept, so project entries beat user ones (the server lists project ones first), and every
// later one of a taken name left out, naming the kept one's file. The server lists every entry either switch could give
// and picks no winner: only the holder knows the switches, so a name clash is settled after them. With `review.md` in
// both the project's and the user's templates folder and project templates off, the user's `review` is offered.
// Plugin-internal and pure: every host imports it.

/** The two switches of a skills or prompt templates thing (`SkillsSwitches`, `TemplatesSwitches`: one shape). */
export type Switches = { readonly user: boolean; readonly project: boolean };

/** The switch an entry comes by. */
export type Source = keyof Switches;

/** An entry of a server list: its name, its file's full path, its switch. */
type Entry = { readonly name: string; readonly path: string; readonly source: Source };

/** A file left out: its full path, its switch, and the path of the kept entry that has its name. */
type Taken = { readonly path: string; readonly source: Source; readonly by: string };

/** The entries of `entries` that `switches` turn on, the first of each name kept, the later ones of a name `taken`. */
export function offered<E extends Entry>(
	entries: readonly E[],
	switches: Switches,
): { readonly offered: readonly E[]; readonly taken: readonly Taken[] } {
	const kept: E[] = [];
	const taken: Taken[] = [];
	const named = new Map<string, string>();
	for (const entry of entries) {
		if (!switches[entry.source]) continue;
		const by = named.get(entry.name);
		if (by === undefined) {
			named.set(entry.name, entry.path);
			kept.push(entry);
		} else taken.push({ path: entry.path, source: entry.source, by });
	}
	return { offered: kept, taken };
}
