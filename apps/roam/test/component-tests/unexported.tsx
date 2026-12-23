// A component test file that takes a name its package doesn't export: it fails alone, the files beside it run.
import { it } from "node:test";
import * as web from "@earendil-works/pi-roam/v1/web";
// @ts-expect-error: the package has no such name.
import { noSuchName } from "@earendil-works/pi-roam/v1/web/kit";

it("never runs", () => console.log(web, noSuchName));
