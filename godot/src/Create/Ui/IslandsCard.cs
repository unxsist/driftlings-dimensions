using System;
using System.Linq;
using System.Text.RegularExpressions;
using Driftlings.Levels;
using Driftlings.Ui;
using Godot;
using SP = Driftlings.Create.Spec;

namespace Driftlings.Create;

/**
 * My islands (create/ui/islands.ts): every island you've made, newest first, with its picture and
 * how far along it is (a draft, cleared, shared). Make a new one (in a world of your choosing),
 * open, copy, delete, bring one in from a .level.json5 file or take one out as a file.
 */
public static partial class IslandsCard
{
	public static void Open(Editor ed, EditorUi ui)
	{
		ed.Save();
		var c = ui.Modal(Words.T("isles.title"), 680);
		Fill(ed, ui, c);
		c.Button(Words.T("settings.back"), "stone", null, () => { });
		c.OnKey(Key.Escape, () => { });
	}

	static void Clear(Card c)
	{
		foreach (var n in c.Body.GetChildren())
		{
			c.Body.RemoveChild(n);
			n.QueueFree();
		}
	}

	static void Fill(Editor ed, EditorUi ui, Card c)
	{
		Clear(c);
		var import = W.Pill(Words.T("isles.import"), "sky", () => Import(ed, ui, c));
		import.TooltipText = Words.T("isles.importTitle");
		c.Body.AddChild(W.Actions(W.Pill(Words.T("isles.new"), "moss", () => NewIsland(ed, ui, c), "plus"), import));
		foreach (var rec in Drafts.List()) c.Body.AddChild(Row(ed, ui, c, rec));
	}

	/** A small tag on the island that's open now (in place of its Open button). */
	static Control Here()
	{
		var tag = UiKit.Panel(UiKit.Tag());
		tag.SizeFlagsVertical = Control.SizeFlags.ShrinkCenter;
		tag.AddChild(UiKit.Text(Words.T("isles.openNow"), 14, UiKit.InkStrong, "title", 600));
		return tag;
	}

	static Control Row(Editor ed, EditorUi ui, Card c, IslandRecord i)
	{
		var here = i.Id == ed.Record.Id;
		var spec = i.Tree;
		var row = UiKit.Panel(UiKit.Pill(here ? "butter" : "cream", 40, 14, 10));
		var h = new HBoxContainer();
		h.AddThemeConstantOverride("separation", 12);
		row.AddChild(h);
		var pic = Drafts.Picture(i.Id);
		var world = SP.Str(spec, "world");
		if (pic != null) h.AddChild(new TextureRect { Texture = pic, ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize, StretchMode = TextureRect.StretchModeEnum.KeepAspectCentered, CustomMinimumSize = new Vector2(128, 72) });
		else
		{
			// Not pictured yet (its first test takes one): its world's felt disc.
			var felt = RulesTool.Worlds.FirstOrDefault(w => w.id == world).felt ?? "cream";
			var d = UiKit.Picture($"disc_{felt}", 64);
			d.CustomMinimumSize = new Vector2(128, 72);
			d.AddChild(new TextureRect { Texture = Art.Tool("islands", 44), Position = new Vector2(42, 14), Size = new Vector2(44, 44), ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize });
			h.AddChild(d);
		}
		var words = new VBoxContainer { SizeFlagsHorizontal = Control.SizeFlags.ExpandFill, SizeFlagsVertical = Control.SizeFlags.ShrinkCenter };
		words.AddThemeConstantOverride("separation", 0);
		var name = UiKit.Text(SP.Str(spec, "name"), 18, UiKit.InkStrong, "title", 600);
		name.TextOverrunBehavior = TextServer.OverrunBehavior.TrimEllipsis;
		name.ClipText = true;
		words.AddChild(name);
		var status = i.Published != null ? Words.T("isles.shared", ("code", i.Published.Code)) : i.Clear != null ? Words.T("isles.cleared") : Words.T("isles.draft");
		var date = Time.GetDateStringFromUnixTime(i.Updated / 1000);
		var line = UiKit.Text($"{Words.T($"world.{world}.name")} · {date} · {status}", 12, UiKit.InkSoft, "body", 800);
		line.AutowrapMode = TextServer.AutowrapMode.WordSmart;
		words.AddChild(line);
		var copy = W.Pill(Words.T("create.copy"), "cream", () =>
		{
			Copy(i);
			Fill(ed, ui, c);
		}, null, 40);
		copy.TooltipText = Words.T("isles.copyTitle");
		var save = W.Pill(Words.T("isles.saveFile"), "cream", () => Export(ui, i), null, 40);
		save.TooltipText = Words.T("isles.saveFileTitle");
		var acts = W.Actions(
			here ? Here() : W.Pill(Words.T("isles.open"), "moss", () =>
			{
				c.Close();
				ed.Open(i);
			}, null, 40),
			copy,
			save,
			here ? null : W.Pill(Words.T("create.delete"), "rose", () => ConfirmDelete(ed, ui, c, i), null, 40));
		words.AddChild(acts);
		h.AddChild(words);
		return row;
	}

