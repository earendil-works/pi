// Whether the run asks `one.test.tsx`'s case to fail.
export async function asked(): Promise<string> {
	return process.env.PI_ROAM_TEST_FAILS ?? "no";
}
