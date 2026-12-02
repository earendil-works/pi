// The first values' document-created script (FirstValuesInstaller.cs): one installer puts the latest values in place,
// skipping values a later change replaced while an add was under way, and removes the script before it after each add,
// so one script stays registered through a sustained resize; the owner link waits for it, but not for a failed add of
// values or an origin replaced since, which goes on to the current ones; signed out the script in place stays, and a
// sign-in to another origin replaces it; a failed add fails the wait, and the next wait or change tries again; a
// removal that failed stays owed until a later run removes it. What the installer goes on with after an add runs on the
// test's own thread (TestThread).
using Pi.Core;

namespace Pi.Core.Tests;

[TestClass]
public sealed class FirstValuesInstallerTests
{
	static readonly Uri Pi = new("https://pi-stand-in.example");

	/// <summary>
	/// The web view's scripts as the installer sees them: each add held until the test lets it finish.
	/// </summary>
	readonly List<(string Source, TaskCompletionSource<string> Done)> adds = [];
	readonly List<string> removed = [];
	/// <summary>The scripts registered now: added and not removed.</summary>
	readonly HashSet<string> live = [];
	bool refuseRemoval;
	FirstValuesInstaller installer = null!;

	[TestInitialize]
	public void Make() => installer = new FirstValuesInstaller(
		source =>
		{
			var done = new TaskCompletionSource<string>();
			adds.Add((source, done));
			return done.Task;
		},
		id =>
		{
			if (refuseRemoval) throw new InvalidOperationException("refused");
			live.Remove(id);
			removed.Add(id);
		});

	/// <summary>
	/// Lets add <paramref name="index"/> finish as <paramref name="id"/>, registered, and runs what the installer goes
	/// on with.
	/// </summary>
	void Finish(TestThread thread, int index, string id)
	{
		live.Add(id);
		adds[index].Done.SetResult(id);
		thread.Drain();
	}

	static SafeAreas Width(double width) => SafeAreas.Measure(width, new CaptionBar(48, 0, 138));

	[TestMethod]
	public void ChangesWhileAnAddIsUnderWayInstallOnlyTheLatestValues() => TestThread.Run(thread =>
	{
		installer.Trust(Pi);
		installer.Update(Width(1000));
		var waiting = installer.InstalledAsync();
		foreach (var width in new[] { 1001.0, 1002, 1003 }) installer.Update(Width(width));
		Assert.AreEqual(1, adds.Count, "one add at a time");
		Finish(thread, 0, "one");
		Assert.AreEqual(2, adds.Count);
		StringAssert.Contains(adds[1].Source, Width(1003).ToJson(), "the latest values, the ones between skipped");
		Assert.IsFalse(waiting.IsCompleted, "the owner link waits for the current values");
		Finish(thread, 1, "two");
		Assert.IsTrue(waiting.IsCompletedSuccessfully);
		CollectionAssert.AreEqual(new[] { "one" }, removed);
		installer.Update(Width(1003));
		Assert.AreEqual(2, adds.Count, "the same values again add nothing");
	});

	[TestMethod]
	public void ASustainedResizeKeepsOneScriptRegistered() => TestThread.Run(thread =>
	{
		// Astra, review round 2: each add's predecessor stayed registered until the resize stopped, and a reload
		// meanwhile ran them all.
		installer.Trust(Pi);
		installer.Update(Width(1000));
		for (int round = 0; round < 5; round++)
		{
			installer.Update(Width(1001 + round));
			Finish(thread, round, $"script {round}");
			CollectionAssert.AreEqual(new[] { $"script {round}" }, live.ToArray(), $"after add {round}");
		}
	});

	[TestMethod]
	public void SignedOutTheScriptStaysAndASignInToAnotherOriginReplacesIt() => TestThread.Run(thread =>
	{
		installer.Update(Width(1000));
		installer.Trust(Pi);
		Finish(thread, 0, "one");
		// Signing in again (the page's process ended): nothing is removed or added, nothing to wait for.
		installer.Trust(null);
		Assert.IsTrue(installer.InstalledAsync().IsCompletedSuccessfully);
		installer.Trust(Pi);
		Assert.IsTrue(installer.InstalledAsync().IsCompletedSuccessfully, "the same origin: the script in place serves");
		Assert.AreEqual(1, adds.Count);
		Assert.AreEqual(0, removed.Count);
		installer.Trust(new Uri("https://other.example"));
		Finish(thread, 1, "two");
		StringAssert.Contains(adds[1].Source, "other.example");
		CollectionAssert.AreEqual(new[] { "one" }, removed);
	});

