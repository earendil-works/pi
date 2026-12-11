// Four-part package versions (PackageVersion.cs): parsed strictly, compared as numbers part by part, written as Windows
// writes them.
using Pi.Core;

namespace Pi.Core.Tests;

[TestClass]
public sealed class PackageVersionTests
{
	static PackageVersion V(string text) => PackageVersion.Parse(text) ?? throw new AssertFailedException(text);

	[TestMethod]
	public void VersionsCompareAsNumbersPartByPart()
	{
		// As text, 959 would pass 1000 and 9 would pass 10.
		Assert.IsTrue(V("2026.1208.1000.0") > V("2026.1208.959.0"));
		Assert.IsTrue(V("2026.1208.10.0") > V("2026.1208.9.0"));
		Assert.IsTrue(V("2027.101.0.0") > V("2026.1231.2359.0"), "a new year");
		Assert.IsTrue(V("2026.1209.0.0") > V("2026.1208.2359.0"), "a new day");
		Assert.IsTrue(V("1.0.0.1") > V("1.0.0.0"), "the last part counts");
		Assert.IsTrue(V("2.0.0.0") > V("1.65535.65535.65535"), "the first part decides");
		Assert.AreEqual(0, V("1.2.3.4").CompareTo(V("1.2.3.4")));
		Assert.IsFalse(V("1.2.3.4") < V("1.2.3.4"));
		Assert.IsFalse(V("1.2.3.4") > V("1.2.3.4"));
		Assert.AreEqual(V("2026.0108.0300.0"), V("2026.108.300.0"), "a leading zero changes nothing");
	}

	[TestMethod]
	public void OnlyFourPartsOfDigitsUpTo65535AreAVersion()
	{
		Assert.AreEqual(new PackageVersion(2026, 1208, 1614, 0), PackageVersion.Parse("2026.1208.1614.0"));
		Assert.AreEqual(new PackageVersion(65535, 0, 0, 0), PackageVersion.Parse("65535.0.0.0"));
		foreach (var text in new[]
		{
			"", "1.2.3", "1.2.3.4.5", "1..3.4", "65536.0.0.0", "99999.0.0.0", "100000.0.0.0", "-1.0.0.0", "+1.0.0.0",
			" 1.0.0.0", "1.0.0.0 ", "1.0.0.a", "١.0.0.0", "1.0.0.0x",
		})
			Assert.IsNull(PackageVersion.Parse(text), text);
	}

	[TestMethod]
	public void AVersionIsWrittenWithoutLeadingZeros() =>
		Assert.AreEqual("2026.108.300.0", V("2026.0108.0300.0").ToString());
}
