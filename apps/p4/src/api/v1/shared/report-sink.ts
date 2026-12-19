// Where `reportError` hands what it reports besides its console line: nowhere on the server and in workers; on the
// page, the page's error collector (`web/page-errors.ts`), which its entry sets once, before any plugin runs, so the
// errors page code reports reach the server too. One `/v1` instance serves every plugin of a page, so one sink sees
// every report there. Not part of the API: only the page's entry sets it.

/** What takes a report: its words (`"<plugin>: …"`) and the error. */
export type ReportSink = (what: string, error: unknown) => void;

/** The sink, once the page's entry set it. */
let sink: ReportSink | undefined;

/** Sets the sink `reportError` hands each report to: the page's entry, once. */
export function setReportSink(next: ReportSink): void {
	sink = next;
}

/** The sink, if the page's entry set one. */
export function reportSink(): ReportSink | undefined {
	return sink;
}
