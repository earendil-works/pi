// A bundle's own identity read from parts of its file (BundleManifest.cs), with the ranges ReadAsync asks for, served
// from the file in memory: the central directory from the file's last bytes (a plain zip, ZIP64's records as MSIX
// writes them, a comment after them), or with a second range when it starts before them; the manifest's entry in it
// (its 64-bit sizes and offset in ZIP64's extra field); its local header, with a second range when its extra field is
// longer than the first one guessed; the identity of a deflated or stored manifest; at most four ranges. Cut-off and
// foreign bytes, another manifest, a manifest that inflates past the cap, a DTD, offsets and lengths that would wrap
// or point past the file, and a range answered with other bytes give none, never an exception. Feed and bundle:
// offered only when the bundle names the feed's package and version (UpdateFeed.Confirm).
using System.Buffers.Binary;
using System.IO.Compression;
using System.Text;
using Pi.Core;

namespace Pi.Core.Tests;

[TestClass]
public sealed class BundleManifestTests
{
	const string Manifest = """
		<?xml version="1.0" encoding="UTF-8"?>
		<Bundle xmlns="http://schemas.microsoft.com/appx/2013/bundle" SchemaVersion="5.0">
		  <Identity Name="Earendil.PiRoamDev" Publisher="CN=Earendil Inc, O=Earendil Inc, L=Wilmington, S=Delaware, C=US"
		    Version="2026.1208.1700.0" />
		  <Packages />
		</Bundle>
		""";

	static readonly BundleIdentity Pi = new(
		"Earendil.PiRoamDev",
		"CN=Earendil Inc, O=Earendil Inc, L=Wilmington, S=Delaware, C=US",
		new PackageVersion(2026, 1208, 1700, 0));

	/// <summary>
	/// A zip as a bundle is laid out: a package first, the manifest, then the block map, and
	/// <paramref name="more"/> small entries after them (so many make a central directory longer than the first range).
	/// </summary>
	static byte[] Zip(
		string manifest = Manifest, CompressionLevel level = CompressionLevel.Optimal, string? comment = null,
		int more = 0)
	{
		using var stream = new MemoryStream();
		using (var zip = new ZipArchive(stream, ZipArchiveMode.Create, true))
		{
			Write(
				zip, "Pi-Roam-Dev_2026.1208.1700.0_arm64.msix", new string('p', 100_000), CompressionLevel.NoCompression);
			Write(zip, BundleManifest.Path, manifest, level);
			Write(zip, "AppxBlockMap.xml", "<BlockMap />", CompressionLevel.Optimal);
			for (int i = 0; i < more; i++)
				Write(zip, $"Assets/{i:D6}-{new string('a', 40)}.png", "", CompressionLevel.NoCompression);
			if (comment is not null) zip.Comment = comment;
		}
		return stream.ToArray();
	}

	/// <summary>The ranges of a file in memory, as a host answers them, and those asked for.</summary>
	sealed class Host(byte[] file)
	{
		public List<BundleRange> Asked { get; } = [];

		public Task<RangeAnswer> Read(BundleRange range, CancellationToken cancellation)
		{
			Asked.Add(range);
			byte[] bytes = range switch
			{
				BundleRange.Last last => file[(int)Math.Max(0, file.Length - last.Length)..],
				BundleRange.Span span when span.Offset >= 0 && span.Length > 0 &&
					span.Offset + span.Length <= file.Length => file[(int)span.Offset..(int)(span.Offset + span.Length)],
				_ => throw new AssertFailedException($"a range outside the file: {range}"),
			};
			return Task.FromResult(new RangeAnswer(bytes, file.Length));
		}
	}

	static void Write(ZipArchive zip, string name, string text, CompressionLevel level)
	{
		using var entry = zip.CreateEntry(name, level).Open();
		entry.Write(Encoding.UTF8.GetBytes(text));
	}

	/// <summary>The identity read from <paramref name="file"/> with the ranges the updater asks for.</summary>
	static BundleIdentity? Read(byte[] file) => Read(new Host(file));

