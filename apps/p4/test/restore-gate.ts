// The things layer's restore gate (`src/things/restores.ts`) for plugin tests that step into a restore's begin (the
// backup's onboarding tests): a plugin's test reaches the base only through `/v1*` or a shared `test/` helper.

export { RestoreGate } from "../src/things/restores.ts";
