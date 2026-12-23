// A group of component test files in one process (`scripts/test.ts`): their bundle, their Chromium and their server start
// once, each file a suite of its own (`src/api/v1/testing/in-page/run-in-page.ts`). Without a Chromium each says
// so and is skipped.

import { relative } from "node:path";
import { describe } from "node:test";
import { chromiumPath, NO_CHROMIUM } from "../src/api/v1/testing/chromium-path.ts";
import { runInPage } from "../src/api/v1/testing/in-page/run-in-page.ts";

/** The group's files, full paths. */
const files = JSON.parse(process.env.PI_ROAM_TEST_GROUP!) as readonly string[];

if (chromiumPath() !== undefined) await runInPage(files);
else for (const file of files) describe(relative(process.cwd(), file), { skip: NO_CHROMIUM }, () => {});