	static BundleIdentity? Read(Host host)
	{
		var identity = BundleManifest.ReadAsync(host.Read, CancellationToken.None).GetAwaiter().GetResult();
		Assert.IsTrue(host.Asked.Count <= 4, $"{host.Asked.Count} ranges");
		return identity;
	}

	[TestMethod]
	public void TheManifestsIdentityIsRead()
	{
		Assert.AreEqual(Pi, Read(Zip()));
		Assert.AreEqual(Pi, Read(Zip(level: CompressionLevel.NoCompression)), "stored");
		Assert.AreEqual(Pi, Read(Zip(comment: "a comment after the end record")));
	}

	[TestMethod]
	public void ADirectoryBeforeTheLastBytesAndALongLocalHeaderTakeOneRangeMoreEach()
	{
		var host = new Host(Zip(more: 1500));
		Assert.AreEqual(Pi, Read(host));
		Assert.AreEqual(3, host.Asked.Count, "the last bytes, the directory, the manifest");
		var hand = new Host(HandZip(localExtra: 2000));
		Assert.AreEqual(Pi, Read(hand));
		Assert.AreEqual(3, hand.Asked.Count, "the last bytes, the manifest guessed short, the manifest");
	}

	[TestMethod]
	public void OffsetsAndLengthsThatWouldWrapOrPassTheFileGiveNone()
	{
		// ZIP64's record naming a directory near the top of the 64-bit range (its sum would wrap).
		var zip64 = AsZip64(Zip());
		int record = zip64.Length - 22 - 20 - 56;
		BinaryPrimitives.WriteUInt64LittleEndian(zip64.AsSpan(record + 48), ulong.MaxValue - 100);
		Assert.IsNull(BundleManifest.Directory(zip64, zip64.Length));
		// The locator naming a record before the last bytes, or past them.
		var locator = AsZip64(Zip());
		BinaryPrimitives.WriteUInt64LittleEndian(locator.AsSpan(locator.Length - 22 - 20 + 8), ulong.MaxValue - 10);
		Assert.IsNull(BundleManifest.Directory(locator, locator.Length));
		Assert.IsNull(BundleManifest.Directory(locator.AsSpan(1000), locator.Length - 1000));
		// An empty directory.
		var empty = Zip();
		BinaryPrimitives.WriteUInt32LittleEndian(empty.AsSpan(empty.Length - 22 + 12), 0);
		Assert.IsNull(BundleManifest.Directory(empty, empty.Length));
		// The manifest's header at the top of the 64-bit range: no range is asked for it.
		var far = new Host(HandZip(headerOffset: long.MaxValue));
		Assert.IsNull(Read(far));
		Assert.AreEqual(1, far.Asked.Count);
	}

	[TestMethod]
	public void ARangeAnsweredWithOtherBytesGivesNone()
	{
		var file = Zip(more: 1500);
		var host = new Host(file);
		Task<RangeAnswer> Short(BundleRange range, CancellationToken cancellation) =>
			range is BundleRange.Span
				? Task.FromResult(new RangeAnswer(new byte[10], file.Length))
				: host.Read(range, cancellation);
		Assert.IsNull(BundleManifest.ReadAsync(Short, CancellationToken.None).GetAwaiter().GetResult());
		Task<RangeAnswer> Grown(BundleRange range, CancellationToken cancellation) =>
			range is BundleRange.Span
				? host.Read(range, cancellation).ContinueWith(answer => answer.Result with { FileLength = file.Length + 1 })
				: host.Read(range, cancellation);
		Assert.IsNull(BundleManifest.ReadAsync(Grown, CancellationToken.None).GetAwaiter().GetResult());
	}

