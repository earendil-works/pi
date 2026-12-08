// The app as an MSIX package (ERNDL-1387): the bundle `PI_BUNDLE` names (`tools/vm package-test`, test-signed). It
// installs for the person signed in, without admin rights (the tests run with the desktop session's limited token),
// as "Pi" by "Earendil Inc."; launched as Start launches it (its AUMID) on a PC where Pi never ran, it shows its page,
// and its data lands in the real %LocalAppData%\Earendil.PiDev, not in the package's private folder: the manifest's
// win32App (packagedClassicApp redirects the folders the app creates under AppData to the package's LocalCache, which
// an uninstall deletes; ERNDL-1219, "What MSIX imposes"; the mutation fails the test, measured). Any Earendil.PiDev
// installed before goes first, and the bundle's package once the tests end: the app's data stays, as after any
// uninstall.
using System.Security.Principal;
using Windows.ApplicationModel;
using Windows.Management.Deployment;

namespace Pi.UITests;

[TestClass]
[TestCategory("Package")]
[DoNotParallelize]
public sealed class PackageTests
{
	/// <summary>The package's name (Package/AppxManifest.xml), also the app's data folder's (App.DataName).</summary>
	const string Name = "Earendil.PiDev";

	static readonly PackageManager Packages = new();
	static Package installed = null!;

	/// <summary>
	/// Installs the bundle as the person installs it, for this user, after removing any Earendil.PiDev there was.
	/// </summary>
	[ClassInitialize]
	public static async Task Install(TestContext context)
	{
		await Remove();
		// A trust boundary: the environment `tools/vm package-test` sets.
		var bundle = Environment.GetEnvironmentVariable("PI_BUNDLE")
			?? throw new InvalidOperationException("PI_BUNDLE names no bundle: run tools/vm package-test");
		var result = await Packages.AddPackageByUriAsync(new Uri(bundle), new AddPackageOptions());
		if (result.ExtendedErrorCode is not null)
			throw new InvalidOperationException($"{bundle} not installed: {result.ErrorText}");
		installed = Mine().Single();
	}

	[ClassCleanup]
	public static Task Uninstall() => Remove();

	[TestMethod]
	public void ItInstallsForThePersonWithoutAdminRightsAsPiByEarendil()
	{
		Assert.IsFalse(
			new WindowsPrincipal(WindowsIdentity.GetCurrent()).IsInRole(WindowsBuiltInRole.Administrator),
			"the bundle was installed with an administrator's token");
		Assert.AreEqual("Pi", installed.DisplayName);
		// App Installer names the publisher by the signer's CN (the package's Publisher, which is the signer's subject),
		// Start and Settings by the manifest's PublisherDisplayName.
		Assert.IsTrue(
			installed.Id.Publisher.StartsWith("CN=Earendil Inc., ", StringComparison.Ordinal), installed.Id.Publisher);
		Assert.AreEqual("Earendil Inc.", installed.PublisherDisplayName);
	}

	/// <summary>
	/// On a PC where Pi never ran: the data folder is moved aside for the test and put back afterwards (a packaged
	/// classic app's writes are redirected only for files and folders it creates; it changes existing ones in place).
	/// </summary>
	[TestMethod]
	public void ItsDataLandsInLocalAppDataNotInThePackagesPrivateFolder()
	{
		var local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
		var data = Path.Combine(local, Name);
		var aside = $"{data}.package-test-{Guid.NewGuid():n}";
		var redirected = Path.Combine(local, "Packages", installed.Id.FamilyName, "LocalCache", "Local", Name);
		if (Directory.Exists(data)) Directory.Move(data, aside);
		try
		{
			using (var app = PiApp.LaunchPackaged(installed.Id.FamilyName + "!Pi")) app.WaitForPage();
			Assert.IsTrue(
				Directory.Exists(data) && Directory.EnumerateFiles(data, "*", SearchOption.AllDirectories).Any(),
				$"nothing written to {data}");
			Assert.IsFalse(Directory.Exists(redirected), $"the app's data went to the package's {redirected}");
		}
		finally
		{
			PiApp.RemoveFolder(data);
			if (Directory.Exists(aside)) Directory.Move(aside, data);
		}
	}

	/// <summary>The Earendil.PiDev packages installed for this user.</summary>
	static IEnumerable<Package> Mine() =>
		Packages.FindPackagesForUser(string.Empty).Where(package => package.Id.Name == Name);

	/// <summary>Removes every Earendil.PiDev package installed for this user.</summary>
	static async Task Remove()
	{
		foreach (var package in Mine().ToList())
		{
			var result = await Packages.RemovePackageAsync(package.Id.FullName);
			if (result.ExtendedErrorCode is not null)
				throw new InvalidOperationException($"{package.Id.FullName} not removed: {result.ErrorText}");
		}
	}
}
