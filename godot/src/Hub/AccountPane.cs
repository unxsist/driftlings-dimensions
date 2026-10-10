using System;
using Driftlings.Net;
using Driftlings.Ui;
using Godot;

namespace Driftlings.Hub;

/**
 * Your account (hub/accountChip.ts fillAccount): your cozy name to change, the sign-ins linked to
 * it, and ways to link one (whichever the server offers). The hub chip's popover and the
 * settings' Account tab both show it; it fills itself again whenever the account changes.
 */
public partial class AccountPane : VBoxContainer
{
	/** A way to sign in, by name (Google and Discord are names; email is a word). */
	static string ProviderName(string p) => p == "email" ? Words.T("acct.email") : p == "google" ? "Google" : "Discord";

	public AccountPane()
	{
		AddThemeConstantOverride("separation", 6);
		SizeFlagsHorizontal = SizeFlags.ExpandFill;
	}

	bool _make;

	/** The pane for the settings' Account tab: this device's account is made if it hasn't one yet (as the web's tab does). */
	public static AccountPane ForSettings() => new() { _make = true };

	public override void _EnterTree()
	{
		Account.Changed += OnAccount;
		Fill();
		if (_make && Api.Writes && Account.Player == null) Make();
	}

	static async void Make()
	{
		try
		{
			await Account.Ensure();
		}
		catch (Exception)
		{
			/* out of reach: the pane says what it can */
		}
	}

	public override void _ExitTree() => Account.Changed -= OnAccount;

	void OnAccount(Account.Notice? notice)
	{
		if (IsInsideTree()) Fill();
	}

	static Control Heading(string text, string? icon = null)
	{
		var row = new HBoxContainer();
		row.AddThemeConstantOverride("separation", 6);
		if (icon != null) row.AddChild(Look.Icon(icon, 18, "#6f8f45", 2.2f));
		row.AddChild(UiKit.Text(text, 18, UiKit.InkStrong, "title", 600));
		return row;
	}

	/** A text field on cream felt with a dashed seam. */
	public static LineEdit Field(string placeholder, int max = 0)
	{
		var f = new LineEdit { PlaceholderText = placeholder, MaxLength = max, SizeFlagsHorizontal = SizeFlags.ExpandFill, CustomMinimumSize = new Vector2(0, 46), CaretBlink = true };
		var box = new StyleBoxFlat { BgColor = new Color("#fffaf0"), CornerRadiusTopLeft = 14, CornerRadiusTopRight = 14, CornerRadiusBottomLeft = 14, CornerRadiusBottomRight = 14, ContentMarginLeft = 12, ContentMarginRight = 12, BorderColor = new Color(160 / 255f, 120 / 255f, 80 / 255f, 0.5f) };
		box.SetBorderWidthAll(2);
		var focus = (StyleBoxFlat)box.Duplicate();
		focus.BorderColor = UiKit.Glow;
		f.AddThemeStyleboxOverride("normal", box);
		f.AddThemeStyleboxOverride("focus", focus);
		f.AddThemeFontOverride("font", UiKit.Font("body", 700));
		f.AddThemeFontSizeOverride("font_size", 16);
		f.AddThemeColorOverride("font_color", UiKit.InkStrong);
		f.AddThemeColorOverride("font_placeholder_color", new Color(UiKit.Ink2, 0.75f));
		f.AddThemeColorOverride("caret_color", UiKit.InkStrong);
		f.AddThemeColorOverride("selection_color", new Color(1, 0.75f, 0.3f, 0.45f));
		return f;
	}

	/** A small felt pill button (the popover's). */
	static Button Pill(string text, string felt, string? icon = null)
	{
		var b = UiKit.PillButton(text, felt, null, 48, fontSize: 16);
		if (icon != null)
		{
			var light = felt is "cream" or "gold" or "butter" or "peach" or "stone";
			Look.Icons();
			b.Icon = LineIcons.Get(icon, 18, light ? "#52291a" : "#fffaf0", 2.6f);
		}
		return b;
	}

	/** A quiet underlined word button ("Sign out of this device"). */
	static Button Link(string text)
	{
		var b = new Button { Text = text, Flat = true, FocusMode = FocusModeEnum.None, MouseDefaultCursorShape = CursorShape.PointingHand, CustomMinimumSize = new Vector2(0, 44), Alignment = HorizontalAlignment.Left };
		b.AddThemeFontOverride("font", UiKit.Font("body", 800));
		b.AddThemeFontSizeOverride("font_size", 15);
		foreach (var k in new[] { "font_color", "font_hover_color", "font_pressed_color", "font_focus_color" }) b.AddThemeColorOverride(k, UiKit.Ink2);
		b.AddThemeColorOverride("font_hover_color", UiKit.InkStrong);
		return b;
	}

