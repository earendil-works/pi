// The agents' terminal tools' installed names (names.md: an always-installed extension's tools are `<noun>__<verb>`),
// for the worker facet that installs them and the web facet whose cards draw their calls. Data only.

/** The tools' namespace: what they work on. */
export const TERMINAL_TOOLS = "terminal";

/** `terminal__open`: a new terminal, a command typed into its shell. */
export const OPEN_TOOL = "terminal__open";

/** `terminal__send`: keys and text typed into a terminal. */
export const SEND_TOOL = "terminal__send";

/** `terminal__read`: a terminal's output since the agents' last read. */
export const READ_TOOL = "terminal__read";

/** `terminal__capture`: a terminal's screen. */
export const CAPTURE_TOOL = "terminal__capture";

/** `terminal__list`: the session's terminals. */
export const LIST_TOOL = "terminal__list";

/** `terminal__close`: closes a terminal, killing its program. */
export const CLOSE_TOOL = "terminal__close";
