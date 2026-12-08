# Vehle Bande portfolio

A static website: an intro, a 3D space room (Three.js) and a scroll version with the same content. No build step.

## Add or remove a project

**Easiest: the admin portal.** Open `yoursite/admin`, log in with GitHub, go to Portfolio → Projects, press "Add Project", fill in the form, upload images and publish. The site updates in about a minute.

**By hand:** put the image in `images/`, then add a block to `content/projects.json`:

```json
{
  "id": "my-new-piece",
  "title": "My new piece",
  "section": "featured",
  "cover": "images/my-new-piece.jpg",
  "images": ["images/my-new-piece.jpg"],
  "summary": "One line about it.",
  "story": "A few lines on what I learned.",
  "tools": ["Blender", "Substance"]
}
```

`section` decides where it shows: `featured`, `studies`, `wip`, `start`, `commercial` or `games`.
About me, skills, inspirations and links live in `content/site.json`.

## The 3D room

`assets/room.glb` is the baked Blender room (Draco + WebP), `assets/rocket_orbit.glb` the rocket on its loop.
The Draco decoder ships in `js/draco/`, so nothing loads from Google.
Re-export from Blender with `Scripts\export_web.py` and replace those two files.

Clickable objects are empties named `click_*` in the .glb (meshes are their children). `js/room.js` maps them:

| Object name       | Opens                |
|-------------------|----------------------|
| `click_about`     | About me (hologram)  |
| `click_console`   | Game dev             |
| `click_collage`   | 3D work              |
| `click_plushie`   | Commercial model     |
| `click_phone`     | Contact              |
| `click_clipboard` | CV / contact         |
| `click_bookshelf` | What inspires me     |
| `click_window`    | Now learning         |
| `click_box`       | Where it started     |

### Changing pictures in the room

In `content/site.json` (or /admin → "About me and links" → "Pictures in the 3D room"):

```json
"room": {
  "rug": "", "cv": "", "hologram": "",
  "collage": ["images/a.jpg", "images/b.jpg", "images/c.jpg", "images/d.jpg", "images/e.jpg"]
}
```

Empty keeps the picture baked into the .glb. Collage order: wide banner (about 4.4:1), tall, tall, big square, small landscape. Pictures are cropped to fit.
Rug: square. CV: A4 portrait. Hologram: 1860×1000. The rug and CV keep the room's baked light via `assets/swap/*_light.jpg`.

## Run it locally

`python -m http.server` in this folder, then open http://localhost:8000.
