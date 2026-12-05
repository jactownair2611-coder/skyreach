# Skyreach Flight Simulator

A browser-based airliner flight simulator built with Three.js. No real airports: 26 fictional airports across 20 made-up cities on a large procedural map, including a chain of tropical islands for island hopping.

## Run
Serve the folder with any static server and open `index.html`:
```
python3 -m http.server 8123
```

## Features (first version)
- Procedural terrain with mountains, beaches, rivers, lakes, oceans, grass, several tree species, cities with towers and suburban homes (chunked LOD)
- Regional dynamic weather (rain/cloud/clear per region), volumetric-style clouds with turbulence and reduced visibility inside, day/night cycle with cloud-affected lighting, wing condensation
- 16 aircraft types (Airbus, Boeing, Embraer, Bombardier, De Havilland; passenger and cargo) with round fuselages, wingtip devices, spinning fans inside nacelles, opening doors and full lighting
- Interactive cockpit: PFD/ND/ECAM, FCU with HDG/ALT/SPD/VS, LNAV/VNAV, LOC/GS approach and autoland, fuel pumps, battery, lights
- Jetbridges with wheels and telescoping tunnels, catering/fuel/baggage/belt loader/GPU/stairs, animated ground crew, pushback tugs
- AI traffic using the same models and ground services, full gate-to-gate cycle: pushback, taxi, takeoff, climb, cruise, descent, pattern / ILS approach, flare, rollout, taxi to the gate, turnaround with ground services, and off again
- Tropical island chain off the east and south coasts: Coral Key (SCKY), Palmera Cay (SPLC), Isla Azul Intl (SAZL), Mango Cay (SMGO) and Hibiscus Harbour (SHBS)
- ATC with clearance, ground, tower, departure, center and approach, frequency handoffs and AI radio chatter

## Controls
- W / S: pitch (nose down / nose up)
- A / D: roll (also steers on the ground)
- Q / E or Left / Right arrows: rudder and nose-wheel steering
- Up / Down arrows: thrust levers (End = idle, Home = TOGA, hold R at idle = reverse)
- Space or Period: brakes, P: parking brake, [ / ]: flaps, G: gear, /: speedbrake (Shift+/ arms ground spoilers)
- Z: autopilot on/off, Shift+Z: autothrust
- Joystick / HOTAS: Esc menu or main menu > Joystick setup (assign axes and buttons by moving / pressing them)
- T: ATC, Y: ground services, B: watch AI traffic, C or 1-5: views, K: doors, H: help