	[TestMethod]
	public void ARangesAnswerIsTakenOnlyWhenItIsExactlyTheRangeAsked()
	{
		var last = new BundleRange.Last(65536);
		Assert.IsTrue(BundleManifest.Answers(last, "bytes", 34464, 99999, 100000));
		Assert.IsTrue(BundleManifest.Answers(last, "Bytes", 34464, 99999, 100000), "a unit in another case");
		Assert.IsTrue(BundleManifest.Answers(last, "bytes", 0, 999, 1000), "a file shorter than the range");
		Assert.IsFalse(BundleManifest.Answers(last, "bytes", 0, 65535, 100000), "the first bytes for the last");
		Assert.IsFalse(BundleManifest.Answers(last, "bytes", 34463, 99998, 100000), "shifted, of the same length");
		Assert.IsFalse(BundleManifest.Answers(last, "items", 34464, 99999, 100000));
		var span = new BundleRange.Span(1000, 500);
		Assert.IsTrue(BundleManifest.Answers(span, "bytes", 1000, 1499, 100000));
		Assert.IsFalse(BundleManifest.Answers(span, "bytes", 1001, 1500, 100000), "shifted, of the same length");
		Assert.IsFalse(BundleManifest.Answers(span, "bytes", 1000, 1399, 100000), "shorter");
		Assert.IsFalse(BundleManifest.Answers(span, "bytes", 1000, 1499, 1200), "past the file's end");
		var large = new BundleRange.Span(0, BundleManifest.MaxDirectory + 1);
		Assert.IsFalse(BundleManifest.Answers(large, "bytes", 0, BundleManifest.MaxDirectory, 10_000_000), "too large");
	}

	[TestMethod]
	public void TheCentralDirectoryIsFoundFromTheLastBytes()
	{
		var file = Zip();
		var directory = BundleManifest.Directory(file.AsSpan(file.Length - 100), file.Length);
		Assert.IsNotNull(directory);
		Assert.AreEqual((byte)'P', file[directory.Value.Offset], "at its first entry's signature");
		// A tail too short to hold the end record, and bytes of no zip.
		Assert.IsNull(BundleManifest.Directory(file.AsSpan(file.Length - 10), file.Length));
		Assert.IsNull(BundleManifest.Directory(new byte[1000], 1000));
		// A record naming a directory past the file's end.
		Assert.IsNull(BundleManifest.Directory(file, file.Length - 50_000));
	}

	[TestMethod]
	public void Zip64sRecordsGiveTheCentralDirectory()
	{
		var file = Zip();
		var plain = BundleManifest.Directory(file, file.Length)!.Value;
		var zip64 = AsZip64(file);
		Assert.AreEqual(plain, BundleManifest.Directory(zip64, zip64.Length));
		Assert.AreEqual(Pi, Read(zip64));
		// The locator missing: no directory.
		var noLocator = zip64.ToArray();
		BinaryPrimitives.WriteUInt32LittleEndian(noLocator.AsSpan(noLocator.Length - 22 - 20), 0);
		Assert.IsNull(BundleManifest.Directory(noLocator, noLocator.Length));
	}

	[TestMethod]
	public void Zip64sExtraFieldGivesTheEntrysSizesAndOffset()
	{
		byte[] name = Encoding.ASCII.GetBytes(BundleManifest.Path);
		var extra = new byte[4 + 24];
		BinaryPrimitives.WriteUInt16LittleEndian(extra, 0x0001);
		BinaryPrimitives.WriteUInt16LittleEndian(extra.AsSpan(2), 24);
		BinaryPrimitives.WriteUInt64LittleEndian(extra.AsSpan(4), 5000);
		BinaryPrimitives.WriteUInt64LittleEndian(extra.AsSpan(12), 1200);
		BinaryPrimitives.WriteUInt64LittleEndian(extra.AsSpan(20), 6_000_000_000);
		var entry = DirectoryEntry(name, extra, uint.MaxValue, uint.MaxValue, uint.MaxValue);
		Assert.AreEqual(new ManifestEntry(6_000_000_000, 1200, true), BundleManifest.Entry(entry));
		// All ones with no extra field to say what they are.
		Assert.IsNull(BundleManifest.Entry(DirectoryEntry(name, [], uint.MaxValue, uint.MaxValue, uint.MaxValue)));
	}

