// Work started and never awaited (Unawaited.cs): its failure goes to whoever started it, once, and never out of it;
// work that ends well is never reported. Its later turns run on the test's own thread (TestThread).
using Pi.Core;

namespace Pi.Core.Tests;

[TestClass]
public sealed class UnawaitedTests
{
	[TestMethod]
	public void AFailureGoesToWhoeverStartedItOnce() => TestThread.Run(thread =>
	{
		var failed = new List<Exception>();
		var running = new TaskCompletionSource();
		Unawaited.Run(running.Task, failed.Add);
		var error = new InvalidOperationException("failed");
		running.SetException(error);
		// Rethrown, it would reach the test's thread and fail the drain.
		thread.Drain();
		CollectionAssert.AreEqual(new[] { error }, failed);
	});

	[TestMethod]
	public void WorkThatEndsWellIsNeverReported() => TestThread.Run(thread =>
	{
		var failed = new List<Exception>();
		Unawaited.Run(Task.CompletedTask, failed.Add);
		var running = new TaskCompletionSource();
		Unawaited.Run(running.Task, failed.Add);
		running.SetResult();
		thread.Drain();
		Assert.AreEqual(0, failed.Count);
	});
}
