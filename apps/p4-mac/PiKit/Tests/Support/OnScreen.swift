// The suites that open windows or alerts, or change state the whole test process shares that the app reads (AppKit's
// app-wide state: the key window, the accessibility client, menu notifications; the user defaults' argument domain):
// nested in `OnScreen`, they run one at a time, apart from each other as well as within each suite. `.serialized`
// reaches only the suites nested under it, so a common parent is the one way to serialize across suites. Suites that
// only load pages (`WebPage`) stay outside and run in parallel.

import Testing

@Suite(.serialized, .timeLimit(.minutes(1)), .app) enum OnScreen {}