	[TestMethod]
	public void CutOffOrForeignBytesGiveNoIdentity()
	{
		var file = Zip();
		var directory = BundleManifest.Directory(file, file.Length)!.Value;
		var entries = file.AsSpan((int)directory.Offset, (int)directory.Length);
		int first = 46 + BinaryPrimitives.ReadUInt16LittleEndian(entries[28..]) +
			BinaryPrimitives.ReadUInt16LittleEndian(entries[30..]) +
			BinaryPrimitives.ReadUInt16LittleEndian(entries[32..]);
		Assert.IsNotNull(BundleManifest.Entry(entries));
		Assert.IsNull(BundleManifest.Entry(entries[..(first + 50)]), "a directory cut off within the manifest's entry");
		Assert.IsNull(BundleManifest.HeaderLength(new byte[20]));
		Assert.IsNull(BundleManifest.HeaderLength(file.AsSpan(1)), "no local header there");
		Assert.IsNull(BundleManifest.Identity([1, 2, 3, 4], deflated: true));
		Assert.IsNull(Read(Zip(manifest: "<Package><Identity Name=\"Earendil.PiRoamDev\" /></Package>")));
		Assert.IsNull(Read(Zip(manifest: Manifest.Replace("2026.1208.1700.0", "2026.1208", StringComparison.Ordinal))));
		string dtd = "<?xml version=\"1.0\"?><!DOCTYPE Bundle [<!ENTITY n \"Earendil.PiRoamDev\">]>" +
			"<Bundle><Identity Name=\"&n;\" Publisher=\"CN=x\" Version=\"1.0.0.0\" /></Bundle>";
		Assert.IsNull(Read(Zip(manifest: dtd)));
	}

	[TestMethod]
	public void AManifestPastTheCapIsNotRead()
	{
		string padding = $"<!--{new string('x', BundleManifest.MaxManifest)}-->";
		string large = Manifest.Replace("<Packages />", padding + "<Packages />", StringComparison.Ordinal);
		Assert.IsNull(Read(Zip(manifest: large)), "its sizes in the directory");
		// Deflated, it is small in the directory but inflates past the cap.
		using var deflated = new MemoryStream();
		using (var deflating = new DeflateStream(deflated, CompressionLevel.Optimal, true))
			deflating.Write(Encoding.UTF8.GetBytes(large));
		Assert.IsNull(BundleManifest.Identity(deflated.ToArray(), deflated: true), "inflated");
	}

	[TestMethod]
	public void AnOfferStandsOnlyWhenItsBundleNamesTheFeedsPackageAndVersion()
	{
		var channel = new ChannelFeed(new("https://dl.earendil.com/pi-roam-windows-dev/nightly/Pi.appinstaller"), Pi.Name,
			Pi.Publisher);
		var offer = new FeedReading.Offer(Pi.Version, new("https://dl.earendil.com/pi-roam-windows-dev/nightly/files/b"));
		var other = new FeedReading.Refused(FeedRefusal.OtherBundle);
		Assert.AreEqual(offer, UpdateFeed.Confirm(offer, Pi, channel));
		Assert.AreEqual(other, UpdateFeed.Confirm(offer, null, channel), "not a bundle");
		Assert.AreEqual(other, UpdateFeed.Confirm(offer, Pi with { Publisher = "CN=Pi other signer (test)" }, channel));
		Assert.AreEqual(other, UpdateFeed.Confirm(offer, Pi with { Name = "Earendil.Pi" }, channel));
		Assert.AreEqual(other, UpdateFeed.Confirm(offer, Pi with { Version = new(2026, 1208, 1600, 0) }, channel));
	}

	/// <summary>
	/// <paramref name="zip"/> with ZIP64's end records as MSIX writes them: the end record's directory size and offset
	/// all ones, ZIP64's record and locator before it.
	/// </summary>
	static byte[] AsZip64(byte[] zip)
	{
		int end = zip.Length - 22;
		long length = BinaryPrimitives.ReadUInt32LittleEndian(zip.AsSpan(end + 12));
		long offset = BinaryPrimitives.ReadUInt32LittleEndian(zip.AsSpan(end + 16));
		var record = new byte[56];
		BinaryPrimitives.WriteUInt32LittleEndian(record, 0x06064b50);
		BinaryPrimitives.WriteUInt64LittleEndian(record.AsSpan(4), 44);
		BinaryPrimitives.WriteUInt64LittleEndian(record.AsSpan(40), (ulong)length);
		BinaryPrimitives.WriteUInt64LittleEndian(record.AsSpan(48), (ulong)offset);
		var locator = new byte[20];
		BinaryPrimitives.WriteUInt32LittleEndian(locator, 0x07064b50);
		BinaryPrimitives.WriteUInt64LittleEndian(locator.AsSpan(8), (ulong)end);
		var endRecord = zip.AsSpan(end).ToArray();
		BinaryPrimitives.WriteUInt32LittleEndian(endRecord.AsSpan(12), uint.MaxValue);
		BinaryPrimitives.WriteUInt32LittleEndian(endRecord.AsSpan(16), uint.MaxValue);
		return [.. zip.AsSpan(0, end), .. record, .. locator, .. endRecord];
	}

