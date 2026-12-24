// How the page's test helpers tell a line `reportWarning` wrote (`<time> warning: <what>`) from any other warning.
// The component tests' page and the browser driver record those lines as errors: a test fails on a warning unless it opts out
// with a reason (`allowWarnings`).

/** A line `reportWarning` wrote: its time, then `warning: `. */
export const WARNING_LINE = /^\S+ warning: /;
