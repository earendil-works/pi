// The first values' document-created script (FirstValuesInstaller.cs): one installer puts the latest values in place,
// skipping values a later change replaced while an add was under way, and removes the script before it; the owner link
// waits for it, but not for a failed add of values replaced since; signed out the script in place stays, and a sign-in
// to another origin replaces it; a failed add reaches the observer and the next change tries again; a removal that
// failed stays owed until a later run removes it.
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
	readonly List<Task> observed = [];
	FirstValuesInstaller installer = null!;

	[TestInitialize]
	public void Make() => installer = new FirstValuesInstaller(
		source =>
		{
			var done = new TaskCompletionSource<string>();
			adds.Add((source, done));
			return done.Task;
		},
		removed.Add,
		observed.Add);

	/// <summary>
	/// Lets add <paramref name="index"/> finish as <paramref name="id"/>, and gives the installer a moment: the test
	/// host may run what waited for it later rather than at once.
	/// </summary>
	async Task Finish(int index, string id)
	{
		adds[index].Done.SetResult(id);
		await Task.Delay(50);
	}

	static SafeAreas Width(double width) => SafeAreas.Measure(width, new CaptionBar(48, 0, 138));

	[TestMethod]
	public async Task ChangesWhileAnAddIsUnderWayInstallOnlyTheLatestValues()
	{
		installer.Trust(Pi);
		installer.Update(Width(1000));
		var waiting = installer.InstalledAsync();
		foreach (var width in new[] { 1001.0, 1002, 1003 }) installer.Update(Width(width));
		Assert.AreEqual(1, adds.Count, "one add at a time");
		await Finish(0, "one");
		Assert.AreEqual(2, adds.Count);
		StringAssert.Contains(adds[1].Source, Width(1003).ToJson(), "the latest values, the ones between skipped");
		Assert.IsFalse(waiting.IsCompleted, "the owner link waits for the current values");
		await Finish(1, "two");
		Assert.IsTrue(waiting.IsCompletedSuccessfully);
		CollectionAssert.AreEqual(new[] { "one" }, removed);
		Assert.AreEqual(1, observed.Count, "one installer run");
		installer.Update(Width(1003));
		Assert.AreEqual(2, adds.Count, "the same values again add nothing");
	}

	[TestMethod]
	public async Task SignedOutTheScriptStaysAndASignInToAnotherOriginReplacesIt()
	{
		installer.Update(Width(1000));
		installer.Trust(Pi);
		await Finish(0, "one");
		// Signing in again (the page's process ended): nothing is removed or added, nothing to wait for.
		installer.Trust(null);
		Assert.IsTrue(installer.InstalledAsync().IsCompletedSuccessfully);
		installer.Trust(Pi);
		Assert.IsTrue(installer.InstalledAsync().IsCompletedSuccessfully, "the same origin: the script in place serves");
		Assert.AreEqual(1, adds.Count);
		Assert.AreEqual(0, removed.Count);
		installer.Trust(new Uri("https://other.example"));
		await Finish(1, "two");
		StringAssert.Contains(adds[1].Source, "other.example");
		CollectionAssert.AreEqual(new[] { "one" }, removed);
	}

	[TestMethod]
	public async Task AFailedAddForValuesReplacedSinceFailsNoLaterWait()
	{
		installer.Trust(Pi);
		installer.Update(Width(1000));
		await Finish(0, "one");
		installer.Update(Width(1001));
		installer.Update(Width(1000));
		// The add of 1001 fails; 1000 is in place already (Astra, the Polish re-review: the owner link never loaded).
		adds[1].Done.SetException(new InvalidOperationException("failed"));
		await Task.Delay(50);
		Assert.IsTrue(installer.InstalledAsync().IsCompletedSuccessfully);
	}

	[TestMethod]
	public async Task AScriptWhoseRemovalFailedStaysOwedAndIsRemovedByTheNextRun()
	{
		var failRemoval = true;
		var owed = new FirstValuesInstaller(
			source =>
			{
				var done = new TaskCompletionSource<string>();
				adds.Add((source, done));
				return done.Task;
			},
			id =>
			{
				if (failRemoval) throw new InvalidOperationException("refused");
				removed.Add(id);
			},
			observed.Add);
		owed.Trust(Pi);
		owed.Update(Width(1000));
		await Finish(0, "one");
		owed.Update(Width(1001));
		await Finish(1, "two");
		Assert.IsTrue(observed[^1].IsFaulted, "the removal's failure is the run's");
		// Failing again: never done while the replaced script is still registered (Astra, the Polish re-review).
		Assert.IsTrue(owed.InstalledAsync().IsFaulted);
		failRemoval = false;
		await owed.InstalledAsync();
		CollectionAssert.AreEqual(new[] { "one" }, removed, "removed by the next run, nothing added again");
		Assert.AreEqual(2, adds.Count);
	}

	[TestMethod]
	public async Task AFailedAddReachesTheObserverAndTheNextChangeTriesAgain()
	{
		installer.Trust(Pi);
		installer.Update(Width(1000));
		adds[0].Done.SetException(new InvalidOperationException("the browser ended"));
		await Task.Delay(50);
		Assert.IsTrue(observed[0].IsFaulted);
		Assert.IsFalse(installer.InstalledAsync().IsCompleted, "tried again for the owner link");
		Assert.AreEqual(2, adds.Count);
	}
}
