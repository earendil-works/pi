// The other component file of the runner's test (`test/component-runner.test.ts`), beside `one.test.tsx` in its process.
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";

it("draws (two)", async () => {
	const page = await componentPage({ builtIns: [] });
	page.render(<p>drawn</p>);
	await page.screen.findByText("drawn");
});