	static Label Msg()
	{
		var m = Look.Para("", 14, Look.Warn, "body", 800);
		m.Visible = false;
		return m;
	}

	static void Say(Label m, string text)
	{
		m.Text = text;
		m.Visible = text != "";
	}

	/** Fill it for the account as it is now. */
	void Fill()
	{
		foreach (var c in GetChildren()) c.QueueFree();
		var player = Account.Player;
		var ids = Account.Identities;

		// Your cozy name.
		AddChild(Heading(Words.T("acct.name")));
		var form = new HBoxContainer();
		form.AddThemeConstantOverride("separation", 6);
		var input = Field(Words.T("acct.pickName"), Limits.NameMax);
		input.Text = player?.Name ?? "";
		var save = Pill(Words.T("acct.save"), "moss", "check");
		form.AddChild(input);
		form.AddChild(save);
		AddChild(form);
		var msg = Msg();
		AddChild(msg);
		async void Rename()
		{
			var want = input.Text.Trim();
			if (want.Length < Limits.NameMin)
			{
				Say(msg, Words.T("acct.nameLength", ("min", Limits.NameMin), ("max", Limits.NameMax)));
				return;
			}
			if (want == player?.Name) return;
			save.Disabled = true;
			try
			{
				await Account.Rename(want);
				Toast.Show(this, Words.T("acct.hello", ("name", want)));
			}
			catch (Exception e)
			{
				if (!IsInstanceValid(save)) return;
				Say(msg, Look.Fail(e, "rename"));
				save.Disabled = false;
			}
		}
		save.Pressed += Rename;
		input.TextSubmitted += _ => Rename();

		// Linked sign-ins.
		if (ids.Count > 0)
		{
			AddChild(Heading(Words.T("acct.linked")));
			foreach (var i in ids)
			{
				var row = new HBoxContainer { CustomMinimumSize = new Vector2(0, 36) };
				row.AddThemeConstantOverride("separation", 8);
				row.AddChild(Look.Icon("check", 18, "#3f8a22", 2.6f));
				row.AddChild(UiKit.Text(ProviderName(i.Provider), 15, UiKit.InkStrong, "body", 900));
				if (i.Email != null) row.AddChild(Look.Line(i.Email, 15, UiKit.Ink2, "body", 700));
				AddChild(row);
			}
		}

		// Linking (for players who haven't yet, or to add another way in).
		var linkHead = Heading(player?.Linked == true ? Words.T("acct.another") : Words.T("acct.keep"), "link");
		var linkBox = new VBoxContainer();
		linkBox.AddThemeConstantOverride("separation", 6);
		linkBox.AddChild(Look.Para(Words.T("acct.looking"), 14, UiKit.Ink2));
		AddChild(linkHead);
		AddChild(linkBox);
		_ = Offer(linkHead, linkBox, player, ids);
		CodeBox();

		if (player?.Linked == true)
		{
			var signOut = Link(Words.T("acct.signOut"));
			signOut.Pressed += async () =>
			{
				await Account.Logout();
				Toast.Show(this, Words.T("acct.signedOut"));
			};
			AddChild(signOut);
		}
	}

	/** The ways in the server offers that aren't linked yet. */
	async System.Threading.Tasks.Task Offer(Control head, VBoxContainer box, Player? player, System.Collections.Generic.List<Identity> ids)
	{
		ProvidersResponse p;
		try
		{
			p = await Account.Providers();
		}
		catch
		{
			if (!IsInstanceValid(box)) return;
			Clear(box);
			box.AddChild(Look.Para(Words.T("acct.linkAway"), 14, UiKit.Ink2));
			return;
		}
		if (!IsInstanceValid(box)) return;
		bool Has(string x) => ids.Exists(i => i.Provider == x);
		bool Missing(string x) => (x == "email" ? p.Email : x == "google" ? p.Google : p.Discord) && !Has(x);
		Clear(box);
		// Nothing left to link: no section at all.
		if (!Missing("email") && !Missing("google") && !Missing("discord") && ids.Count > 0)
		{
			head.QueueFree();
			box.QueueFree();
			return;
		}
		if (!p.Email && !p.Google && !p.Discord)
		{
			box.AddChild(Look.Para(Words.T("acct.noLinking"), 14, UiKit.Ink2));
			return;
		}
		box.AddChild(Look.Para(player?.Linked == true ? Words.T("acct.alsoSignIn") : Words.T("acct.linkWhy"), 14, UiKit.Ink2));
		if (Missing("email"))
		{
			var mail = Field(Words.T("acct.mailPlaceholder"));
			mail.VirtualKeyboardType = LineEdit.VirtualKeyboardTypeEnum.EmailAddress;
			var send = Pill(Words.T("acct.sendLink"), "sky", "mail");
			send.SizeFlagsHorizontal = SizeFlags.ShrinkBegin;
			var note = Msg();
			box.AddChild(mail);
			box.AddChild(send);
			box.AddChild(note);
			async void Send()
			{
				if (mail.Text.Trim() == "") return;
				send.Disabled = true;
				try
				{
					// (The pane fills again: it says the link is on its way, and opens the code field.)
					await Account.StartEmail(mail.Text.Trim());
				}
				catch (Exception e)
				{
					if (!IsInstanceValid(note)) return;
					Say(note, Look.Fail(e, "link"));
					send.Disabled = false;
				}
			}
			send.Pressed += Send;
			mail.TextSubmitted += _ => Send();
		}
		var oauth = new HFlowContainer();
		oauth.AddThemeConstantOverride("h_separation", 6);
		foreach (var x in new[] { "google", "discord" })
		{
			if (!Missing(x)) continue;
			var b = Pill(Words.T("acct.linkWith", ("provider", ProviderName(x))), x == "google" ? "cream" : "lilac");
			b.Pressed += async () =>
			{
				try
				{
					await Account.StartOAuth(x);
				}
				catch (Exception e)
				{
					Toast.Show(this, Look.Fail(e, "link"), true);
				}
			};
			oauth.AddChild(b);
		}
		if (oauth.GetChildCount() > 0) box.AddChild(oauth);
		else oauth.QueueFree();
	}

