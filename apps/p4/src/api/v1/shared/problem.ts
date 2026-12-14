// What went wrong, as a plugin shows it to the person (a connection's, a sign-in's, a request's): one shape for every
// plugin's statuses, so the page words and expands each alike.

import { MessageSchema, obj, type Static, str } from "@earendil-works/chord";

/**
 * What went wrong: in plain words with what to do (`message`), and the words of what failed (a server, a program, a
 * protocol) for the person to expand or copy (`details`, `""`: none).
 */
export const Problem = obj({ message: MessageSchema, details: str() });

/** What went wrong (see `Problem`). */
export type Problem = Static<typeof Problem>;
