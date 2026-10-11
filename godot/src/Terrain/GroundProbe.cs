using System;
using System.Collections.Generic;
using Driftlings.Field;
using Driftlings.World;
using Godot;

namespace Driftlings.Terrain;

/**
 * Where the drawn island is solid (apps/game/src/v2/terrain/groundProbe.ts), read straight from
 * the field the terrain's meshes are made from: the level's own, carved as play carves it (a dig,
 * a bash, a bomb) and meshed again at once, with the slabs laid under bare paths (Play/PathFloor.cs)
 * in it. Driftlings ask it where the ground under their feet really is, whether their body is in
 * rock and how low a cave's roof hangs: a few dozen cell reads a question, far cheaper than a ray.
 * Only drawing asks it: the sim never hears of any of this.
 */
public sealed class GroundProbe
{
	/** Cells per world unit, and the world size of one. */
	const float Per = DensityField.CELLS_PER_UNIT, Cell = (float)DensityField.CELL;
	readonly LevelWorld _world;
	/** Dug shafts (x, z, radius): holes to stop at the rim of, not ground to walk down into. */
	readonly List<Vector3> _holes = [];

	public GroundProbe(LevelWorld world) => _world = world;

	/** The field as it stands (a restart swaps in a fresh copy of the baked one). */
	DensityField F => _world.Field;

	/** A shaft dug at (x, z), `r` wide. */
	public void AddHole(Vector3 at, float r) => _holes.Add(new Vector3(at.X, at.Z, r));

	/** Back to the island as baked (a restart, a rewind): no shafts dug. */
	public void Reset() => _holes.Clear();

	/** Whether a dug shaft reaches near the column at (x, z). */
	public bool CarvedNear(float x, float z, float reach = 0.6f)
	{
		foreach (var h in _holes)
		{
			var r = h.Z + reach;
			if (MathF.Abs(h.X - x) < r && MathF.Abs(h.Y - z) < r) return true;
		}
		return false;
	}

	/** The density of field cell (i, j, k), j counted from the field's first row: + solid, − air. */
	int CellAt(DensityField f, int i, int j, int k) => f.Get(i, j, k);

	/** The density at a world point, smooth between cells (+ solid; 64 = a quarter unit in). */
	public float Density(float x, float y, float z) => Trilinear(F, x, y, z);

	float Trilinear(DensityField f, float x, float y, float z)
	{
		float fx = x * Per - 0.5f, fy = y * Per - f.Oy - 0.5f, fz = z * Per - 0.5f;
		int i = (int)MathF.Floor(fx), j = (int)MathF.Floor(fy), k = (int)MathF.Floor(fz);
		float tx = fx - i, ty = fy - j, tz = fz - k;
		var c00 = CellAt(f, i, j, k) * (1 - tx) + CellAt(f, i + 1, j, k) * tx;
		var c10 = CellAt(f, i, j + 1, k) * (1 - tx) + CellAt(f, i + 1, j + 1, k) * tx;
		var c01 = CellAt(f, i, j, k + 1) * (1 - tx) + CellAt(f, i + 1, j, k + 1) * tx;
		var c11 = CellAt(f, i, j + 1, k + 1) * (1 - tx) + CellAt(f, i + 1, j + 1, k + 1) * tx;
		return (c00 * (1 - tz) + c01 * tz) * (1 - ty) + (c10 * (1 - tz) + c11 * tz) * ty;
	}

	/** The island's material at a world point (Mat). */
	public int Material(float x, float y, float z)
	{
		var f = F;
		return f.MatAt((int)MathF.Floor(x * Per), (int)MathF.Floor(y * Per - f.Oy), (int)MathF.Floor(z * Per));
	}

	/** How far into rock a point is (world units, 0 in the open; the field tells up to half a unit). */
	public float Depth(float x, float y, float z) => MathF.Max(0, Density(x, y, z)) / (DensityField.DENSITY_PER_CELL * Per);

	/** A column's cells blended for (x, z): its four corners' weights. */
	readonly struct Column(DensityField f, float x, float z)
	{
		readonly DensityField _f = f;
		readonly int _i = (int)MathF.Floor(x * Per - 0.5f), _k = (int)MathF.Floor(z * Per - 0.5f);
		readonly float _tx = x * Per - 0.5f - MathF.Floor(x * Per - 0.5f), _tz = z * Per - 0.5f - MathF.Floor(z * Per - 0.5f);

		public float Row(int j) =>
			_f.Get(_i, j, _k) * (1 - _tx) * (1 - _tz) + _f.Get(_i + 1, j, _k) * _tx * (1 - _tz)
			+ _f.Get(_i, j, _k + 1) * (1 - _tx) * _tz + _f.Get(_i + 1, j, _k + 1) * _tx * _tz;
	}

	/**
	 * The ground under (x, z) near height y: the top of the first rock going down from `up` above
	 * y, as far as `down` below it. Standing in rock at `up` (a Driftling sunk deep in a slope), the
	 * top of that rock if it ends within half a unit higher. Null: no ground there.
	 */
	public float? Floor(float x, float y, float z, float up = 0.6f, float down = 1)
	{
		var f = F;
		var col = new Column(f, x, z);
		int top = (int)MathF.Ceiling((y + up) * Per - f.Oy - 0.5f), bottom = (int)MathF.Floor((y - down) * Per - f.Oy - 0.5f);
		var above = col.Row(top);
		if (above > 0)
		{
			// In rock already: where it ends above, if near.
			for (var j = top + 1; j <= top + 2; j++)
			{
				var v = col.Row(j);
				if (v <= 0) return (j - 1 + f.Oy + 0.5f) * Cell + above / (above - v) * Cell;
				above = v;
			}
			return null;
		}
		for (var j = top - 1; j >= bottom; j--)
		{
			var v = col.Row(j);
			if (v > 0) return (j + f.Oy + 0.5f) * Cell + v / (v - above) * Cell;
			above = v;
		}
		return null;
	}

	/** The underside of the rock over (x, z) above height y, within `reach` (null: open sky). */
	public float? Ceiling(float x, float y, float z, float reach = 1.4f)
	{
		var f = F;
		var col = new Column(f, x, z);
		int from = (int)MathF.Floor(y * Per - f.Oy - 0.5f), to = (int)MathF.Ceiling((y + reach) * Per - f.Oy - 0.5f);
		var below = col.Row(from);
		if (below > 0) return null;
		for (var j = from + 1; j <= to; j++)
		{
			var v = col.Row(j);
			if (v > 0) return (j + f.Oy + 0.5f) * Cell - v / (v - below) * Cell;
			below = v;
		}
		return null;
	}

	/** Which way is out of the rock at a point, flat (x, z; unnormalised; 0, 0 deep inside). */
	public Vector2 Outward(float x, float y, float z)
	{
		var f = F;
		const float e = 0.12f;
		return new Vector2(Trilinear(f, x - e, y, z) - Trilinear(f, x + e, y, z), Trilinear(f, x, y, z - e) - Trilinear(f, x, y, z + e));
	}
}
