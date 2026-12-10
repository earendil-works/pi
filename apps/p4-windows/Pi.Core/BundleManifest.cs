// The identity a bundle names in its own manifest, read with a few byte ranges of the remote file (owner, 2026-12-07,
// ERNDL-1388 decision 7): Windows' `AddPackageByUriAsync` installs whatever trusted bundle it is given, one of another
// signer as a second app beside Pi (measured), so before asking it to stage a bundle the app reads the bundle's
// `AppxMetadata/AppxBundleManifest.xml` (its `Identity` is what Windows installs, and the signature covers it) and
// requires the feed's `Name`, `Publisher` and `Version` (UpdateFeed.Confirm). `ReadAsync` asks for the ranges in turn,
// each step a pure function over the bytes the one before brought:
//
//   1. the file's last bytes (`TailLength`): the end of central directory record, ZIP64's too (MSIX bundles are always
//      ZIP64), which gives where the central directory is (`Directory`); a second range when it starts before them;
//   2. the central directory: the manifest's entry, where its local header is and how it is stored (`Entry`);
//   3. the local header and the data after it (a second range when the header's name and extra field were longer than
//      the first one guessed), then the manifest inflated, at most `MaxManifest` bytes, and its identity (`Identity`).
//
// All of it is untrusted input: every offset and length is checked against the file's length and what was read, in
// unsigned arithmetic that cannot wrap, before it becomes an index or a range; nothing is read past a cap. A host that
// answers the app's ranges with one bundle and Windows' download with another is not caught here.
using System.Buffers.Binary;
using System.IO.Compression;
using System.Text;
using System.Xml;
using System.Xml.Linq;

namespace Pi.Core;

/// <summary>A bundle's identity, as its manifest names it.</summary>
public sealed record BundleIdentity(string Name, string Publisher, PackageVersion Version);

/// <summary>Where a zip's central directory is.</summary>
public readonly record struct CentralDirectory(long Offset, long Length);

/// <summary>How the manifest's entry is stored, and where.</summary>
public readonly record struct ManifestEntry(long HeaderOffset, long CompressedLength, bool Deflated);

/// <summary>A byte range of the bundle's file to read.</summary>
public abstract record BundleRange
{
	/// <summary>The file's last <paramref name="Length"/> bytes (all of it when it is shorter).</summary>
	public sealed record Last(long Length) : BundleRange;

	/// <summary><paramref name="Length"/> bytes from <paramref name="Offset"/>, within the file.</summary>
	public sealed record Span(long Offset, long Length) : BundleRange;
}

/// <summary>The bytes a range brought, and the length of the whole file.</summary>
public sealed record RangeAnswer(byte[] Bytes, long FileLength);

/// <summary>The bundle manifest's identity, read from parts of the bundle's file.</summary>
public static class BundleManifest
{
	/// <summary>
	/// The identity the bundle names, read with the ranges <paramref name="read"/> brings, at most four of them; none
	/// when its bytes are not a bundle's, or a range brought other bytes than asked for (another length, another file
	/// length than the first's). <paramref name="read"/>'s failures (the network, the host) are its caller's.
	/// </summary>
	public static async Task<BundleIdentity?> ReadAsync(
		Func<BundleRange, CancellationToken, Task<RangeAnswer>> read, CancellationToken cancellation)
	{
		var (tail, fileLength) = await read(new BundleRange.Last(TailLength), cancellation);
		if (tail.Length != Math.Min(TailLength, fileLength) || Directory(tail, fileLength) is not { } directory)
			return null;
		long tailStart = fileLength - tail.Length;
		byte[]? entries = directory.Offset >= tailStart
			? tail[(int)(directory.Offset - tailStart)..(int)(directory.Offset - tailStart + directory.Length)]
			: directory.Length <= MaxDirectory
				? await Bytes(read, new BundleRange.Span(directory.Offset, directory.Length), fileLength, cancellation)
				: null;
		if (entries is null || Entry(entries) is not { } entry ||
			!Within(entry.HeaderOffset, 30 + entry.CompressedLength, fileLength))
			return null;
		// The local header is 30 bytes and its name and extra field, which seldom pass 1 KB: one range, and a second
		// when they did.
		long guess = Math.Min(30 + Lookahead + entry.CompressedLength, fileLength - entry.HeaderOffset);
		byte[]? local = await Bytes(read, new BundleRange.Span(entry.HeaderOffset, guess), fileLength, cancellation);
		if (local is null || HeaderLength(local) is not { } start ||
			!Within(entry.HeaderOffset, start + entry.CompressedLength, fileLength))
			return null;
		if (start + entry.CompressedLength > local.Length)
		{
			local = await Bytes(
				read, new BundleRange.Span(entry.HeaderOffset, start + entry.CompressedLength), fileLength, cancellation);
			if (local is null) return null;
		}
		return Identity(local.AsSpan(start, (int)entry.CompressedLength), entry.Deflated);
	}

