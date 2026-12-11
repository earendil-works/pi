// The things layer's write paths a built-in plugin's test makes fail (a fault injected with `mock.method` on their
// prototypes): a record's writes on the things store's line (`RecordWrites`), a row's facts (`RowFacts`), and the
// things store's name as its telemetry spans carry it (`THINGS_STORE`).

import { ThingsStore } from "../../src/things/contract.server.ts";

export { RowFacts } from "../../src/things/row-facts.ts";
export { RecordWrites } from "../../src/things/thing-records.ts";

/** The things store's name: a span of one of its members carries it as its `type`. */
export const THINGS_STORE = ThingsStore.name;
