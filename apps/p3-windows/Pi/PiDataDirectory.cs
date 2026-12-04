// A Pi's data directory as the app knows it, and from it the key of its WebView2 profile (PiProfile in Pi.Core) for a
// Pi on this PC (the stand-in's folder for now; a remote Pi's key is its id, ERNDL-1088): its real path (links and
// junctions followed, in the file system's own spelling), else, while there is no directory yet, the full path as
// given; without a trailing separator. As the macOS app's `piDataDirectory` (PiDataStore.swift), with two differences
// that Windows' paths ask for, so that a directory keeps its key once it is made:
// - A `..` is collapsed by its spelling: Windows itself does that before it looks at the disk (`a\link\..\b` is
//   `a\b`, whatever `link` leads to), so the directory a path names once it is made is the one its spelling says.
// - The key is in upper case: Windows' paths ignore case (unless a directory is marked case-sensitive, as WSL does), so
//   `C:\Pis\One` and `c:\pis\one` are one directory, made or not, while the real path spells it as it was made. The
//   cost, until the key is the Pi's id: two Pis in a case-sensitive directory whose names differ only in case (or in
//   letters NTFS keeps apart but upper case folds) share one profile.
using System.ComponentModel;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;

namespace Pi;

/// <summary>A Pi's data directory as the app knows it.</summary>
static unsafe partial class PiDataDirectory
{
	/// <summary>
	/// The real path of <paramref name="directory"/>, else (no such directory yet) its full path; no trailing separator.
	/// Throws when the directory is there but its real path cannot be read: another spelling would be another Pi.
	/// </summary>
	public static string RealPath(string directory)
	{
		var full = Plain(Path.TrimEndingDirectorySeparator(Path.GetFullPath(directory)));
		// No access asked for, only the final path; FILE_FLAG_BACKUP_SEMANTICS opens a directory. As an extended path, so
		// a long one is not taken for one that does not exist.
		var extended = full.StartsWith(@"\\", StringComparison.Ordinal) ? @"\\?\UNC\" + full[2..] : @"\\?\" + full;
		using var handle = CreateFile(
			extended,
			0,
			FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
			0,
			OPEN_EXISTING,
			FILE_FLAG_BACKUP_SEMANTICS,
			0);
		if (handle.IsInvalid)
		{
			int error = Marshal.GetLastPInvokeError();
			if (error is ERROR_FILE_NOT_FOUND or ERROR_PATH_NOT_FOUND) return full;
			throw new Win32Exception(error, $"PiDataDirectory: {full} cannot be opened");
		}
		var buffer = new char[32_768];
		uint length;
		fixed (char* path = buffer) length = GetFinalPathNameByHandle(handle, path, (uint)buffer.Length, 0);
		if (length == 0 || length >= buffer.Length)
			throw new Win32Exception(Marshal.GetLastPInvokeError(), $"PiDataDirectory: no real path of {full}");
		return Path.TrimEndingDirectorySeparator(Plain(new string(buffer, 0, (int)length)));
	}

	/// <summary>
	/// <paramref name="path"/> as a person writes it: without the extended prefix (<c>\\?\C:\...</c>,
	/// <c>\\?\UNC\server\share\...</c>), which the final path always has and a path given may have.
	/// </summary>
	static string Plain(string path) =>
		path.StartsWith(@"\\?\UNC\", StringComparison.Ordinal) ? @"\\" + path[8..]
		: path.StartsWith(@"\\?\", StringComparison.Ordinal) ? path[4..]
		: path;

	/// <summary>
	/// The key of the profile of the Pi whose data directory's real path (<see cref="RealPath"/>) is
	/// <paramref name="realPath"/>: it in upper case.
	/// </summary>
	public static string Key(string realPath) => realPath.ToUpperInvariant();

	const uint FILE_SHARE_READ = 0x1, FILE_SHARE_WRITE = 0x2, FILE_SHARE_DELETE = 0x4, OPEN_EXISTING = 3;
	const uint FILE_FLAG_BACKUP_SEMANTICS = 0x02000000;
	const int ERROR_FILE_NOT_FOUND = 2, ERROR_PATH_NOT_FOUND = 3;

	[LibraryImport(
		"kernel32.dll", EntryPoint = "CreateFileW", StringMarshalling = StringMarshalling.Utf16, SetLastError = true)]
	private static partial SafeFileHandle CreateFile(
		string name, uint access, uint share, nint security, uint disposition, uint flags, nint template);

	[LibraryImport("kernel32.dll", EntryPoint = "GetFinalPathNameByHandleW", SetLastError = true)]
	private static partial uint GetFinalPathNameByHandle(SafeFileHandle file, char* path, uint length, uint flags);
}
