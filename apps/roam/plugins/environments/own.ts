// What the environments plugin's facets share: not its public API (its contract files).

import type { MachineFetch } from "./contract.ts";

/** The plain fetch as a `MachineFetch` (This device's, the server's own), called without a receiver. */
export const plainFetch: MachineFetch = (input, init) => fetch(input, init);