	[TestMethod]
	public void AFailedAddForValuesReplacedSinceFailsNoWaitBeforeOrAfter() => TestThread.Run(thread =>
	{
		installer.Trust(Pi);
		installer.Update(Width(1000));
		Finish(thread, 0, "one");
		installer.Update(Width(1001));
		// A load waits for 1001, and a resize goes back to 1000 (Astra, review round 3: the wait failed).
		var before = installer.InstalledAsync();
		installer.Update(Width(1000));
		// The add of 1001 fails; 1000 is in place already (Astra, the Polish re-review: the owner link never loaded).
		adds[1].Done.SetException(new InvalidOperationException("failed"));
		thread.Drain();
		Assert.IsTrue(before.IsCompletedSuccessfully, "a wait started before the failure");
		Assert.IsTrue(installer.InstalledAsync().IsCompletedSuccessfully, "a wait started after it");
		Assert.AreEqual(2, adds.Count, "nothing added again");
	});

	[TestMethod]
	public void AFailedAddForValuesReplacedSinceGoesOnToTheCurrentOnes() => TestThread.Run(thread =>
	{
		// Astra, review round 4: a load waited for 1001, the window went on to 1002, and the failure of 1001's add
		// failed the load without 1002 ever being tried.
		installer.Trust(Pi);
		installer.Update(Width(1000));
		Finish(thread, 0, "one");
		installer.Update(Width(1001));
		var waiting = installer.InstalledAsync();
		installer.Update(Width(1002));
		adds[1].Done.SetException(new InvalidOperationException("failed"));
		thread.Drain();
		Assert.AreEqual(3, adds.Count, "the current values tried");
		StringAssert.Contains(adds[2].Source, Width(1002).ToJson());
		Assert.IsFalse(waiting.IsCompleted, "the load waits for them");
		Finish(thread, 2, "three");
		Assert.IsTrue(waiting.IsCompletedSuccessfully);
		CollectionAssert.AreEqual(new[] { "one" }, removed);
		// Their own failure fails the run.
		installer.Update(Width(1003));
		var next = installer.InstalledAsync();
		adds[3].Done.SetException(new InvalidOperationException("failed too"));
		thread.Drain();
		Assert.IsTrue(next.IsFaulted);
	});

	[TestMethod]
	public void AFailedAddForAnOriginReplacedSinceGoesOnToTheCurrentOne() => TestThread.Run(thread =>
	{
		// The values the same, the origin changed meanwhile (Astra, the fixes' review of round 4).
		var other = new Uri("https://other.example");
		var third = new Uri("https://third.example");
		installer.Trust(Pi);
		installer.Update(Width(1000));
		Finish(thread, 0, "one");
		installer.Trust(other);
		var waiting = installer.InstalledAsync();
		installer.Trust(third);
		adds[1].Done.SetException(new InvalidOperationException("failed"));
		thread.Drain();
		StringAssert.Contains(adds[2].Source, "third.example");
		Finish(thread, 2, "three");
		Assert.IsTrue(waiting.IsCompletedSuccessfully);
		Assert.IsTrue(installer.Serves(third));
	});

	[TestMethod]
	public void AScriptWhoseRemovalFailedStaysOwedAndIsRemovedByTheNextRun() => TestThread.Run(thread =>
	{
		refuseRemoval = true;
		installer.Trust(Pi);
		installer.Update(Width(1000));
		Finish(thread, 0, "one");
		installer.Update(Width(1001));
		var run = installer.InstalledAsync();
		Finish(thread, 1, "two");
		Assert.IsTrue(run.IsFaulted, "the removal's failure is the run's");
		// Failing again: never done while the replaced script is still registered (Astra, the Polish re-review).
		Assert.IsTrue(installer.InstalledAsync().IsFaulted);
		refuseRemoval = false;
		Assert.IsTrue(installer.InstalledAsync().IsCompletedSuccessfully);
		CollectionAssert.AreEqual(new[] { "one" }, removed, "removed by the next run, nothing added again");
		Assert.AreEqual(2, adds.Count);
	});

	[TestMethod]
	public void AFailedAddFailsTheWaitAndTheNextWaitTriesAgain() => TestThread.Run(thread =>
	{
		installer.Trust(Pi);
		installer.Update(Width(1000));
		var waiting = installer.InstalledAsync();
		adds[0].Done.SetException(new InvalidOperationException("the browser ended"));
		thread.Drain();
		Assert.IsTrue(waiting.IsFaulted);
		Assert.IsFalse(installer.InstalledAsync().IsCompleted, "tried again for the next load");
		Assert.AreEqual(2, adds.Count);
	});
}
