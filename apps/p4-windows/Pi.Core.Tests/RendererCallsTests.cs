// The sign-in's calls into the page's process (RendererCalls.cs): a call answers as made; one waiting when the process
// ends fails then, though it never completes, also one that waited across a commit; one asked for while the process is
// gone fails at once, never made; only a commit of a navigation started since the end lets calls through again, not a
// late commit of one from before it, nor a start, nor one that ended (its commit came before its end).
using Pi.Core;

namespace Pi.Core.Tests;

[TestClass]
public sealed class RendererCallsTests
{
	/// <summary>A call that never completes.</summary>
	static Task<string> Never() => new TaskCompletionSource<string>().Task;

	[TestMethod]
	public void ACallAnswersAsMade() => TestThread.Run(async _ =>
	{
		var calls = new RendererCalls();
		Assert.AreEqual("valid", await calls.RunAsync(() => Task.FromResult("valid")));
	});

	[TestMethod]
	public void ACallWaitingWhenTheProcessEndsFailsAndNoneIsMadeUntilANewDocumentCommits() => TestThread.Run(async _ =>
	{
		// Opus, Astra, sign-in review round 7: a call made after the process ended, before any next document, waited
		// for good (the redemption, its owner link answered late).
		var calls = new RendererCalls();
		calls.NavigationStarted(1);
		var waiting = calls.RunAsync(Never);
		calls.ProcessEnded();
		await Assert.ThrowsExactlyAsync<InvalidOperationException>(() => waiting);
		int made = 0;
		Func<Task<string>> call = () =>
		{
			made++;
			return Task.FromResult("kept");
		};
		await Assert.ThrowsExactlyAsync<InvalidOperationException>(() => calls.RunAsync(call));
		// Astra, rounds 8 and 9: navigation 2 starting is no process yet, nor is navigation 1's commit, told after the
		// end (also with 2 started since); 2's commit is.
		calls.NavigationStarted(2);
		await Assert.ThrowsExactlyAsync<InvalidOperationException>(() => calls.RunAsync(call));
		calls.DocumentCommitted(1);
		await Assert.ThrowsExactlyAsync<InvalidOperationException>(() => calls.RunAsync(call));
		Assert.AreEqual(0, made, "never made while the process is gone");
		calls.DocumentCommitted(2);
		Assert.AreEqual("kept", await calls.RunAsync(call));
		Assert.AreEqual(1, made);
	});

	[TestMethod]
	public void OnlyANavigationSinceTheLatestEndBringsAProcess() => TestThread.Run(async _ =>
	{
		// Astra, sign-in review round 10: navigation 2 started between two ends; its late commit after the second is no
		// process.
		var calls = new RendererCalls();
		calls.ProcessEnded();
		calls.NavigationStarted(2);
		calls.ProcessEnded();
		calls.DocumentCommitted(2);
		int made = 0;
		Func<Task<string>> call = () =>
		{
			made++;
			return Task.FromResult("kept");
		};
		await Assert.ThrowsExactlyAsync<InvalidOperationException>(() => calls.RunAsync(call));
		Assert.AreEqual(0, made);
		calls.NavigationStarted(3);
		calls.DocumentCommitted(3);
		Assert.AreEqual("kept", await calls.RunAsync(call));
	});

	[TestMethod]
	public void ANavigationThatEndedBringsNoProcess() => TestThread.Run(async _ =>
	{
		// Astra, sign-in review round 9: navigations that ended without a commit stayed counted for good.
		var calls = new RendererCalls();
		calls.ProcessEnded();
		calls.NavigationStarted(1);
		calls.NavigationEnded(1);
		calls.DocumentCommitted(1);
		await Assert.ThrowsExactlyAsync<InvalidOperationException>(() => calls.RunAsync(() => Task.FromResult("kept")));
	});

	[TestMethod]
	public void ACallWaitingAcrossACommitStillFailsAtTheProcesssEnd() => TestThread.Run(async _ =>
	{
		// Astra, sign-in review round 8: a commit with the process there must not let go of the calls waiting.
		var calls = new RendererCalls();
		var waiting = calls.RunAsync(Never);
		calls.NavigationStarted(1);
		calls.DocumentCommitted(1);
		calls.ProcessEnded();
		await Assert.ThrowsExactlyAsync<InvalidOperationException>(() => waiting);
	});
}
