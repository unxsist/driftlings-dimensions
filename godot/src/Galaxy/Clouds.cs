using System;
using System.Collections.Generic;
using System.Linq;
using Driftlings.World;
using Godot;

namespace Driftlings.Galaxy;

/**
 * Where the galaxy's clouds are (apps/game/src/v2/galaxy/clouds.ts `layClouds`), drawn by the
 * billows the levels use (World/Billows.cs):
 * - round every island's foot, a few billows it rises out of (the lower part of its rock only, never
 *   its top, so the shrines and paths stay clear);
 * - under each world, a floor of cloud its roots and waterfalls sink into;
 * - between and below the worlds, banks of a cloud sea, with gaps the galaxy glows up through;
 * - a few wisps of mist adrift in the open sky between the worlds;
 * - spray where each waterfall thins out.
 */
public static class Clouds
{
	/** An island the clouds gather round: its middle, half its width (rock, not props), its top and its roots. */
	public record struct Isle(float X, float Z, float Half, float Top, float Bottom);

	/** Each world: its middle, its islands and how thick a bed of cloud it lies on (1 as most; the Cloud Sea more). */
	public sealed record WorldBed(Vector3 Centre, List<Isle> Isles, float Bed = 1);

	/** A line of sight no cloud may stand in, `R` either side (widening toward the far end). */
	public record struct Clear(Vector3 From, Vector3 To, float R);

