# AMML for Stream Deck

This plugin shows and presses the controls of AMML mods and of the AMML launcher on a
Stream Deck. It runs on Windows only and needs Stream Deck 7.1 or later.

| Action | What the key does |
|---|---|
| **Launch Instance** | Starts an instance of the launcher. |
| **AMML Control** | Shows and presses one control. |
| **Active Instance** | Shows and changes the active game. |
| **Mod Preset** | Sets up to 6 on/off controls of one game. |
| **Mod Status** | Shows the value of one control. |

## Install

1. Get `com.alaydriem.amml.streamdeck.streamDeckPlugin`. A build puts it in `dist`.
2. Double-click the file. The Stream Deck app installs the plugin.

The AMML launcher and Mod Manager must both be new enough to have Stream Deck access.
The launcher is new enough when its settings have a **Stream Deck** page. Update Mod
Manager in each instance, then restart the game.

## How to pair

1. In the AMML launcher, open the settings and go to the **Stream Deck** page. Switch on
   **Stream Deck access** and copy the pairing text.
2. In the Stream Deck app, put an AMML action on a key.
3. Paste the text in the **Pairing** field. You do this one time for all keys.

The field does not show the text. The plugin connects only to this computer.

The **Status** line under the field says one of these: "Connected", "Connecting...",
"Not paired", "Refused" (copy the pairing text again), "No connection" (check that the
launcher runs and that Stream Deck access is on) or "The AMML hub is too old" (update
the launcher and Mod Manager, then restart the game).

## Which game a key controls

AMML Control, Mod Preset and Mod Status have an **Instance** setting: "Any running
instance" (the usual choice) or one named instance. A game is one running instance. The
plugin sees it only when it has at least one control of a mod.

With Active Instance you choose the active game for all "Any" keys. While that game runs,
they show and press only that game. A key is grey if the game does not have its control.

With no active game, an "Any" key uses the one game that has its control. If two or more
games have it, the key is dim, shows how many (for example "2 running") and refuses a
press.

The plugin keeps your choice while that game does not run. It forgets the choice when the
Stream Deck app restarts.

## Active Instance

The **Instance** setting of this action says what a press does:

- **Next running instance** (the usual choice): the next game by name becomes active.
  With one game, a press does nothing. The key shows the active game, or "2 running" when
  two or more run and none is active.
- A named instance: that game becomes active. The key is on while it is active. While it
  does not run, the key is grey and a press shows the warning sign.

## AMML Control

Choose a control in the **Control** list. It groups the controls by mod. A control with
steps appears two times, for example "Layer -" and "Layer +", and the key shows that
direction after the name.

**Show name** is on for each key. Switch it off to show only the symbol, in the middle of
the key. A value such as "70%" or "Running" stays, below the symbol.

A control whose mod does not run stays in the list and is marked "(offline)", so you do
not lose the setting.

The list has no launch controls: use Launch Instance. A key that has one keeps it.

## Launch Instance

Choose **Default** (a new key has it) or one instance. While the launcher is closed, the
list has only Default and your saved instance.

You choose the default instance in the launcher: on the main page, in the menu of the
instance (**Set as default**), or on the **Stream Deck** page of the settings. The
**Default** key starts it.

While the launcher is closed, the key of an instance whose game runs shows "Running".
A press on it does nothing, as when the launcher is open. The **Default** key can
show this only after the launcher was connected one time with a default instance chosen.

All other launch keys are grey while the launcher is closed. A press on a grey launch key
opens the launcher, and the launcher starts the instance, if its game does not run
already.

## Mod Preset

Give the preset a name and fill up to 6 rows. Each row is one control and "On" or "Off".
The lists have only on/off controls of mods.

A press sets the rows from top to bottom, in one game. A row that is already right is not
pressed. If a row fails, the others still run, and the key then shows the warning sign.

A preset does not undo itself. Make a second preset for that.

With "Any running instance" and no active game, the preset goes to the one game that has
at least one of its controls. If two or more games have one, a press changes nothing.

The key is on when all rows are right. A count such as "2/3" shows how many are right. A
key with no name shows "Preset".

Presets run one at a time, so you can put two in one Multi Action: the second waits for
the first. A second press on a key that runs or waits does nothing. Up to 8 presets can
wait.

## Mod Status

Choose a value in the **Value** list. The key shows it in large text, with the name
below. If the mod sends no text, an on/off control shows "On" or "Off".

A press does nothing, so you cannot add this action to a Multi Action.

## What a key shows

- A key in the mod colour with a bar at the bottom is on.
- A dim key is not available now.
- A grey key is offline, or its game does not have the control.

A press on a control does not change the picture by itself. The key changes when the mod
reports its new state. If a press cannot work, the key shows the Stream Deck warning sign.

Your own image, set in the Stream Deck app, replaces the picture of the plugin.

## DejaVu screenshots

The screenshots of DejaVu go to `Pictures\DejaVu`.

## New mods and controls

A mod adds its controls by itself. They appear in the lists of the actions. You do not
need a new version of this plugin.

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
