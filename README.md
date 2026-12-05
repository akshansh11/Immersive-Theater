# Immersive Theater

A web page that plays a video in VR on a Meta Quest. The video can be shown three ways:

- **Flat screen**: like a normal cinema screen in front of you
- **Curved screen**: a wide screen that bends around you a little
- **Dome 180°**: the picture wraps around your whole front view, like a planetarium

It works in the **Meta Quest Browser** (nothing to install) and in a normal computer browser for testing.

---

## What's in the folder

```
site/
  index.html        the theater (start page)
  app.js            the theater's code
  style.css         page styling
  viewer.html       the gaze viewer (see where people looked)
  viewer.js         the gaze viewer's code
  vendor/           three.js, the 3D library the page uses
  videos/
    immer.mp4       your clip (plays automatically)
    calibration.mp4 a test clip with a grid and a moving yellow square
```

---

## 1. Put it online (Netlify)

1. Unzip the file. You get a folder called `site`.
2. Go to **app.netlify.com/drop** and sign in (a free account is fine).
3. Drag the **`site`** folder onto the page. Drag only `site`, not the folder around it.
4. Netlify gives you an address like `https://something-random.netlify.app`.

**Updating later:** in Netlify, open your site, go to **Deploys** and drag the new `site` folder there. The address stays the same. Using app.netlify.com/drop again would create a new site with a new address.

**About the clip:** anyone with your Netlify address can watch or download `immer.mp4`. The address is random and unlisted, so it's fine for your own testing. Don't post it publicly, because the clip is Marvel/Disney material.

---

## 2. Open it on the Meta Quest

1. Put on the headset and pick up both controllers.
2. Open the **Meta Quest Browser** and type your Netlify address.
3. Choose one of these:
   - **Free view**: try the modes yourself and switch whenever you like.
   - **Start study**: type a participant ID first (for example `P01`). The page then shows all three modes one after another.
4. Accept the VR prompt. The screen is placed straight in front of you automatically.

---

## 3. Controls

### In VR (Quest controllers)

The buttons at the bottom of the page don't appear in VR. Use the controllers instead.

| What you want | Controller |
|---|---|
| Start the clip / play-pause / confirm a rating | **Trigger** (index finger) |
| Choose a rating from 1 to 7 | **Thumbstick** left or right |
| Switch Flat → Curved → Dome (Free view only) | **A** or **X** |
| Put the screen straight in front of you | **B** or **Y** |
| Skip back or forward 5 seconds (Free view only) | **Thumbstick** left or right |
| Leave VR | **Meta button** on the right controller, then exit |

Use controllers, not hand tracking. Hands have no A/B/X/Y buttons, so you couldn't switch modes or recenter.

### On a computer (for testing)

| What you want | Keyboard / mouse |
|---|---|
| Start / play-pause / confirm | **Space** or **Enter** |
| Choose a rating | **←** / **→** |
| Switch mode (Free view only) | **M**, or the Flat / Curved / Dome buttons |
| Straighten the view | **R**, or the Recenter button |
| Look around | Drag with the mouse |
| Go back to the start page | **Esc**, or the Exit button |

---

## 4. Free view vs Study

**Free view**
- Switch between Flat, Curved and Dome as often as you like.
- Good for trying things out and for demos.

**Study**
- You type a participant ID, and the page plays the clip three times, once in each mode.
- The order of the three modes depends on the participant number, so the order is balanced across people:

| Participant | Order |
|---|---|
| P01, P07, P13… | Flat → Curved → Dome |
| P02, P08, P14… | Curved → Dome → Flat |
| P03, P09, P15… | Dome → Flat → Curved |
| P04, P10, P16… | Flat → Dome → Curved |
| P05, P11, P17… | Curved → Flat → Dome |
| P06, P12, P18… | Dome → Curved → Flat |

  Try to test people in groups of 6 so every order is used equally.
- During a study the mode buttons are greyed out and A/X does nothing. This is on purpose, because the order is fixed.
- After each clip, the viewer answers two questions on a 1–7 scale:
  1. *How much did you feel you were inside the scene?* (1 = not at all, 7 = completely)
  2. *How much discomfort did you feel?* (dizziness, eye strain, nausea; 1 = none, 7 = severe)
- At the end the headset shows "All done — thank you!".

---

## 5. What gets recorded

While the video is open, the page records 10 times a second:
- which mode is showing and where the video is (in seconds)
- which way the viewer's head is pointing (left/right and up/down, in degrees from the centre of the screen)
- which spot on the picture the head is pointing at
- the two ratings after each clip

**Saving the data:** after each participant, take off the headset (or press the Meta button to leave VR). On the start page, press **Download this session's log (CSV)**. With the drag-and-drop setup, the data is **not** uploaded anywhere automatically, so download it after every session before closing the page.

The CSV opens in Excel or Google Sheets. The `type` column says what each row is:
- `pose`: a head-direction sample
- `rating`: the two answers after a clip
- `event`: things like play, pause, a mode change or recenter

---

## 6. See where people looked (gaze viewer)

1. Open `https://your-address.netlify.app/viewer.html` on a computer.
2. Press **Load log CSV…** and pick one or more downloaded CSV files. Load several by combining them into one file first.
3. The viewer plays the video with the head directions on top:
   - **Dots**: where each viewer was pointing at that moment, coloured by mode
   - **Heatmap**: where people pointed most, for the whole clip or around the current moment
4. The table below shows, for each mode: how often people pointed at the picture, how far they turned their heads, and the average ratings.

---

## 7. Good to know

- **Head direction, not eye direction.** The page knows where the head points, not exactly where the eyes look. The eyes often look 10° or more away from where the head points. It's still a useful sign of where attention went.
- **The dome stretches the picture.** The clip was filmed for a flat screen, so in Dome mode the edges get stretched. That's part of what the comparison shows.
- **Seated is more comfortable.** It works standing too. Press B or Y to put the screen back in front of you if you move.
- **If the screen is off to the side:** look where you want it and press **B** or **Y**.
- **If the video doesn't play:** press the trigger once more. The headset sometimes needs a press before it allows sound.
- **The yellow "You followed a link to another site" bar** only appears in some preview windows. It's not part of the site.
