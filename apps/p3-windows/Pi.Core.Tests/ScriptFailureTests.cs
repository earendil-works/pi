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
		var heard = new List<Exception>();
		var refused = new InvalidOperationException("refused at once");
		var first = ScriptFailure.ObserveAsync(Task.FromException(refused), () => true, heard.Add);
		Assert.AreEqual(0, heard.Count, "not inside the call");
		thread.Drain();
		CollectionAssert.AreEqual(new[] { refused }, heard);
		// Reported, not thrown on: a throw would end the app (Unawaited; Astra, the fixes' re-review).
		Assert.IsTrue(first.IsCompletedSuccessfully);

		var later = new TaskCompletionSource();
		var failed = new InvalidOperationException("failed later");
		var second = ScriptFailure.ObserveAsync(later.Task, () => true, heard.Add);
		Assert.AreEqual(1, heard.Count, "nothing failed yet");
		later.SetException(failed);
		thread.Drain();
		CollectionAssert.AreEqual(new[] { refused, failed }, heard);
		Assert.IsTrue(second.IsCompletedSuccessfully);
	});

	[TestMethod]
	public void AFailureThatNoLongerCountsWhenItIsHeardReachesNoOne() => TestThread.Run(thread =>
	{
		// Opus, review of the migration, round 4: a pointer a newer one replaced between its failure and the turn it is
		// heard on asked the page again; the check is read on that turn.
		var heard = new List<Exception>();
		bool counts = true;
		var replaced = ScriptFailure.ObserveAsync(
			Task.FromException(new OperationCanceledException("aborted")), () => counts, heard.Add);
		counts = false;
		thread.Drain();
		Assert.AreEqual(0, heard.Count);
		Assert.IsTrue(replaced.IsCompletedSuccessfully);
	});

	[TestMethod]
	public void AScriptThatRanIsNeverHeardOf() => TestThread.Run(thread =>
	{
		var heard = new List<Exception>();
		var ran = ScriptFailure.ObserveAsync(Task.CompletedTask, () => true, heard.Add);
		thread.Drain();
		Assert.AreEqual(0, heard.Count);
		Assert.IsTrue(ran.IsCompletedSuccessfully);
	});
}
