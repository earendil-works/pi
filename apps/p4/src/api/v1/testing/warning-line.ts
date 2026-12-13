// How the page's test helpers tell a line `reportWarning` wrote (`<time> warning: <what>`, `/v1`) from any other
// warning: page stand-ins and the browser driver record those lines as errors, so a test fails on a warning unless it
// opts out with a reason (`allowWarnings`). Test code only (`/v1/testing`).

/** A line `reportWarning` wrote: its time, then `warning: `. */
export const WARNING_LINE = /^\S+ warning: /;