	/// <summary>
	/// Whether a 206 answer's <c>Content-Range</c> (<paramref name="unit"/>, bytes <paramref name="from"/> to
	/// <paramref name="to"/> of <paramref name="length"/>) is exactly <paramref name="range"/>, at most
	/// <see cref="MaxDirectory"/> bytes (the largest range asked). Units are case-insensitive (RFC 9110, 14.1).
	/// </summary>
	public static bool Answers(BundleRange range, string unit, long from, long to, long length) =>
		unit.Equals("bytes", StringComparison.OrdinalIgnoreCase) &&
		from >= 0 && to >= from && to < length && to - from < MaxDirectory && range switch
		{
			BundleRange.Last last => to == length - 1 && from == Math.Max(0, length - last.Length),
			BundleRange.Span span => from == span.Offset && to - from + 1 == span.Length,
			_ => false,
		};

	/// <summary>The most a bundle's central directory may be: a bundle has a handful of entries.</summary>
	public const int MaxDirectory = 1024 * 1024;

	/// <summary>How far past a local header's fixed 30 bytes the first range reads: its name and extra field.</summary>
	const int Lookahead = 1024;

	/// <summary>Whether <paramref name="length"/> bytes from <paramref name="offset"/> lie in the file.</summary>
	static bool Within(long offset, long length, long fileLength) =>
		offset >= 0 && length >= 0 && offset <= fileLength && length <= fileLength - offset;

	/// <summary>
	/// The bytes of <paramref name="range"/>; null when they are not as many as asked for, or of another file.
	/// </summary>
	static async Task<byte[]?> Bytes(
		Func<BundleRange, CancellationToken, Task<RangeAnswer>> read, BundleRange.Span range, long fileLength,
		CancellationToken cancellation)
	{
		var (bytes, length) = await read(range, cancellation);
		return bytes.Length == range.Length && length == fileLength ? bytes : null;
	}

	/// <summary>The manifest's path in a bundle.</summary>
	public const string Path = "AppxMetadata/AppxBundleManifest.xml";

	/// <summary>
	/// How many of the file's last bytes the first range asks for: the end records and, for a bundle, the whole central
	/// directory (a handful of entries).
	/// </summary>
	public const int TailLength = 64 * 1024;

	/// <summary>The most a manifest may be, compressed or not: ours is a few KB.</summary>
	public const int MaxManifest = 256 * 1024;