	/// <summary>
	/// A zip of one stored manifest, written by hand: its local header with an extra field of
	/// <paramref name="localExtra"/> bytes, its central directory entry, the end record; the entry's header offset
	/// <paramref name="headerOffset"/> (through ZIP64's extra field) when given.
	/// </summary>
	static byte[] HandZip(int localExtra = 0, long? headerOffset = null)
	{
		byte[] name = Encoding.ASCII.GetBytes(BundleManifest.Path);
		byte[] data = Encoding.UTF8.GetBytes(Manifest);
		var local = new byte[30 + name.Length + localExtra];
		BinaryPrimitives.WriteUInt32LittleEndian(local, 0x04034b50);
		BinaryPrimitives.WriteUInt16LittleEndian(local.AsSpan(26), (ushort)name.Length);
		BinaryPrimitives.WriteUInt16LittleEndian(local.AsSpan(28), (ushort)localExtra);
		name.CopyTo(local, 30);
		byte[] extra = [];
		uint offset = 0;
		if (headerOffset is { } far)
		{
			extra = new byte[12];
			BinaryPrimitives.WriteUInt16LittleEndian(extra, 0x0001);
			BinaryPrimitives.WriteUInt16LittleEndian(extra.AsSpan(2), 8);
			BinaryPrimitives.WriteUInt64LittleEndian(extra.AsSpan(4), (ulong)far);
			offset = uint.MaxValue;
		}
		var entry = DirectoryEntry(name, extra, (uint)data.Length, (uint)data.Length, offset);
		BinaryPrimitives.WriteUInt16LittleEndian(entry.AsSpan(10), 0);
		var end = new byte[22];
		BinaryPrimitives.WriteUInt32LittleEndian(end, 0x06054b50);
		BinaryPrimitives.WriteUInt16LittleEndian(end.AsSpan(8), 1);
		BinaryPrimitives.WriteUInt16LittleEndian(end.AsSpan(10), 1);
		BinaryPrimitives.WriteUInt32LittleEndian(end.AsSpan(12), (uint)entry.Length);
		BinaryPrimitives.WriteUInt32LittleEndian(end.AsSpan(16), (uint)(local.Length + data.Length));
		return [.. local, .. data, .. entry, .. end];
	}

	/// <summary>One deflated central directory entry for <paramref name="name"/> with these fields.</summary>
	static byte[] DirectoryEntry(byte[] name, byte[] extra, uint compressed, uint uncompressed, uint offset)
	{
		var entry = new byte[46 + name.Length + extra.Length];
		BinaryPrimitives.WriteUInt32LittleEndian(entry, 0x02014b50);
		BinaryPrimitives.WriteUInt16LittleEndian(entry.AsSpan(10), 8);
		BinaryPrimitives.WriteUInt32LittleEndian(entry.AsSpan(20), compressed);
		BinaryPrimitives.WriteUInt32LittleEndian(entry.AsSpan(24), uncompressed);
		BinaryPrimitives.WriteUInt16LittleEndian(entry.AsSpan(28), (ushort)name.Length);
		BinaryPrimitives.WriteUInt16LittleEndian(entry.AsSpan(30), (ushort)extra.Length);
		BinaryPrimitives.WriteUInt32LittleEndian(entry.AsSpan(42), offset);
		name.CopyTo(entry, 46);
		extra.CopyTo(entry, 46 + name.Length);
		return entry;
	}
}
