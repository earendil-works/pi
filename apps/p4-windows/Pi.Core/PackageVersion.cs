// An MSIX package's version (ERNDL-1388): four parts, each 0 to 65535, compared as numbers part by part, as Windows
// compares them (`Package.Current.Id.Version`, the `.appinstaller`'s `Version`). Builds are `YYYY.MMDD.HHMM.0`, the
// commit's UTC minute (ERNDL-1219, "Build"), so a part may be written with a leading zero (`0108` is 108); compared as
// text, `2026.1208.959.0` would pass `2026.1208.1000.0`.
using System.Globalization;

namespace Pi.Core;

/// <summary>An MSIX package's four-part version.</summary>
public readonly record struct PackageVersion(ushort Major, ushort Minor, ushort Build, ushort Revision)
	: IComparable<PackageVersion>
{
	/// <summary>
	/// <paramref name="text"/> as a version: exactly four parts separated by dots, each of ASCII digits only (no sign,
	/// no space) and at most 65535; null otherwise.
	/// </summary>
	public static PackageVersion? Parse(string text)
	{
		var parts = text.Split('.');
		if (parts.Length != 4) return null;
		var numbers = new ushort[4];
		for (int i = 0; i < 4; i++)
		{
			// At most five digits: the number fits an int before it is checked against 65535.
			if (parts[i].Length is 0 or > 5 || !parts[i].All(char.IsAsciiDigit)) return null;
			int value = int.Parse(parts[i], CultureInfo.InvariantCulture);
			if (value > ushort.MaxValue) return null;
			numbers[i] = (ushort)value;
		}
		return new PackageVersion(numbers[0], numbers[1], numbers[2], numbers[3]);
	}

	/// <summary>Compares part by part, as numbers, the first part first.</summary>
	public int CompareTo(PackageVersion other)
	{
		int major = Major.CompareTo(other.Major);
		if (major != 0) return major;
		int minor = Minor.CompareTo(other.Minor);
		if (minor != 0) return minor;
		int build = Build.CompareTo(other.Build);
		return build != 0 ? build : Revision.CompareTo(other.Revision);
	}

	/// <summary>Whether <paramref name="left"/> is newer than <paramref name="right"/>.</summary>
	public static bool operator >(PackageVersion left, PackageVersion right) => left.CompareTo(right) > 0;

	/// <summary>Whether <paramref name="left"/> is older than <paramref name="right"/>.</summary>
	public static bool operator <(PackageVersion left, PackageVersion right) => left.CompareTo(right) < 0;

	/// <summary>The version as Windows writes it: <c>2026.1208.1614.0</c>, no leading zeros.</summary>
	public override string ToString() => $"{Major}.{Minor}.{Build}.{Revision}";
}
