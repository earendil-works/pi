// A child of build-memo.test.ts (Astra, worker bases round 2): run in a directory holding a `worker.ts` (`outside`),
// it loads esbuild there, moves into a checkout holding another `worker.ts`, and looks the relative entry up twice in
// a memo over the checkout, the outside file edited in between. esbuild resolves the entry against the working
// directory it saved when it loaded (`outside`), so the memo must build it every time: the second lookup has the edit,
// as a build without the memo does. Exits 1 when it does not.

import { mkdtemp, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context } from "../../../../src/context/index.ts";
import { BuildMemo } from "../../../../src/node/surfaces/build-memo.ts";
import { bundleWorkerBase } from "../../../../src/node/workers/base.ts";

const outside = process.cwd();
const checkout = await mkdtemp(join(outside, "checkout-"));
await writeFile(join(outside, "worker.ts"), 'console.log("outside");\n');
await writeFile(join(checkout, "worker.ts"), 'console.log("checkout");\n');
process.chdir(checkout);
const memo = new BuildMemo({ under: [checkout] });
const request = { entry: "./worker.ts", conditions: [] };
await memo.workerBase(request, () => bundleWorkerBase(request), context);
await writeFile(join(outside, "worker.ts"), 'console.log("outside, edited");\n');
const second = await memo.workerBase(request, () => bundleWorkerBase(request), context);
const fresh = await bundleWorkerBase(request);
const same = [...fresh.inputs].every(([file, hash]) => second.inputs.get(file) === hash);
console.log(JSON.stringify({ same, kept: memo.changedInputs() }));
process.exitCode = same ? 0 : 1;