	/**
	 * The code field was opened ("I have a code"; `--code-open` for captures): it stays open as the
	 * pane fills again, with what it said last.
	 */
	bool _codeOpen = Main.Args.ContainsKey("code-open");
	string? _codeSaid;

	/**
	 * Finishing a sign-in: it ends on the game's website, which shows a one-time code to enter here.
	 * While one is under way, the pane says so and the field is open; otherwise "I have a code"
	 * opens it.
	 */
	void CodeBox()
	{
		var waiting = Account.Awaiting;
		var box = new VBoxContainer();
		box.AddThemeConstantOverride("separation", 6);
		AddChild(box);
		var open = waiting != null || _codeOpen;
		if (!open)
		{
			var have = Link(Words.T("acct.haveCode"));
			have.Icon = LineIcons.Get("keys", 18, "#6e3a22", 2.4f);
			have.Pressed += () =>
			{
				_codeOpen = true;
				Fill();
			};
			box.AddChild(have);
			return;
		}
		if (waiting != null)
		{
			var say = Look.Para(Words.T(waiting == "email" ? "acct.sent" : "acct.inBrowser"), 14, UiKit.Ok, "body", 800);
			box.AddChild(say);
		}
		var row = new HBoxContainer();
		row.AddThemeConstantOverride("separation", 6);
		var field = Field(Words.T("acct.codePlaceholder"), 200);
		field.SelectAllOnFocus = true;
		var go = Pill(Words.T("acct.useCode"), "moss", "check");
		row.AddChild(field);
		row.AddChild(go);
		box.AddChild(row);
		var msg = Msg();
		Say(msg, _codeSaid ?? "");
		box.AddChild(msg);
		async void Redeem()
		{
			var code = Account.CleanCode(field.Text);
			if (code == "") return;
			go.Disabled = true;
			field.Editable = false;
			var notice = await Account.Redeem(code);
			if (!IsInsideTree()) return;
			var linked = notice.Kind == "linked";
			_codeOpen = !linked;
			_codeSaid = linked ? null : notice.Code == "offline" ? Words.T("fail.offline") : Words.T("acct.authFailed");
			// (In the hub the account chip tells; in the settings, the pane does.)
			if (linked && !InChip) Tell(this, notice);
			Fill();
		}
		go.Pressed += Redeem;
		field.TextSubmitted += _ => Redeem();
		if (_codeOpen && waiting == null) field.CallDeferred(Control.MethodName.GrabFocus);
	}

	/** Inside the hub's account chip (which tells of sign-ins itself). */
	bool InChip
	{
		get
		{
			for (var n = GetParent(); n != null; n = n.GetParent()) if (n is AccountChip) return true;
			return false;
		}
	}

	static void Clear(Node n)
	{
		foreach (var c in n.GetChildren()) c.QueueFree();
	}

	/** What to tell the player after a sign-in came back (or they signed out). */
	public static void Tell(Node near, Account.Notice n)
	{
		if (n.Kind == "linked") Toast.Show(near, n.Merged ? Words.T("acct.merged") : Words.T("acct.welcome"));
		else if (n.Kind == "auth-error") Toast.Show(near, n.Code == "cancelled" ? Words.T("acct.cancelled") : Words.T("acct.authFailed"), true);
	}
}
