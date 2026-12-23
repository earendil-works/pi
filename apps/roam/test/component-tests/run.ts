// Runs the component test files `PI_ROAM_COMPONENT_FILES` names in one page (`test/component-tests.test.ts`).
import { join } from "node:path";
import { runInPage } from "../../src/api/v1/testing/in-page/run-in-page.ts";

await runInPage(process.env.PI_ROAM_COMPONENT_FILES!.split(" ").map((name) => join(import.meta.dirname, name)));
