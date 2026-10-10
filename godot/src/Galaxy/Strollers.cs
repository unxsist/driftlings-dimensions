using System;
using System.Collections.Generic;
using Driftlings.Actors;
using Godot;

namespace Driftlings.Galaxy;

/**
 * A few Driftlings strolling round an open world's home island (apps/game/src/v2/galaxy/galaxy.ts,
 * its parades): small, unhurried, one after another on a loop round the island's top, their feet
 * on its ground. They ride along with the island as it bobs. Reduced motion: they stand still.
 */
public partial class Strollers : Node3D
{
	/** How many walk each island, how big they are (the galaxy is small-scale), and how fast they go. */
	const int Count = 3;
	const int Points = 10;
	const float Size = 1f, Speed = 0.45f;
	/** A walk cycle's stride at full size (Actors/DriftlingView.cs): the clip keeps pace with the feet. */
	const float Stride = 0.21f;

	readonly Vector3[] _loop;
	readonly float[] _along;
	readonly float _length;
	readonly List<(Node3D root, AnimationPlayer player)> _walkers = [];
	float _t;

	/**
	 * `kind`: the view whose Driftlings they are; `isle`: the island's rock, in `holder`'s space (its
	 * ground); `at`: the island's top there; `size`: how big the island is.
	 */
	public Strollers(DriftlingView kind, Node3D holder, Node3D isle, Vector3 at, float size)
	{
		Name = "Strollers";
		var ground = Faces(isle, holder);
		const int n = Points;
		_loop = new Vector3[n + 1];
		for (var i = 0; i < n; i++)
		{
			var a = i / (float)Points * MathF.PI * 2;
			float x = at.X + MathF.Cos(a) * 1.25f * size, z = at.Z + MathF.Sin(a) * 1.05f * size;
			_loop[i] = new Vector3(x, GroundAt(ground, x, z, at.Y + 1.5f) ?? at.Y, z);
		}
		_loop[n] = _loop[0];
		_along = new float[n + 1];
		for (var i = 1; i <= n; i++) _along[i] = _along[i - 1] + _loop[i - 1].DistanceTo(_loop[i]);
		_length = _along[n];
		for (var k = 0; k < Count; k++)
		{
			var (root, player) = kind.Spare();
			root.Scale = Vector3.One * Size;
			AddChild(root);
			if (player.HasAnimation("walk"))
			{
				player.Play("walk");
				player.Seek(k * 0.37f % (float)player.GetAnimation("walk").Length, true);
				player.SpeedScale = Speed / (Stride * Size) * 0.5f;
			}
			_walkers.Add((root, player));
		}
		Place();
	}

	/** The island's triangles, in the holder's space. */
	static List<Vector3> Faces(Node3D isle, Node3D holder)
	{
		var o = new List<Vector3>();
		void Walk(Node n)
		{
			if (n is MeshInstance3D { Mesh: { } mesh } mi)
			{
				var t = RelativeTo(mi, holder);
				foreach (var p in mesh.GetFaces()) o.Add(t * p);
			}
			foreach (var c in n.GetChildren()) Walk(c);
		}
		Walk(isle);
		return o;
	}

	/** A node's transform relative to an ancestor. */
	static Transform3D RelativeTo(Node3D n, Node3D ancestor)
	{
		var t = Transform3D.Identity;
		for (Node? at = n; at != null && at != ancestor; at = at.GetParent()) if (at is Node3D a) t = a.Transform * t;
		return t;
	}

	/** The highest ground under (x, z) below `from`, or null where there's none. */
	static float? GroundAt(List<Vector3> tris, float x, float z, float from)
	{
		float? best = null;
		for (var i = 0; i + 2 < tris.Count; i += 3)
		{
			Vector3 a = tris[i], b = tris[i + 1], c = tris[i + 2];
			// Barycentric on the ground plane.
			var d = (b.Z - c.Z) * (a.X - c.X) + (c.X - b.X) * (a.Z - c.Z);
			if (MathF.Abs(d) < 1e-9f) continue;
			var u = ((b.Z - c.Z) * (x - c.X) + (c.X - b.X) * (z - c.Z)) / d;
			var v = ((c.Z - a.Z) * (x - c.X) + (a.X - c.X) * (z - c.Z)) / d;
			if (u < 0 || v < 0 || u + v > 1) continue;
			var y = u * a.Y + v * b.Y + (1 - u - v) * c.Y;
			if (y <= from && (best == null || y > best)) best = y;
		}
		return best;
	}

	/** Each walker at its place on the loop, facing the way it goes. */
	void Place()
	{
		for (var k = 0; k < _walkers.Count; k++)
		{
			var s = (_t * Speed + k * _length / Count) % _length;
			var i = 0;
			while (i < _along.Length - 2 && _along[i + 1] < s) i++;
			var f = (s - _along[i]) / MathF.Max(1e-4f, _along[i + 1] - _along[i]);
			var a = _loop[i];
			var b = _loop[i + 1];
			var root = _walkers[k].root;
			root.Position = a.Lerp(b, f);
			root.Rotation = new Vector3(0, MathF.Atan2(b.X - a.X, b.Z - a.Z), 0);
		}
	}

	public override void _Process(double delta)
	{
		var still = Ui.Settings.Current.Access.ReduceMotion;
		for (var k = 0; k < _walkers.Count; k++) _walkers[k].player.SpeedScale = still ? 0 : Speed / (Stride * Size) * 0.5f;
		if (still) return;
		_t += MathF.Min((float)delta, 0.1f);
		Place();
	}
}
