// The composer's own `/compact [instructions]` (pi's): a send whose said text is the command, at its first character,
// asks for a compaction instead of a message. A mention in the instructions is its words (`@<label>`), as the said
// text has it.

import { COMPACT_COMMAND, type Compact, type SendPart } from "@earendil-works/pi-roam/v1/sessions";
import { saidText } from "./chips.tsx";

/** The said text of the command: `/compact`, then whitespace and the instructions to the end. */
const COMMAND = new RegExp(`^/${COMPACT_COMMAND}(?:\\s+([\\s\\S]*))?$`);

/** The compaction `parts` ask for (see the file's head), its instructions trimmed (none left: none); else `undefined`. */
export function compactAsked(parts: readonly SendPart[]): Compact | undefined {
	const command = COMMAND.exec(saidText(parts));
	if (command === null) return undefined;
	const instructions = command[1]?.trim() ?? "";
	return instructions === "" ? {} : { instructions };
}