	public static Billows.Billow[] Lay(List<WorldBed> worlds, List<(Vector3 at, float w)> falls, Vector3 middle, Clear[] clears, bool low)
	{
		long seed = 4242;
		float Rnd() => (seed = seed * 16807 % 2147483647) / 2147483647f;
		var o = new List<Billows.Billow>();
		var all = worlds.SelectMany(w => w.Isles).ToList();
		bool Open(float x, float z, float by) => all.All(i => Hyp(i.X - x, i.Z - z) > i.Half + by);
		// Kept low enough under the islands it reaches (wherever its drift takes it): its top no higher
		// than the lower third of their rock, so their tops, shrines and paths stay clear.
		Billows.Billow Under(Billows.Billow b)
		{
			var wide = b.R * b.Aspect * 0.85f + b.Amp;
			var ceiling = float.PositiveInfinity;
			foreach (var i in all)
				if (Hyp(i.X - b.X, i.Z - b.Z) < i.Half + wide) ceiling = MathF.Min(ceiling, i.Bottom + (i.Top - i.Bottom) * 0.3f);
			return b with { Y = MathF.Min(b.Y, ceiling - b.R * 0.66f - b.Swell) };
		}
		var k = low ? 0.5f : 1;
		for (var wi = 0; wi < worlds.Count; wi++)
		{
			var w = worlds[wi];
			var ph = wi * 1.9f + 0.4f;
			foreach (var i in w.Isles)
			{
				var H = MathF.Max(2, i.Top - i.Bottom);
				var n = low ? 1 : 2;
				var a0 = Rnd() * MathF.PI * 2;
				for (var j = 0; j < n; j++)
				{
					var a = a0 + j / (float)n * MathF.PI * 2 + (Rnd() - 0.5f) * 0.8f;
					var d = i.Half * (0.5f + Rnd() * 0.3f);
					var r = H * (0.17f + Rnd() * 0.06f) + i.Half * 0.18f;
					var y = i.Bottom + H * 0.1f + Rnd() * H * 0.08f;
					o.Add(new(i.X + MathF.Cos(a) * d, y, i.Z + MathF.Sin(a) * d, r, 1.7f + Rnd() * 0.5f, 0.85f, 0.25f, ph, 0.6f, 0.35f));
				}
			}
			// The world's floor: under its islands, lower than any of their roots.
			var floor = w.Isles.Min(i => i.Bottom) - 1.5f;
			for (var j = 0; j < MathF.Round(7 * k * w.Bed); j++)
			{
				float a = Rnd() * MathF.PI * 2, d = 5 + MathF.Sqrt(Rnd()) * 18 * MathF.Sqrt(w.Bed);
				var r = 4.2f + Rnd() * 3.6f;
				float x = w.Centre.X + MathF.Cos(a) * d, y = floor - Rnd() * 2, z = w.Centre.Z + MathF.Sin(a) * d * 0.8f;
				var aspect = Rnd() < 0.4f ? 1.2f + Rnd() * 0.3f : 1.8f + Rnd() * 0.5f;
				o.Add(Under(new(x, y, z, r, aspect, 0.95f, 0, ph + j * 0.3f, 2, 1)));
			}
		}
		// The cloud sea: banks round ten places below the worlds, gaps between them. Each bank heaps up
		// in its middle (big towering billows) and trails off in long low ones.
		var M = middle;
		for (var b = 0; b < 10; b++)
		{
			float a = b / 10f * MathF.PI * 2 + Rnd() * 0.5f, d = 32 + Rnd() * 100;
			float bx = M.X + MathF.Cos(a) * d, bz = M.Z + MathF.Sin(a) * d * 0.85f, along = Rnd() * MathF.PI;
			var n = (int)MathF.Max(2, MathF.Round((3 + Rnd() * 3) * k));
			var reach = 18 + Rnd() * 14;
			for (var j = 0; j < n; j++)
			{
				float t = (j / (float)(n - 1) - 0.5f) * 2 + (Rnd() - 0.5f) * 0.3f, off = (Rnd() - 0.5f) * 0.6f;
				var mid = 1 - MathF.Abs(t);
				float x = bx + MathF.Cos(along) * t * reach - MathF.Sin(along) * off * 10, z = bz + MathF.Sin(along) * t * reach + MathF.Cos(along) * off * 10;
				var r = 7 + mid * 8 + Rnd() * 3;
				var y = -14 + r * 0.3f + Rnd();
				var aspect = mid > 0.45f ? 1.15f + Rnd() * 0.3f : 1.7f + Rnd() * 0.5f;
				o.Add(Under(new(x, y, z, r, aspect, 0.97f, 0, b * 0.77f, 5, 1.4f)));
			}
		}
		// Far beyond the worlds, a few cumulus heaps tower out of the cloud sea (behind the Cloud Sea
		// and the Crystal Caverns from the overview, framing them).
		for (var j = 0; j < MathF.Round(7 * (low ? 0.6f : 1)); j++)
		{
			float a = MathF.PI * (1.12f + j / 6f * 0.76f) + (Rnd() - 0.5f) * 0.15f, d = 112 + Rnd() * 50;
			var r = 13 + Rnd() * 7;
			o.Add(Under(new(M.X + MathF.Cos(a) * d, -14 + r * 0.72f, M.Z + MathF.Sin(a) * d * 0.85f, r, 1.15f + Rnd() * 0.25f, 1, 0, j * 1.7f, 4, 1.2f)));
		}
		// Mist adrift in the open sky between the worlds (never over an island).
		for (int tries = 0, n = 0; n < MathF.Round(10 * k) && tries < 400; tries++)
		{
			float a = Rnd() * MathF.PI * 2, d = 12 + Rnd() * 60;
			float x = M.X + MathF.Cos(a) * d, z = M.Z + 20 + MathF.Sin(a) * d * 0.9f;
			if (!Open(x, z, 9)) continue;
			var y = -3 + Rnd() * 9;
			var r = 1.8f + Rnd() * 1.6f;
			o.Add(new(x, y, z, r, 3.2f + Rnd() * 1.6f, 0.32f, 1, n * 2.1f, 5, 0.8f));
			n++;
		}
		// Spray where the waterfalls thin out.
		foreach (var (at, fw) in falls)
			for (var j = 0; j < (low ? 1 : 3); j++)
			{
				var x = at.X + (Rnd() - 0.5f) * fw * 2;
				var y = at.Y + (Rnd() - 0.5f) * 0.8f;
				var r = 0.8f + fw * 0.8f + Rnd() * 0.4f;
				o.Add(new(x, y, at.Z + 0.3f, r, 1.3f + Rnd() * 0.4f, 0.5f, 0.8f, j, 0.15f, 0.2f));
			}
		return o.Where(b => clears.All(c =>
		{
			var p = new Vector3(b.X, b.Y, b.Z);
			var seg = c.To - c.From;
			var t = Math.Clamp((p - c.From).Dot(seg) / seg.LengthSquared(), 0, 1);
			return (c.From + seg * t).DistanceTo(p) > c.R * (0.15f + 0.85f * t) + b.R * 1.1f;
		})).ToArray();
	}

	static float Hyp(float x, float z) => MathF.Sqrt(x * x + z * z);
}
