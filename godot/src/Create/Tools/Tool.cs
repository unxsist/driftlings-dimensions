using System;
using System.Collections.Generic;
using Driftlings.Js;
using Godot;

namespace Driftlings.Create;

/** A pointer, as the tools see it: where (points), a finger or not, Shift (or Ctrl) held, which button. */
public readonly record struct Ptr(Vector2 At, bool Touch, bool Shift = false, MouseButton Button = MouseButton.Left);

/** A line in a context menu (long-press with a finger, right-click with a mouse). */
public sealed record MenuItem(string Label, Action Run, bool Danger = false, string? Kind = null);

/**
 * One of the editor's tools (create/tools/tool.ts). The editor routes the pointer to it: `Grab` a
 * handle to drag it (`Drag` … `Release`), or `Tap`; a drag that grabs nothing turns the camera
 * instead. `Hover` says what's under a resting mouse (to highlight it). `Panel` fills the context
 * panel; `Menu` the long-press menu.
 */
public abstract class Tool(Editor ed)
{
	protected readonly Editor Ed = ed;
	protected JsObject S => Ed.Spec;

	/** The tool's id (paths, shape, links, ways, land, light, dress, sky, rules, checklist). */
	public abstract string Id { get; }
	public string Name => Ui.Words.T($"create.tool.{Id}");
	/** The felt of its disc on the rail. */
	public abstract string Felt { get; }
	/** What the overlay shows for this tool. */
	public virtual Show Show => new();
	/** One line on how to use it (it may change with what's going on). */
	public abstract string Help();
	public virtual void Enter() { }
	public virtual void Leave() { }
	public abstract void Panel(VBoxContainer box);
	public virtual Hit? Hover(Ptr p) => null;
	public virtual bool Grab(Ptr p) => false;
	public virtual void Drag(Ptr p) { }
	public virtual void Release(Ptr p) { }
	public virtual void Tap(Ptr p) { }
	/** Escape: drop what's in progress (true if there was something). */
	public virtual bool Cancel() => false;
	/** Enter: finish what's in progress. */
	public virtual bool Finish() => false;
	/** Delete: remove the selection (true if it did). */
	public virtual bool Remove() => false;
	public virtual List<MenuItem>? Menu(Ptr p) => null;

	protected static string T(string key, params (string, object)[] vars) => Ui.Words.T(key, vars);
}
