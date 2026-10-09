using System;
using System.Collections.Generic;
using Driftlings.Js;
using Driftlings.World;
using Godot;

namespace Driftlings.Create;

/**
 * The level's hand-placed props while editing (create/props.ts): each its own node, so moving,
 * turning or sizing one is just a transform, never a rebuild, kept in step with `spec.props`.
 * Also the ghost: the part the Dress tool is about to place, following the pointer.
 */
public sealed class PropLayer
{
	readonly Node3D _group = new() { Name = "Props" };
	readonly List<(string key, Node3D? o, float r, Vector3 centre, float radius)> _items = [];
	readonly Func<float, float, float> _ground;
	Node3D? _ghost;
	string _ghostKey = "";

	public PropLayer(Node3D parent, Func<float, float, float> ground)
	{
		_ground = ground;
		parent.AddChild(_group);
	}

	public bool Visible
	{
		get => _group.Visible;
		set => _group.Visible = value;
	}

	static Node3D? Build(string kit, string part) => Props.KitOf(kit) is { } k ? Props.Assemble(k, part) : null;

	/** How far a part reaches across the ground (the ring's size), and its bounding sphere, at scale 1. */
	static (float r, Vector3 centre, float radius) Measure(Node3D o)
	{
		var box = new Aabb();
		var first = true;
		void Walk(Node n, Transform3D t)
		{
			if (n is Node3D n3) t *= n3.Transform;
			if (n is MeshInstance3D mi && mi.Mesh != null)
			{
				var b = t * mi.Mesh.GetAabb();
				box = first ? b : box.Merge(b);
				first = false;
			}
			foreach (var c in n.GetChildren()) Walk(c, t);
		}
		Walk(o, o.Transform.AffineInverse());
		if (first) return (0.8f, new Vector3(0, 0.5f, 0), 0.8f);
		return (MathF.Max(0.5f, MathF.Max(box.Size.X, box.Size.Z) / 2), box.GetCenter(), box.Size.Length() / 2);
	}

	/** Bring the nodes in line with the spec's props. */
	public void Sync(JsObject spec)
	{
		var list = Spec.List(spec, "props");
		var n = list?.Count ?? 0;
		while (_items.Count > n)
		{
			_items[^1].o?.QueueFree();
			_items.RemoveAt(_items.Count - 1);
		}
		for (var i = 0; i < n; i++)
		{
			if (list![i] is not JsObject p) continue;
			string kit = Spec.Str(p, "kit"), part = Spec.Str(p, "part");
			var key = $"{kit}/{part}";
			if (i >= _items.Count || _items[i].key != key || _items[i].o == null)
			{
				if (i < _items.Count) _items[i].o?.QueueFree();
				var o = Build(kit, part);
				var m = o != null ? Measure(o) : (0.8f, Vector3.Zero, 0.8f);
				if (o != null) _group.AddChild(o);
				var it = (key, o, m.Item1, m.Item2, m.Item3);
				if (i < _items.Count) _items[i] = it;
				else _items.Add(it);
			}
			Place(_items[i].o, p);
		}
	}

	void Place(Node3D? o, JsObject p)
	{
		if (o == null) return;
		var (x, z) = Spec.At(p);
		o.Position = new Vector3((float)x, _ground((float)x, (float)z) + (float)Spec.Num(p, "y"), (float)z);
		o.Rotation = new Vector3(0, (float)Spec.Num(p, "rot") * MathF.PI / 180, 0);
		o.Scale = Vector3.One * (float)Spec.Num(p, "scale", 1);
	}

	/** A prop's bounding sphere in the world (for picking). */
	public (Vector3 c, float r)? Sphere(int i)
	{
		if (i >= _items.Count || _items[i].o is not { } o) return null;
		var it = _items[i];
		return (o.Transform * it.centre, MathF.Max(0.5f, it.radius * o.Scale.X));
	}

	/** How far a prop reaches across the ground (the ring's size). */
	public float Radius(int i, JsObject spec) => i < _items.Count ? MathF.Min(6, _items[i].r * (float)(Spec.List(spec, "props")?[i] is JsObject p ? Spec.Num(p, "scale", 1) : 1)) : 1;

	/** The part about to be placed (null: none). */
	public void Ghost(JsObject? p)
	{
		var key = p != null ? $"{Spec.Str(p, "kit")}/{Spec.Str(p, "part")}" : "";
		if (key != _ghostKey)
		{
			_ghost?.QueueFree();
			_ghost = null;
			_ghostKey = key;
		}
		if (p == null) return;
		if (_ghost == null)
		{
			_ghost = Build(Spec.Str(p, "kit"), Spec.Str(p, "part"));
			if (_ghost == null)
			{
				_ghostKey = "";
				return;
			}
			Props.NoShadows(_ghost);
			_group.AddChild(_ghost);
		}
		Place(_ghost, p);
		_ghost.Visible = true;
	}

	public void HideGhost()
	{
		if (_ghost != null) _ghost.Visible = false;
	}
}