	/// <summary>
	/// Where the central directory of a zip of <paramref name="fileLength"/> bytes is, from its last bytes
	/// <paramref name="tail"/> (the end of central directory record, and ZIP64's locator and record before it); null
	/// when they are not a zip's, or name an empty directory or one past the file's end.
	/// </summary>
	public static CentralDirectory? Directory(ReadOnlySpan<byte> tail, long fileLength)
	{
		if (fileLength < tail.Length) return null;
		ulong tailStart = (ulong)(fileLength - tail.Length);
		// The record is 22 bytes and ends the file but for a comment of at most 65535 bytes: searched from the end.
		for (int end = tail.Length - 22; end >= 0 && end >= tail.Length - 22 - ushort.MaxValue; end--)
		{
			if (BinaryPrimitives.ReadUInt32LittleEndian(tail[end..]) != EndOfDirectory) continue;
			ulong length = BinaryPrimitives.ReadUInt32LittleEndian(tail[(end + 12)..]);
			ulong offset = BinaryPrimitives.ReadUInt32LittleEndian(tail[(end + 16)..]);
			if (length == uint.MaxValue || offset == uint.MaxValue)
			{
				// ZIP64: the locator, 20 bytes right before the record, gives where ZIP64's record is, which must lie in
				// the tail with its 56 bytes before the locator.
				int locator = end - 20;
				if (locator < 56 || BinaryPrimitives.ReadUInt32LittleEndian(tail[locator..]) != Zip64Locator) return null;
				ulong recordAt = BinaryPrimitives.ReadUInt64LittleEndian(tail[(locator + 8)..]);
				if (recordAt < tailStart || recordAt - tailStart > (ulong)(locator - 56)) return null;
				int record = (int)(recordAt - tailStart);
				if (BinaryPrimitives.ReadUInt32LittleEndian(tail[record..]) != Zip64EndOfDirectory) return null;
				length = BinaryPrimitives.ReadUInt64LittleEndian(tail[(record + 40)..]);
				offset = BinaryPrimitives.ReadUInt64LittleEndian(tail[(record + 48)..]);
			}
			return length > 0 && offset <= (ulong)fileLength && length <= (ulong)fileLength - offset
				? new((long)offset, (long)length)
				: null;
		}
		return null;
	}

	const uint EndOfDirectory = 0x06054b50, Zip64Locator = 0x07064b50, Zip64EndOfDirectory = 0x06064b50;
	const uint DirectoryEntry = 0x02014b50, LocalHeader = 0x04034b50;

	/// <summary>
	/// The manifest's entry in the central directory <paramref name="directory"/>; null when it has none, or an entry
	/// is cut off, or the manifest is stored otherwise than as is or deflated, or is larger than
	/// <see cref="MaxManifest"/>.
	/// </summary>
	public static ManifestEntry? Entry(ReadOnlySpan<byte> directory)
	{
		byte[] wanted = Encoding.ASCII.GetBytes(Path);
		for (int at = 0; at + 46 <= directory.Length;)
		{
			if (BinaryPrimitives.ReadUInt32LittleEndian(directory[at..]) != DirectoryEntry) return null;
			ushort method = BinaryPrimitives.ReadUInt16LittleEndian(directory[(at + 10)..]);
			long compressed = BinaryPrimitives.ReadUInt32LittleEndian(directory[(at + 20)..]);
			long uncompressed = BinaryPrimitives.ReadUInt32LittleEndian(directory[(at + 24)..]);
			int nameLength = BinaryPrimitives.ReadUInt16LittleEndian(directory[(at + 28)..]);
			int extraLength = BinaryPrimitives.ReadUInt16LittleEndian(directory[(at + 30)..]);
			int commentLength = BinaryPrimitives.ReadUInt16LittleEndian(directory[(at + 32)..]);
			long offset = BinaryPrimitives.ReadUInt32LittleEndian(directory[(at + 42)..]);
			int next = at + 46 + nameLength + extraLength + commentLength;
			if (next > directory.Length) return null;
			if (directory.Slice(at + 46, nameLength).SequenceEqual(wanted))
			{
				var extra = directory.Slice(at + 46 + nameLength, extraLength);
				if (!Zip64Sizes(extra, ref uncompressed, ref compressed, ref offset)) return null;
				if (method is not (Stored or Deflated) || compressed > MaxManifest || uncompressed > MaxManifest)
					return null;
				return new(offset, compressed, method == Deflated);
			}
			at = next;
		}
		return null;
	}

	const ushort Stored = 0, Deflated = 8;

