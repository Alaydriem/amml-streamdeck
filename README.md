# AMML for Stream Deck

This plugin shows and presses the controls of AMML mods and of the AMML launcher on a
Stream Deck. It runs on Windows only and needs Stream Deck 7.1 or later.

It has one action, **AMML Control**. You put it on a key and choose what the key does.
The key shows the symbol, the name and the state of the control.

## Install

1. Get `com.alaydriem.amml.streamdeck.streamDeckPlugin`. A build puts it in `dist`.
2. Double-click the file. The Stream Deck app installs the plugin.

The AMML launcher and Mod Manager must both be new enough to have Stream Deck access.
The launcher is new enough when its settings have a **Stream Deck** page. Update Mod
Manager in each instance, then restart the game.

## How to pair

1. In the AMML launcher, open the settings and go to the **Stream Deck** page. Switch on
   **Stream Deck access** and copy the pairing text.
2. In the Stream Deck app, put **AMML Control** on a key.
3. Paste the text in the **Pairing** field. You do this one time for all keys.

The field does not show the text. The plugin connects only to this computer.

The **Status** line under the field says one of these: "Connected", "Connecting...",
"Not paired", "Refused" (copy the pairing text again), "No connection" (check that the
launcher runs and that Stream Deck access is on) or "The AMML hub is too old" (update
the launcher and Mod Manager, then restart the game).

## How to choose a control

- **Instance:** "Any running instance" (the usual choice) or one named instance. If two
  or more running instances have the control and you chose "Any", the key is dim, shows
  how many run (for example "2 running") and refuses a press.
- **Control:** the controls, grouped by mod. A control with steps appears two times, for
  example "Layer -" and "Layer +".

**Show name** is on for each key. Switch it off to show only the symbol, in the middle of
the key. A value such as "70%" or "Running" stays, below the symbol.

A control whose mod does not run stays in the list and is marked "(offline)", so you do
not lose the setting.

## What a key shows

- A step key shows its direction after the name, for example "Layer +".
- A key in the mod colour with a bar at the bottom is on.
- A dim key is not available now.
- A grey key is offline.

A press does not change the picture. The key changes when the mod reports its new state.
If a press cannot work, the key shows the Stream Deck warning sign.

Your own image, set in the Stream Deck app, replaces the picture of the plugin.

## Launch keys

You choose the default instance in the launcher: on the main page, in the menu of the
instance (**Set as default**), or on the **Stream Deck** page of the settings. The
**Default** key starts it.

While the launcher is closed, the key of an instance whose game runs shows "Running".
A press on it does nothing, as when the launcher is open. The **Default** key needs that
the launcher was connected one time with the default instance chosen.

All other launch keys are grey while the launcher is closed. A press on a grey launch key
opens the launcher, and the launcher starts the instance, if its game does not run
already.

The plugin sees a game only when that game has at least one control of a mod.

## DejaVu screenshots

The screenshots of DejaVu go to `Pictures\DejaVu`.

## New mods and controls

A mod adds its controls by itself. They appear in the **Control** list. You do not need a
new version of this plugin.

## Build

```
yarn install
yarn build
yarn test
yarn streamdeck validate com.alaydriem.amml.streamdeck.sdPlugin
yarn package
```

The packed plugin is in `dist`. It runs on the Node.js 24 that comes with Stream Deck.

## Third-party software

The settings page uses
[sdpi-components](https://sdpi-components.dev) 4.0.1, Copyright Corsair Memory Inc. and
other contributors, MIT licence. It includes Lit, Copyright Google LLC, BSD-3-Clause
licence. The file is bundled in the plugin, so the page works without internet. The
licence texts are in `com.alaydriem.amml.streamdeck.sdPlugin/ui/sdpi-components.LICENSE.txt`.
