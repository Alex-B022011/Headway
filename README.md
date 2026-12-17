# Headway

Every subway, Staten Island Railway, LIRR and Metro-North train in New York, live on one map. No account, no key and no server: the browser reads the MTA's public feeds directly.

**Run it:** `npm install`, then `npm run dev`. **Put it online:** push to GitHub with the Pages workflow. Phones need that https address for location.

## Where train positions come from
- **LIRR and Metro-North** send GPS. Between readings a train is moved along its track toward its next stop.
- **The subway doesn't publish GPS.** Numbered lines and the L report the station ahead and whether the train is under way, close or stopped. Lettered lines report the last station that saw the train, with a time that freezes as it leaves. Headway works out the departure time from that and moves the train along the real track to its predicted arrival. It holds just short of a station until the feed confirms it arrived.
- Trains are drawn at their real length when you zoom in.

## How late a train is
The railroads say. The subway feed doesn't, so each train is matched to its trip in the printed timetable (bundled with the app). Extra or rerouted trains have no match, and say so.

## Trips
Planned on the trains running now, so delays and skipped stops are already counted. Trains more than about half an hour off come from the timetable and are labeled.

## Code
| Folder | What's there |
|---|---|
| `src/core` | Feeds, train positions, timetable, alerts, trip planner. No UI |
| `src/map` | The map |
| `src/ui` | Screens |
| `scripts` | Data builders |

`npm test` runs the checks. `LIVE=1 npx vitest run tests/live.test.ts --silent=false` compares against the MTA's feeds right now.

## Updating the data
`npm run data` pulls the current stations, tracks and timetable. The bundled timetable ends in May 2027; after that, lateness and later trains stop until it's refreshed. Delete `.data-cache` first.

Data: MTA, © OpenStreetMap contributors, NYC Planning address search. Street tiles: OpenFreeMap. Not affiliated with the MTA.
