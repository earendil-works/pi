// A script observed to its end (ScriptEnd.cs) is heard of once, as run or failed, never inside the call that sent
// it, also when the script failed before its call returned. The test's own thread (TestThread) is the window's
// dispatcher here.
using Pi.Core;

namespace Pi.Core.Tests;

[TestClass]
public sealed class ScriptEndTests
{
	[TestMethod]
	public void AFailureIsHeardOnceNeverInsideTheSendAlsoWhenTheScriptFailedAtOnce() => TestThread.Run(thread =>
	{
		// Opus, Astra, review round 3: the model relies on it since it no longer checks itself after a send.
		var heard = new List<string>();
		var refused = Task.FromException(new InvalidOperationException("refused at once"));
		var first = ScriptEnd.ObserveAsync(refused, () => heard.Add("ran"), () => heard.Add("failed"));
		Assert.AreEqual(0, heard.Count, "not inside the call");
		thread.Drain();
		CollectionAssert.AreEqual(new[] { "failed" }, heard);
		// Reported, not thrown on: a throw would end the app (Unawaited; Astra, the fixes' re-review).
		Assert.IsTrue(first.IsCompletedSuccessfully);

		var later = new TaskCompletionSource();
		var second = ScriptEnd.ObserveAsync(later.Task, () => heard.Add("ran"), () => heard.Add("failed"));
		later.SetException(new InvalidOperationException("failed later"));
		thread.Drain();
		CollectionAssert.AreEqual(new[] { "failed", "failed" }, heard);
		Assert.IsTrue(second.IsCompletedSuccessfully);
	});

	[TestMethod]
	public void AScriptThatRanIsHeardOfOnceNeverInsideTheSend() => TestThread.Run(thread =>
	{
		var heard = new List<string>();
		var ran = ScriptEnd.ObserveAsync(Task.CompletedTask, () => heard.Add("ran"), () => heard.Add("failed"));
		Assert.AreEqual(0, heard.Count, "not inside the call");
		thread.Drain();
		CollectionAssert.AreEqual(new[] { "ran" }, heard);
		Assert.IsTrue(ran.IsCompletedSuccessfully);
	});
}
