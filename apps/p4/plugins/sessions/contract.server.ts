// The sessions plugin's contract for server facets (`@earendil-works/p4/v1/server/sessions`): what other plugins'
// server code uses of sessions: the nearest session defaults at or above a workspace (`nearestDefaults`, read outside a
// hook: the coding plugin's project), and the `check` requirement a workspace kind making a session's place adds so
// that its model is one a new session's agents there are offered (`modelOfferedCheck`, target §8).

export { modelOfferedCheck } from "./choice-checks.ts";
export { nearestDefaults } from "./defaults-store.ts";
