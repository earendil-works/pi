// A script's failure (ScriptFailure.cs) is heard once, never inside the call that sent it, also when the script failed
// before its call returned, and only while it still counts on the turn it is heard on; a script that ran is never heard
// of. The test's own thread (TestThread) is the window's dispatcher here.
using Pi.Core;

namespace Pi.Core.Tests;

[TestClass]
public sealed class ScriptFailureTests
{
	[TestMethod]
	public void AFailureIsHeardOnceNeverInsideTheSendAlsoWhenTheScriptFailedAtOnce() => TestThread.Run(thread =>
	{
		// Opus, Astra, review round 3: the model relies on it since it no longer checks itself after a send.
		int heard = 0;
		var refused = Task.FromException(new InvalidOperationException("refused at once"));
		var first = ScriptFailure.ObserveAsync(refused, () => true, () => heard++);
		Assert.AreEqual(0, heard, "not inside the call");
		thread.Drain();
		Assert.AreEqual(1, heard);
		// Reported, not thrown on: a throw would end the app (Unawaited; Astra, the fixes' re-review).
		Assert.IsTrue(first.IsCompletedSuccessfully);

		var later = new TaskCompletionSource();
		var second = ScriptFailure.ObserveAsync(later.Task, () => true, () => heard++);
		Assert.AreEqual(1, heard, "nothing failed yet");
		later.SetException(new InvalidOperationException("failed later"));
		thread.Drain();
		Assert.AreEqual(2, heard);
		Assert.IsTrue(second.IsCompletedSuccessfully);
	});

	[TestMethod]
	public void AFailureThatNoLongerCountsWhenItIsHeardReachesNoOne() => TestThread.Run(thread =>
	{
		// Opus, review of the migration, round 4: a pointer a newer one replaced between its failure and the turn it is
		// heard on asked the page again; the check is read on that turn.
		int heard = 0;
		bool counts = true;
		var replaced = ScriptFailure.ObserveAsync(
			Task.FromException(new OperationCanceledException("aborted")), () => counts, () => heard++);
		counts = false;
		thread.Drain();
		Assert.AreEqual(0, heard);
		Assert.IsTrue(replaced.IsCompletedSuccessfully);
	});

	[TestMethod]
	public void AScriptThatRanIsNeverHeardOf() => TestThread.Run(thread =>
	{
		int heard = 0;
		var ran = ScriptFailure.ObserveAsync(Task.CompletedTask, () => true, () => heard++);
		thread.Drain();
		Assert.AreEqual(0, heard);
		Assert.IsTrue(ran.IsCompletedSuccessfully);
	});
}
