# Skyreach Flight Simulator

A browser-based airliner flight simulator built with Three.js. No real airports: 40 fictional airports on a large procedural world. The home continent of Aerisia, a long chain of tropical islands for island hopping, and the tropical continent of Solaria about 270 km across the ocean for trans-ocean flights.

## Run
Serve the folder with any static server and open `index.html`:
```
python3 -m http.server 8123
```

## Mobile controls
- On phones and tablets, on-screen sticks and action buttons enable by default.
- **Left stick**: pitch / roll · **Right stick**: rudder (X) and throttle (Y, up = more power).
- Action row: brakes, gear, flaps, spoilers, autopilot, ATC, views, TOGA, trim, reverse.
- Tap the **📱** button to switch between mobile-friendly controls and normal keyboard / joystick controls at any time. Preference is saved in the browser.
- Drag on the 3D view to look around; tap cockpit instruments to operate them.
- Menu, ATC, ground services, pause and help panels use larger touch targets on narrow screens.

## Controls (desktop)
- W / S: pitch (nose down / nose up)
- A / D: roll (also steers on the ground)
- Q / E or Left / Right arrows: rudder and nose-wheel steering
- Up / Down arrows: thrust levers (End = idle, Home = TOGA, hold R at idle = reverse)
- Space or Period: brakes, P: parking brake, [ / ]: flaps, G: gear, /: speedbrake (Shift+/ arms ground spoilers)
- Z: autopilot on/off, Shift+Z: autothrust
- Joystick / HOTAS: Esc menu or main menu > Joystick setup
- T: ATC, Y: ground services, B: watch AI traffic, C or 1-6: views (6 = wing view), K: doors, H: help

See the in-game Help panel for the full feature list and control reference.
