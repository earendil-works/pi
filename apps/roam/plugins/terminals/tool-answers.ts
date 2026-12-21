// The agents' terminal tools' answers as scripts get them: the contract's shapes with each field described for the
// model (code mode shows the text beside the field's type in what `api("pi__terminals__tools")` answers).

import { arr, bool, described, int, lit, obj, oneOf, opt, str } from "@earendil-works/pi-roam/v1";
import { Location } from "@earendil-works/pi-roam/v1/harness";
import { TerminalId } from "./contract.ts";
import { Waited } from "./own.ts";

/** A window's number, described: what every tool's `window` takes. */
const WINDOW = described(int({ min: 1 }), "The window's number in the session: what `window` takes.");

/** A terminal's id, described. */
const TERMINAL = described(TerminalId, "The terminal's id, as the Terminals pane knows it.");

/** A window's fields (`ToolWindow`), described. */
const WINDOW_FIELDS = {
	window: WINDOW,
	terminal: TERMINAL,
	running: described(bool(), "Whether its shell still runs (false once it ended)."),
	foreground: opt(
		described(
			str(),
			"The program in front of its shell, running now; absent at the prompt and where the machine can't tell (see foregroundUnknown).",
		),
	),
	foregroundUnknown: opt(
		described(
			lit(true),
			"Present when the machine can't tell what is in front of its shell (Windows): a program may be running.",
		),
	),
	exitCode: opt(described(int(), "Its shell's exit code, once it ended.")),
};

/** What open, send and read answer (`ToolRead`), described. */
export const ReadAnswer = obj({
	...WINDOW_FIELDS,
	output: described(
		str(),
		"The plain text printed since your last read of the window (its last 16K characters), or a full-screen " +
			"program's screen when `screen`.",
	),
	screen: described(bool(), "Whether `output` is a full-screen program's screen (vim, top)."),
	skipped: described(int({ min: 0 }), "How many characters before `output` were left out."),
	waited: opt(
		described(
			Waited,
			"Why the wait ended: quiet, exit, match, timeout (no error: the output so far) or closed; absent without one.",
		),
	),
});

/** What capture answers, described. */
export const CaptureAnswer = obj({
	...WINDOW_FIELDS,
	output: described(str(), "The screen as plain text, after the scrollback lines asked for."),
});

/** What list answers, described. */
export const ListAnswer = obj({
	windows: arr(
		obj({
			...WINDOW_FIELDS,
			name: described(str(), 'The name it was opened with ("": none); `window` takes it too.'),
			location: described(Location, "The machine and folder it opened in."),
			opener: described(oneOf("person", "agent"), "Who opened it: a person here, or an agent."),
		}),
	),
});

/** What close answers, described. */
export const CloseAnswer = obj({ window: WINDOW, terminal: TERMINAL });
