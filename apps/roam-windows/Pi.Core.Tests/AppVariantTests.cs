// The app's variants (AppVariant.cs), as Package/variants.conf defines them and the app reads them from its embedded
// copy: each variant's names and window icon; the running app's variant by its package's Name, public only for the
// public variant's, dev for the dev package (also test-signed: the same Name), unpackaged, and any other package (the
// earlier dev app's Earendil.PiDev).
using Pi.Core;

namespace Pi.Core.Tests;

[TestClass]
public sealed class AppVariantTests
{
	[TestMethod]
	public void TheDevVariantIsPiRoamDev()
	{
		Assert.AreEqual(
			new AppVariant("Earendil.PiRoamDev", "Pi Roam Dev", "pi-roam-dev-app", "PiDev.ico"), AppVariant.Dev);
	}

	[TestMethod]
	public void ThePublicVariantIsPiRoam()
	{
		Assert.AreEqual(new AppVariant("Earendil.PiRoam", "Pi Roam", "pi-roam-app", "Pi.ico"), AppVariant.Public);
	}

	[TestMethod]
	public void ThePublicPackageRunsThePublicVariant()
	{
		Assert.AreSame(AppVariant.Public, AppVariant.Running("Earendil.PiRoam"));
	}

	[TestMethod]
	public void EveryOtherPackageAndAnUnpackagedBuildRunTheDevVariant()
	{
		Assert.AreSame(AppVariant.Dev, AppVariant.Running("Earendil.PiRoamDev"));
		Assert.AreSame(AppVariant.Dev, AppVariant.Running(null));
		Assert.AreSame(AppVariant.Dev, AppVariant.Running("Earendil.PiDev"));
	}
}
