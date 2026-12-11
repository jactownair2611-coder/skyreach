# Skyreach Flight Simulator

A browser-based airliner flight simulator built with Three.js. No real airports: 40 fictional airports on a large procedural world. The home continent of Aerisia, a long chain of tropical islands for island hopping, and the tropical continent of Solaria about 270 km across the ocean for trans-ocean flights.

## Run
Serve the folder with any static server and open `index.html`:
```
python3 -m http.server 8123
```

## Features (first version)
- Procedural terrain with mountains, beaches, rivers, lakes, oceans, grass, several tree species, cities with towers and suburban homes (chunked LOD)
- Regional dynamic weather (rain/cloud/clear per region), wind-driven rain streaks, visible lightning channels with scene flashes, volumetric-style clouds with turbulence and reduced visibility inside, richer blue-hour / sunrise / golden-hour / sunset colors, atmospheric haze, day/night lighting, humidity-sensitive wing condensation and load-responsive structural wing flex for the player and nearby AI aircraft
- AI airborne traffic corrects its heading for local crosswind, carries wind into its ground track, and responds to cloud turbulence with small attitude / vertical disturbances; final approach and flare continue crosswind correction
- 59 aircraft types with round fuselages, wingtip devices, spinning fans inside nacelles, opening doors and full lighting:
  - Airbus A319neo, A320ceo, A320neo, A321neo, A220-300, A330-200/-300, A330-900neo, A340-300/-600, A350-900/-1000, A380-800
  - Boeing 717-200, 737-600/-700/-800/-900ER, 737 MAX 8/9 (true-to-scale split scimitar winglets), 757-200/-300, 747-400, 747-8 Intercontinental, 747-8F, 767-300ER/-400ER, 767-300F, 777-200ER/-200LR, 777-300ER, 777F, 787-8/-9/-10
  - McDonnell Douglas MD-82, MD-88, MD-90
  - Embraer ERJ-145, E175, E190-E2, CRJ200/700/900/1000
  - Dash 8-400, ATR 72-600, DHC-6 Twin Otter (fixed gear, wing struts)
  - Business jets: Gulfstream G650ER, Global 7500, Citation Latitude, Learjet 75, Phenom 300E
  - General aviation: Cessna 172S, Cessna 208B Grand Caravan, Cirrus SR22, Piper PA-28 Archer, Beechcraft Baron 58, Pilatus PC-12 (single-engine props, fixed spring gear, wheel pants)
- 50 liveries in several paint styles (classic cheatline, euro white, swoosh, tropical sunset, nose, stripe and private-owner schemes), including island carriers, cargo operators and private / charter jets
- Wing view from a passenger window for every aircraft (key 6, V swaps wings)
- Camera bar: one-click buttons (or keys 1-6) for cockpit, chase, orbit, tower, flyby and wing views
- Move around the cockpit: Shift + arrows (fore/aft, left/right), Shift + PageUp/PageDown (up/down), right-mouse drag, X to reset the seat
- Night lighting: lit runway, taxiway and apron surfaces, high-mast floodlights and illuminated terminals
- Interactive cockpit: PFD/ND/ECAM, FCU with HDG/ALT/SPD/VS, LNAV/VNAV, LOC/GS approach and autoland, fuel pumps, battery, lights; Aircraft Systems 2.0 now assigns fleet-wide system profiles by airframe, engine architecture and pressurization: conventional turbofan pneumatic starts, 787 electric starts/electric packs, propeller-aircraft electric starters, piston-engine bleed isolation, and pressurization logic appropriate to the aircraft category
- Jetbridges with wheels and telescoping tunnels, catering/fuel/baggage/belt loader/GPU/stairs, animated ground crew, pushback tugs
- AI traffic using the same models and ground services, full gate-to-gate cycle: pushback, taxi, takeoff, climb, cruise, descent, pattern / ILS approach, flare, rollout, taxi to the gate, turnaround with ground services, and off again
- Ground operations & ATC 2.0: named taxi-route clearances, explicit hold-short and runway-crossing permissions, stop bars that change with clearance state, FIFO AI departure sequencing, and length-aware ground spacing; ATC 3.0 adds tower arrival sequencing plus radar vectors informed by nearby traffic, phase-aware altitude assignments, and terminal-area speed guidance; radio handoffs now preload the next controller on standby, support cockpit COM swaps, and trigger controller-specific check-ins
- Aircraft- and weather-aware runway selection: headwind / crosswind scoring, runway length and width suitability, traffic conflict checks, parallel-runway arrival distribution, and coordinated runway-in-use reporting through ATIS / ATC
- Expanded airport terminals and apron stands: distinct hub, regional, cargo, island and tropical terminal profiles; visibly separate remote stands with a bus-gate shelter and dedicated cargo aprons/freight terminal connect to taxiway A through separate feeder links; AI uses remote stands for some arrivals, checks aircraft wingspan and reserves super-heavy jetbridge stands for the A380
- Tropical island chain off the east and south coasts: Coral Key (SCKY), Palmera Cay (SPLC), Isla Azul Intl (SAZL), Mango Cay (SMGO) and Hibiscus Harbour (SHBS)
- Mid-ocean islands for hopping across: Brisa Cay (SBRZ), Orchid Atoll (SORC), Seashell Cay (SSHL), Tortuga Key Intl (STRT), Coconut Island (SCOC), Laguna Azul (SLGA), Pina Islet (SPNA) and Kailani (SKAI)
- Solaria, a tropical continent with mountains and rainforest: Solmara Intl hub (SOLM), Puerto Brisa (SPBR), Verdemar (SVRD), Playa Dorada Intl (SPLY), Cascada Field (SCAS) and Selva Verde (SSVA)
- Every airport has full ground service (stairs or jetbridges, fuel, catering, baggage, GPU, pushback)
- ATC with clearance, ground, tower, departure, center and approach, frequency handoffs and AI radio chatter
- City airports: Brightwater Intl (SBWT), Cedar Falls Regional (SCDF), Eastmoor Regional (SEMR) and Westhaven Intl (SWHV) sit inside their cities, San Diego / Chicago Midway style, with downtown off the approach end and building heights limited under the approach and beside the runways
- Cars driving the city streets and highways in the right-hand lane, with headlights and taillights at night
- Graphics presets: Performance (laptops / integrated graphics), Balanced, High and Ultra. The game picks one from your GPU at startup (marked "recommended"), and you can force one with `?gfx=0`-`3` in the URL. Each preset scales shadows, tree and building draw distance, cloud density, airport detail, ground equipment and AI aircraft detail. Dynamic resolution lowers the render resolution automatically when the frame rate drops below about 30 fps and raises it again when there is headroom

## Controls
- W / S: pitch (nose down / nose up)
- A / D: roll (also steers on the ground)
- Q / E or Left / Right arrows: rudder and nose-wheel steering
- Up / Down arrows: thrust levers (End = idle, Home = TOGA, hold R at idle = reverse)
- Space or Period: brakes, P: parking brake, [ / ]: flaps, G: gear, /: speedbrake (Shift+/ arms ground spoilers)
- Z: autopilot on/off, Shift+Z: autothrust
- Joystick / HOTAS: Esc menu or main menu > Joystick setup (assign axes and buttons by moving / pressing them)
- T: ATC, Y: ground services, B: watch AI traffic, C or 1-6: views (6 = wing view), K: doors, H: help