	static void Copy(IslandRecord i)
	{
		var id = Drafts.NewId();
		var spec = SP.Clone(i.Tree);
		spec.Set("id", id);
		var name = Words.T("isles.copyName", ("name", SP.Str(spec, "name")));
		spec.Set("name", name.Length > 48 ? name[..48] : name);
		var rec = new IslandRecord { Id = id, Created = Drafts.Now, Updated = Drafts.Now };
		rec.Tree = spec;
		Drafts.Put(rec);
	}

	static void ConfirmDelete(Editor ed, EditorUi ui, Card c, IslandRecord i)
	{
		Clear(c);
		c.Rich(Words.T("isles.confirmDelete", ("name", SP.Str(i.Tree, "name"))));
		c.Body.AddChild(W.Actions(
			W.Pill(Words.T("create.delete"), "rose", () =>
			{
				Drafts.Delete(i.Id);
				Fill(ed, ui, c);
			}),
			W.Pill(Words.T("settings.back"), "stone", () => Fill(ed, ui, c))));
	}

	static void NewIsland(Editor ed, EditorUi ui, Card c)
	{
		Clear(c);
		c.Rich(Words.T("isles.whichWorld"));
		foreach (var (id, felt) in RulesTool.Worlds)
		{
			var b = new Button { CustomMinimumSize = new Vector2(0, 76), FocusMode = Control.FocusModeEnum.None, MouseDefaultCursorShape = Control.CursorShape.PointingHand };
			var box = UiKit.Pill("cream", 40, 12, 8);
			foreach (var k in new[] { "normal", "hover", "pressed" }) b.AddThemeStyleboxOverride(k, box);
			var h = new HBoxContainer { MouseFilter = Control.MouseFilterEnum.Ignore };
			h.SetAnchorsPreset(Control.LayoutPreset.FullRect);
			h.OffsetLeft = 14;
			h.AddThemeConstantOverride("separation", 12);
			h.AddChild(UiKit.Picture($"disc_{felt}", 56));
			var v = new VBoxContainer { MouseFilter = Control.MouseFilterEnum.Ignore, SizeFlagsVertical = Control.SizeFlags.ShrinkCenter };
			v.AddChild(UiKit.Text(Words.T($"world.{id}.name"), 18, UiKit.InkStrong, "title", 600));
			v.AddChild(UiKit.Text(Words.T($"world.{id}.line"), 13, UiKit.InkSoft, "body", 700));
			h.AddChild(v);
			b.AddChild(h);
			b.Pressed += () =>
			{
				var rec = Drafts.Make(id);
				c.Close();
				ed.Open(rec);
			};
			c.Body.AddChild(b);
		}
		c.Body.AddChild(W.Actions(W.Pill(Words.T("settings.back"), "stone", () => Fill(ed, ui, c))));
	}

	[GeneratedRegex("[^a-z0-9]+")]
	private static partial Regex NotSlug();

	static string Slug(string s)
	{
		var t = NotSlug().Replace(s.ToLowerInvariant(), "-").Trim('-');
		return t.Length > 40 ? t[..40] : t;
	}

	/**
	 * Take an island out as a .level.json5 file: into the game's folder, which then opens (on an
	 * iPad, the Files app's On My iPad › Driftlings has it).
	 */
	static void Export(EditorUi ui, IslandRecord i)
	{
		var spec = i.Tree;
		var dir = FilePick.OutDir;
		DirAccess.MakeDirRecursiveAbsolute(dir);
		var name = Slug(SP.Str(spec, "name")) is { Length: > 0 } sl ? sl : i.Id;
		var path = $"{dir}/{name}.level.json5";
		using (var f = Godot.FileAccess.Open(path, Godot.FileAccess.ModeFlags.Write))
			f?.StoreString($"// {SP.Str(spec, "name")}: made in Driftlings: Dimensions.\n{Js.JsonText.Write(spec, 2)}\n");
		FilePick.Show(path, said => ui.Toast(said, "ok"));
	}

	/** Bring an island in from a .level.json5 file (the system's dialog; on an iPad, the game's documents folder). */
	static void Import(Editor ed, EditorUi ui, Card c)
	{
		FilePick.Open(ed, [".level.json5", ".json5", ".json"], "Levels", path =>
		{
			try
			{
				var spec = SP.Parse(System.IO.File.ReadAllText(path));
				var errs = Validator.Validate(spec).Where(p => p.Code is "shape" or "world" or "format").ToList();
				if (errs.Count > 0) throw new Exception(Problems.Text(errs[0]));
				var id = Drafts.NewId();
				spec.Set("id", id);
				spec.Set("format", 2);
				Ops.KeepOnMap(spec);
				var rec = new IslandRecord { Id = id, Created = Drafts.Now, Updated = Drafts.Now };
				rec.Tree = spec;
				Drafts.Put(rec);
				c.Close();
				ed.Open(rec);
				ui.Toast(Words.T("isles.imported", ("name", SP.Str(spec, "name"))), "ok");
			}
			catch (Exception e)
			{
				ui.Toast(Words.T("isles.importFailed", ("error", e.Message)), "bad");
			}
		});
	}
}