	/// <summary>
	/// The 64-bit values ZIP64's extra field holds for those of <paramref name="uncompressed"/>,
	/// <paramref name="compressed"/> and <paramref name="offset"/> that are all ones, in that order; false when one is
	/// missing.
	/// </summary>
	static bool Zip64Sizes(ReadOnlySpan<byte> extra, ref long uncompressed, ref long compressed, ref long offset)
	{
		if (uncompressed != uint.MaxValue && compressed != uint.MaxValue && offset != uint.MaxValue) return true;
		for (int at = 0; at + 4 <= extra.Length;)
		{
			ushort id = BinaryPrimitives.ReadUInt16LittleEndian(extra[at..]);
			int size = BinaryPrimitives.ReadUInt16LittleEndian(extra[(at + 2)..]);
			if (at + 4 + size > extra.Length) return false;
			if (id == 0x0001)
			{
				var values = extra.Slice(at + 4, size);
				int read = 0;
				if (!Next(values, ref read, ref uncompressed) || !Next(values, ref read, ref compressed) ||
					!Next(values, ref read, ref offset))
					return false;
				return true;
			}
			at += 4 + size;
		}
		return false;
	}

	/// <summary>Takes the next 64-bit value for <paramref name="value"/> when it is all ones.</summary>
	static bool Next(ReadOnlySpan<byte> values, ref int read, ref long value)
	{
		if (value != uint.MaxValue) return true;
		if (read + 8 > values.Length) return false;
		ulong wide = BinaryPrimitives.ReadUInt64LittleEndian(values[read..]);
		read += 8;
		if (wide > long.MaxValue) return false;
		value = (long)wide;
		return true;
	}

	/// <summary>
	/// The length of the local header that starts <paramref name="header"/> (its fixed 30 bytes are enough), its name
	/// and extra field included: the entry's data starts after it; null when it is not a local header.
	/// </summary>
	public static int? HeaderLength(ReadOnlySpan<byte> header) =>
		header.Length >= 30 && BinaryPrimitives.ReadUInt32LittleEndian(header) == LocalHeader
			? 30 + BinaryPrimitives.ReadUInt16LittleEndian(header[26..]) +
				BinaryPrimitives.ReadUInt16LittleEndian(header[28..])
			: null;

	/// <summary>
	/// The identity the manifest <paramref name="data"/> (as stored: deflated or not) names: its <c>Bundle</c>'s
	/// <c>Identity</c>; null when it does not inflate within <see cref="MaxManifest"/> or is no bundle manifest.
	/// </summary>
	public static BundleIdentity? Identity(ReadOnlySpan<byte> data, bool deflated)
	{
		byte[] manifest;
		try
		{
			manifest = deflated ? Inflate(data) : data.ToArray();
		}
		catch (InvalidDataException)
		{
			return null;
		}
		if (manifest.Length > MaxManifest) return null;
		var settings = new XmlReaderSettings
		{
			DtdProcessing = DtdProcessing.Prohibit,
			XmlResolver = null,
			MaxCharactersInDocument = MaxManifest,
		};
		try
		{
			using var reader = XmlReader.Create(new MemoryStream(manifest), settings);
			var root = XDocument.Load(reader).Root;
			if (root is not { Name.LocalName: "Bundle" } ||
				root.Element(root.Name.Namespace + "Identity") is not { } identity ||
				(string?)identity.Attribute("Name") is not { } name ||
				(string?)identity.Attribute("Publisher") is not { } publisher ||
				(string?)identity.Attribute("Version") is not { } versionText ||
				PackageVersion.Parse(versionText) is not { } version)
				return null;
			return new(name, publisher, version);
		}
		catch (XmlException)
		{
			return null;
		}
	}

	/// <summary>
	/// <paramref name="data"/> inflated, read only to one byte past <see cref="MaxManifest"/> (a larger one is
	/// refused, never inflated whole).
	/// </summary>
	static byte[] Inflate(ReadOnlySpan<byte> data)
	{
		using var inflating = new DeflateStream(new MemoryStream(data.ToArray()), CompressionMode.Decompress);
		var buffer = new byte[MaxManifest + 1];
		int read = 0, count;
		while (read < buffer.Length && (count = inflating.Read(buffer, read, buffer.Length - read)) > 0) read += count;
		return buffer[..read];
	}
}
