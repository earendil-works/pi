// A page that answers for another case than it was asked, or for one that never ended (`test/component-tests.test.ts`): what
// nothing here does by itself, made here by standing in front of the page's own answer.
import { it } from "node:test";
import "@earendil-works/pi-roam/v1/testing/component";
import type { CasePlace, RunReport } from "../../src/api/v1/testing/in-page/page-tests.ts";

type Page = { runCase(place: CasePlace): Promise<RunReport> };
const page = (globalThis as unknown as { __piTests: Page }).__piTests;
const { runCase } = page;
page.runCase = async (place) => {
	const report = await runCase(place);
	switch (place.titles[0]) {
		case "red answered for another number":
			return { ...report, place: { ...report.place, nth: 1 } };
		case "red answered for another file":
			return { ...report, place: { ...report.place, file: "other.js" } };
		case "red answered for another title":
			return { ...report, place: { ...report.place, titles: ["another"] } };
		case "red never ended":
			return { ...report, ended: false };
		case "red without an answer":
			return undefined as unknown as RunReport;
		default:
			return report;
	}
};

it("red answered for another number", () => {});
it("red answered for another file", () => {});
it("red answered for another title", () => {});
it("red never ended", () => {});
it("red without an answer", () => {});
it("green answered as it is", () => {});
