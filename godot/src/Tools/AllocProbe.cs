using System;
using System.Collections.Generic;
using System.Linq;
using Godot;

namespace Driftlings.Tools;

/**
 * Where a frame's garbage comes from (`--alloc-check`): each node's `_Process` opens a probe
 * (`using var _ = new AllocProbe("Grass");`), which adds what it allocated to its name's tally;
 * the hitch log prints the worst few every five seconds. Off, it costs nothing.
 */
public ref struct AllocProbe
{
	public static readonly bool On = Main.Args.ContainsKey("alloc-check");
	static readonly Dictionary<string, long> Bytes = [];
	readonly string _name;
	readonly long _start;

	public AllocProbe(string name)
	{
		_name = name;
		_start = On ? GC.GetAllocatedBytesForCurrentThread() : 0;
	}

	public void Dispose()
	{
		if (!On) return;
		var made = GC.GetAllocatedBytesForCurrentThread() - _start;
		Bytes[_name] = Bytes.GetValueOrDefault(_name) + made;
	}

	/** The worst few since last asked, per frame, and the tallies cleared. */
	public static string Report(int frames)
	{
		var top = Bytes.Where(b => b.Value > 0).OrderByDescending(b => b.Value).Take(8).Select(b => $"{b.Key} {b.Value / (float)Math.Max(1, frames) / 1024:0.00} KB");
		var s = string.Join(", ", top);
		foreach (var k in Bytes.Keys.ToList()) Bytes[k] = 0;
		return s == "" ? "nothing" : s;
	}
}
