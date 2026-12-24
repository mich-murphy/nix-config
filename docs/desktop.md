# Windows, desktops, and hotkeys

This page shows where to edit key bindings and how to arrange desktops and
troubleshoot window placement on the Mac.

## Edit key bindings

Edit the file for the tool you want to configure:

| Tool | File |
| --- | --- |
| skhd | [`config/skhd/skhdrc`](../config/skhd/skhdrc) |
| Rex | [`config/rex/init.lua`](../config/rex/init.lua) |
| Herdr | [`config/herdr/config.toml`](../config/herdr/config.toml) |

Home Manager runs [skhd.zig](https://github.com/jackielii/skhd.zig) from
[`pkgs/skhd-zig`](../pkgs/skhd-zig/package.nix). Don't run
`skhd --start-service`: it registers a second agent. When the
[Homebrew cask](https://github.com/jackielii/homebrew-tap/blob/main/Casks/skhd-zig.rb)
replaces the app during an upgrade, macOS stops the cask's agent.

If hotkeys stop working on macOS 27 or later, turn on skhd in
**System Settings** > **Privacy & Security** > **Device Control and Data Access**.
On earlier versions of macOS, the pane is called **Accessibility**.

## Arrange desktops

Set the desktop counts in Mission Control. With System Integrity Protection
(SIP) on, yabai can't add desktops. Use this layout for Teams and Slack:

| Displays | Layout |
| --- | --- |
| Docked | Use desktops 1–5 on the external display and one desktop for Teams and Slack on the laptop display. |
| Undocked | Use desktops 1–5 on the laptop display. yabai moves Teams and Slack to desktop 3, or to the last desktop if you have fewer than three. |

## Restore window placement and desktop shortcuts

If yabai can't move a window, restart it with
`launchctl kickstart -k gui/$(id -u)/org.nixos.yabai`.

On macOS 27, Ctrl+3 and higher can stop switching desktops after you connect
or disconnect a display. To restore the shortcuts, yabai restarts the Dock
2 seconds after a display connects or disconnects. To restart the Dock
manually, press Shift+Alt+D.
