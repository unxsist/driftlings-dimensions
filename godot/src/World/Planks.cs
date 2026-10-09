using System;
using System.Collections.Generic;
using Godot;

namespace Driftlings.World;

/**
 * The planks builders lay (world/levelProps.ts Planks): each set down where the builder stands,
 * springing out to its full size.
 */
public partial class Planks : Node3D
{
	sealed class Item
	{
		public Node3D M = null!;
		public float K, V, T;
	}

	readonly List<Item> _items = [];

	public Planks() => Name = "Planks";

	/** A plank at `at` (world), lying along `heading` (radians). `settled`: at rest at once. */
	public void Add(Vector3 at, float heading, bool settled = false)
	{
		if (Kits.Part("bridge", "plank") is not { } m) return;
		m.Position = at - new Vector3(0, 0.13f, 0);
		m.Rotation = new Vector3(0, heading, 0);
		AddChild(m);
		var it = new Item { M = m, K = settled ? 1 : 0.55f, T = settled ? 2 : 0 };
		_items.Add(it);
		Size(it);
	}

	/** A plank at `k` of its size (along its length and across; never thicker than it is). */
	static void Size(Item it) => it.M.Scale = new Vector3(2.2f * it.K, 1.2f * MathF.Min(1, it.K), 1.05f * it.K);

	public override void _Process(double delta)
	{
		using var probe = new Tools.AllocProbe("Planks");
		var dt = MathF.Min((float)delta, 0.05f);
		foreach (var it in _items)
		{
			if (it.T > 1.5f) continue;
			it.T += dt;
			var x = it.K - 1;
			it.V += (-x * 220 - it.V * 14) * dt;
			it.K += it.V * dt;
			if (it.T > 1.5f) it.K = 1;
			Size(it);
		}
	}

	public void Clear()
	{
		foreach (var it in _items) it.M.QueueFree();
		_items.Clear();
	}
}
