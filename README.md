# Qidolab 1.1 — production source

Target domain: https://qidolab.com/

中文版上线教程：[Qidolab 上线步骤](DEPLOYMENT.zh-CN.md)。

This repository contains the complete static site: 18 original puzzles, optional extra steps, extreme challenges and English, Simplified Chinese, Taiwan Traditional Chinese and Spanish interfaces. All runtime scripts, styles and logos use local relative paths. No installation or compilation is needed. The entry point is `index.html` at the repository root.

The warm-cream theme uses warm charcoal, fresh emerald panels, mint controls and muted apricot on desktop (980px and wider). Narrow screens retain cream, midnight blue and lake blue. The earlier appearance comparison preview is archived in the original repository's history; its controls are not loaded by this production page.

## Cloudflare Workers deployment from GitHub

The current "Set up your application" dashboard screen creates a Worker. This repository includes `wrangler.jsonc` to serve the root directory as static assets and `.assetsignore` to exclude deployment tooling, documentation and the Worker source from public assets. Pages are served as static assets before any Worker code runs; the Worker script in `worker/` only answers `/api/` for the optional accounts below, and refuses every request until a D1 database is bound.

Use these settings for that screen:

| Setting | Value |
| --- | --- |
| Repository | `SteJ20996/Qidolab` |
| Project name | `qidolab` (lowercase; matches `wrangler.jsonc`) |
| Production branch | `main` |
| Build command | Leave empty |
| Deploy command | `npx wrangler deploy` |
| Preview command | `npx wrangler preview` (keep the current dashboard default) |
| Enable Preview builds | On |
| Protect with Cloudflare Access | Off |
| Advanced settings → Path | `/` (repository root) |
| API token | Create new token |
| API token name | `qidolab-deploy` |
| Variables | Leave empty |

After deployment succeeds, test the provided `.workers.dev` address. Add `qidolab.com` from the Worker's **Settings > Domains & Routes > Add > Custom Domain**. Cloudflare manages the DNS record and certificate. Follow the Chinese guide for the detailed steps.

Updates to the linked `main` branch deploy automatically. `_headers` retains the site's cache and ES-module response headers.

Workers references:

- https://developers.cloudflare.com/workers/static-assets/
- https://developers.cloudflare.com/workers/static-assets/binding/
- https://developers.cloudflare.com/workers/ci-cd/builds/configuration/
- https://developers.cloudflare.com/workers/configuration/routing/custom-domains/

## Alternative: Cloudflare Pages

Create a new Pages project with Git integration. Use these settings:

| Setting | Value |
| --- | --- |
| Repository | `SteJ20996/Qidolab` |
| Production branch | `main` |
| Framework preset | `None` |
| Root directory | Leave empty (repository root) |
| Build command | `exit 0` |
| Build output directory | `.` |

Create the Pages project from Cloudflare's account-level Workers & Pages area. A domain's Overview page has different navigation, so return to the account level first when needed. Select Pages and Git integration, authorize access to `SteJ20996/Qidolab`, and use the settings above.

After the first deployment succeeds, test the provided `.pages.dev` address. Then open the project's **Custom domains**, add `qidolab.com`, and follow Cloudflare's DNS setup. The domain is registered with Cloudflare. Wait until the custom domain and HTTPS are active before announcing the domain.

GitHub updates to this repository's `main` branch can then deploy through the linked Pages project. `_headers` gives ES modules a JavaScript content type and makes browsers revalidate updated files. No environment variables are needed.

Official references:

- https://developers.cloudflare.com/pages/framework-guides/deploy-anything/
- https://developers.cloudflare.com/pages/configuration/build-configuration/
- https://developers.cloudflare.com/pages/configuration/custom-domains/

## Qidoball · Echo Court

Play the entertainment game at https://qidolab.com/qidoball/ once this revision is deployed. It includes endless solo play, same-side cooperation, wall practice and local two-player duels, with English, Simplified Chinese and Taiwan Traditional Chinese interfaces.

The five files in `qidoball/` are self-contained static assets. Visitors need no account; scripts, styles, icons and sound use no external runtime service, CDN or remote font. The game uses the same existing Cloudflare deployment as Qidolab. Regional and institutional firewall access still depends on the visitor's network.

This release copies the reviewed Echo Court source at commit `3989645d28ea499180ccbda7687d27245526089c`, including the compact racket and reachable back-court baseline. Later game updates should replace the five files together to keep the rendering and physics versions aligned.

## Don't Land Butt-First · 別讓屁股先著地

A first-person, low-altitude gliding game set in a Sequoia / Kings Canyon style landscape, at https://qidolab.com/glide/ once this revision is deployed. The pilot launches from a peak, follows a granite canyon through giant sequoia forest and must land slowly, flat and level inside a gold ring on the valley floor. There are eight levels in two chapters. Chapter 1, the canyon, has five levels unlocked one at a time: longer courses (550 m to 1900 m), higher launches, smaller rings and denser forest, with a canyon crosswind and gusts in the later part of levels 4 and 5. Chapter 2, the high valley (levels 6 to 8, 1300 m to 1900 m), opens once level 3 is landed and its levels then open one after another. A flight lesson, always open, comes before them. A second mode, the current, is three swims under the sea with a time limit; it has its own part of the level list.

- **Controls.** Keyboard: arrow keys or WASD (left/right turn, up/down lower or raise the nose), Space brakes, Enter or F drops a supply pack, P or Esc pauses, R restarts. Touch: left, right, brake and drop buttons, or drag sideways anywhere on the view. Touch has no nose control; levels are landable with steering and the brake alone. Under the sea, left/right steer, up rises, down dives and Space sprints; on a touch screen there are rise, dive and sprint buttons, and a drag on the view steers and changes depth.
- **Flight lesson.** A calm, open valley (900 m, an 80 m ring, no trees in the middle of the floor) with a prompt at the bottom of the screen that moves on once the player has done what it asks: turn left, turn right, lower and raise the nose (keyboards only; touch screens have no nose control), brake until the speed bar is green, let go. While the glider carries on, it points out the instruments, the gold marker and near misses, then coaches the approach: which way to turn, when the glider is too low to make the ring, and when to hold the brake down until touchdown. The control or instrument a step talks about pulses. A player who does nothing is moved on to the approach 340 m from the middle of the ring. The lesson keeps no score and unlocks nothing; finishing it is remembered on this device, and until then a player who has not landed yet sees it marked as the place to start.
- **Ground.** The canyon walls carry buttresses, gullies, ledges and talus. Boulders lie on the talus, the valley floor, the rims and in the creek; fallen sequoias and pines lie in the forest; ferns, shrubs, grass and meadow flowers cover the ground near the camera. The meadow is deep green with a few flowers, combed by the wind and wetter and greener near the water. The creek is narrower than its gravel channel and wanders in it, leaving bars of rounded pebbles in sand on alternate sides; its water is clear over pebbles in the shallows and green in the pools, runs white over riffles, reflects the banks and the sky, and cuts a low earth bank on the outside of its bends. The approach to the ring, the launch and the low parts of the open line are kept clear of boulders and logs, and the bank levelled round the ring is turf.
- **The high valley.** A glacier valley below the snow line, with granite walls streaked with snow, a turquoise creek and a tarn just past the ring. Each launch is too low to reach the ring in a straight glide: the pilot has to find thermals (marked by circling birds and drifting white specks, and by a blue marker on screen), circle in them while the climb gauge reads green and beeps, and leave once high enough. Level 6 has two thermals; level 7 has three and a supply pack to drop on a camp (two tents and a flag, a painted target on the ground) on the way, which carries forward as it falls and scores 400 points at the middle of the target down to 100 at 15 m; level 8 has two thermals, a crosswind and six stone gates over the last stretch of the line, each worth 150 points flown between its towers and under its beam and costing 100 when passed by (the route total never goes below zero). Coming down in the tarn ends the flight.
- **The current.** Three swims along a channel between reefs: 230 m in 150 s, 290 m in 190 s and 350 m in 212 s. The first is always open and each opens the next. The swimmer always swims forward (2.4 m/s); the player steers, rises and dives, and can sprint (4 m/s) on stamina that lasts about 7 s and takes about 13 s to come back. The controls are blunt on purpose: a turn comes on over a moment (up to 57° a second) and stops as soon as the key is let go, so a tap is a correction of a degree or two; the nose eases to the angle asked for (up to 42°) without passing it and comes level by itself; and a drag on a touch screen has a small dead zone, takes 180 px for full steering (finer near the middle) and 150 px for full rise or dive. The swim ends when the swimmer is over the gold ring on the seabed, at any depth, or when the time runs out. The main stream runs against the swimmer. It is faster where the channel narrows and much weaker within a few metres of the seabed and the reef, so the depth and the line matter more than speed: swum up the middle at an even pace, no swim can be finished in time. The second and third swims add cross-currents, an eddy, water that rises or sinks, and (in the third) a swell that reverses every few seconds. A kelp stand slows a swimmer who goes through it, and not one who goes round or over; rocks and the reef block (a rock stops the swimmer at the shape it is drawn in, a boulder as an egg and a stack as a column with a dome on it, so the view never goes through the stone); a jellyfish sting numbs the swimmer for 2.6 s. The water can be read: specks drift with it, kelp blades trail down it, sand streams across the seabed where it runs hard, and schools of fish hold their place only where it is slack (they scatter from a swimmer and close up again). The instruments show the time left, depth, headway, stamina, the current here with an arrow, and the distance to the ring, with a bar under it for the way made good and a tick on the bar for the clock, so a bar ahead of its tick is a swim that is in time. In the last ten seconds the edge of the mask beats with the clock. A swim scores 500 for reaching the ring, 12 for each second left and 150 for no sting, with stars for the time in hand. The ghost does not swim.
- **Ghost.** Each level keeps the player's best landed flight on this device and flies it again as a see-through glider with a glow, from the same launch at the same time. The ghost button on the menu and the pause screen turns it off. A flight is kept as 8 samples a second of position and attitude, as base-36 deltas (about 26 KB for a four-minute flight).
- **Rules.** Flying too fast, sinking too fast, turning too hard or flying too slowly each end in a short loss of control. Trees, boulders, fallen logs, slopes, landing in the creek and heavy landings end the flight (the gravel bars beside the water are dry ground), and the result names the reason with the flight's figures. A landing counts at no more than 40 km/h over the ground, 3 m/s of sink, a 20° approach and 26° of bank, inside the ring. The stall warning starts 10% above the stall, so a straight glide with the brake held down, the way to land, does not set it off; braking in a turn or with the nose up does. Passing within 6 m of a trunk or crown scores a near miss, worth more the closer it is; a landing is scored on height in hand, speed control and near misses.
- **Sound.** Web Audio wind, creek and impact sounds, a variometer beep that rises with the climb and short chimes for a pack or gate are synthesized in the browser and start only after the first tap or key press. Under the sea the same noise is filtered low, with kicks, bubbles, a crackle for a sting and a tick for each of the last ten seconds. There is no speech, music or recorded audio.

The fifteen files in `glide/` are static assets that use only the site's shared language and footer helpers: WebGL 2 with no library, no external runtime service, CDN or remote font, and nothing is sent anywhere. Terrain, trees and light are generated on the device from fixed seeds, so each level is the same canyon, and each swim the same sea, for everyone. Unlocked levels, best scores and the sound and ghost settings stay in this browser (`localStorage` key `qidolab-glide-v1`), and the ghost flights in `qidolab-glide-ghost-v1`. The interface has the site's four languages and follows the shared rule: `?lang=` first, then the language saved for the site, then English.

`glide/engine.mjs` (world generation, flight model, thermals, supply packs, stone gates, collisions, scoring), `glide/pilot.mjs` (an autopilot that uses only steering, the brake and the drop key, and circles in thermals), `glide/lesson.mjs` (the lesson's steps and approach advice) `glide/ghost.mjs` (recording and replaying a flight) and `glide/sea.mjs` (the seabed, the currents, the swim, its scoring and a pilot for it) have no DOM or WebGL dependency; `glide/searender.mjs` and `glide/seashaders.mjs` draw the sea into the same WebGL context. `npm test` builds all eight levels, checks each chapter against the level table, lands each one with the autopilot (in the high valley, using every thermal, dropping the pack and flying every gate), checks that a straight glide without circling falls short of each high-valley ring, that the pack lands where its predicted fall says and scores by distance, that gates count and cost points as described, that each gate tower stands on the ground and reaches its beam, that the tarn is level and ends a flight, and that a recorded ghost replays within 0.3 m, checks that boulders, logs and plants sit on the ground and keep clear of the launch, the ring and the open line, checks that the creek's water stays inside its gravel channel, that a landing counts as in the water only where water is drawn and that no plant grows in it, flies a scripted student through the lesson on a keyboard and on a touch screen (and one who does nothing, and one who reads slowly), checks the approach advice, and covers boulder and log collisions, the loss-of-control cases, landing verdicts, near-miss scoring, wind, copy completeness in four languages and the rule that no sound exists before a user gesture. For the sea (`tests/glide-sea.test.mjs`) it builds the three swims and checks that each channel is under water from the start to the ring, closed in by reef and has a lane clear of kelp and rock; that the stream runs against the swimmer, faster in mid-water and in the narrows and weaker by the seabed and the reef; that cross-currents, eddies, rising water and the swell do what the level table says; that kelp, jellyfish, rock, the seabed and the surface act as described; that a rock is kept out of as a column below its widest part and a dome above, that the picture is given the same shape less a skin wider than the nearest thing it can show, and that a swimmer along the seabed is stopped short of a stack's foot; that every school of fish is in slack water, clear of the seabed and of rock; sprint and stamina; that a tap of the steering turns less than a turn that snapped on would, that a turn stops when the key is let go and that the nose neither passes its angle nor starts abruptly; scoring and stars; and that a pilot reaches every ring with three stars, a less energetic one with two, and neither a swimmer who goes up the middle at an even pace nor one who does nothing arrives in time. Rendering, frame rate on real GPUs, sound on real devices and how hard the levels and the swims feel to a person are not covered by these checks and need a look on the deployed preview. The time limits in particular were set from the pilot's swims, not from people's.

Preview aids: `?unlock=all` (or `#unlock-all`) opens every level without changing saved progress, `?q=0.5` fixes the render scale (0.25 to 1) instead of adapting it to the frame rate, and `?debug=1` exposes the game state as `window.__glide`.

## Local preview

From the repository root, run `python3 -m http.server 8080` and open http://localhost:8080/. Use an HTTP server because browsers load the game's ES modules through HTTP.

## Languages

First-time visitors start in English. The language menu includes English, 简体中文, 繁體中文 (`zh-TW`, Taiwan usage), and Español. A valid saved preference remains in use on return visits. Taiwan copy is stored locally in `zh-tw-copy.mjs`, prepared offline from authored text using OpenCC with interface/math terminology edits. The game never loads a conversion library or translation service from a CDN.

### Regression checks

Run `npm ci --ignore-scripts` and `npm test` with Node.js 24. The test-only jsdom dependency is not loaded by the site or published as a static asset. Checks cover nonempty regional copy and placeholders, all 18 original activities in all four languages, moves and undo/reset, and the 18 extra steps and extreme challenges. Language changes must preserve game saves, predictions, reviews and answer drafts; invalid answers and viewing solutions must not award crowns. GitHub Actions runs these checks for pull requests and main.

These are application DOM tests, not pixel/layout or real-device browser certification. Inspect the deployed preview for visual layout and native controls.

## Progress and achievements

Progress is stored in this browser for this origin. Progress saved on an earlier stephenjia.com preview does not automatically transfer to qidolab.com. Players who choose an optional account also keep these marks with the account (see below).

- A check marks an original puzzle as solved; a star marks its optional extra step.
- Solving an extreme challenge earns a crown. It can be attempted before the extra step.
- Viewing its answer keeps the crown hollow. Answer exposure alone does not solve the extreme.
- A title and its marks turn gold when all three challenges are solved.
- Solving all 18 original puzzles turns the Quidence bridge gold. Its cosmetic handoff does not mark other puzzles as solved.

Question data, solvers and storage-key formats are retained from the reviewed game. Browser visual QA and mainland-China access testing still require real devices/networks.

## Optional accounts (progress on several devices)

Guest play is unchanged and sends nothing. Players aged 14 and over may create an account with an email address and password; their completion marks (solved, stars, crowns, viewed answers, solved numbered rounds and classics) then follow them to other devices. Moves in progress, notes and preferences stay in each browser. Sign-up asks the birth month and year first, neutrally, and stores neither. Sign-up, sign-in and password-reset forms use Cloudflare Turnstile and attempt limits. Passwords are stored only as PBKDF2 hashes; the admin page (behind Cloudflare Access) can look up one account by exact email, issue a one-time reset link, turn an account off or delete it, and logs every action.

Accounts stay off (`account-config.mjs`) until the Cloudflare steps in [docs/accounts-setup.md](docs/accounts-setup.md) are done. The Worker (`worker/`), its D1 schema (`worker/migrations/`) and the shared rules (`account-shared.mjs`) are covered by `npm test`, which runs the Worker against Node's built-in SQLite.

## Source provenance

The initial standalone source is copied from the `qidolab/` directory of `SteJ20996/SteJ20996.github.io` at commit `39aa0958696cc9ad93eca41487cebac41afca184`. Runtime files are preserved byte for byte; this README is updated for root-level deployment. The historical source is available at https://github.com/SteJ20996/SteJ20996.github.io/tree/39aa0958696cc9ad93eca41487cebac41afca184/qidolab/.

Qidolab source and deployment documentation now live exclusively in this standalone repository. The `qidolab/` and `qidolab-preview/` copies have been removed from the personal-site repository's current branch, and their former stephenjia.com preview addresses are retired. Publish this repository through Cloudflare using the matching Workers or Pages settings above.

## Just One More / ¡Una más! / 数字不打烊

The collection names are **Think Again! / Dale una vuelta / 十八般脑洞** (the original 18) and **Just One More / ¡Una más! / 数字不打烊** (repeatable puzzles). Qidolab remains the umbrella brand.

The `/2/` path is retained for existing links and browser progress. This collection now contains eight playable games in four languages, with a shared eight-game menu and independent first-visit animated walkthroughs. Make 24 and number-code deduction each have ten starter rounds and free play with fresh generated puzzles. Patch the Past and Borrow & Return are available at `/2/experiments/`, each with six fixed rounds, undo, restart and optional hints; they do not yet have endless generation. After You, Mixed Signals, Two-Way Tally and Both Ways are available at `/next/`, each with ten fixed rounds, four-language animated demos, undo and optional hints. These four do not yet have endless generation. Existing `/playtest/` links continue to work. Free 24-point puzzles are checked for exact solvability before display; codes support four or five distinct digits, including a leading zero. Progress is browser-local and separate from the original collection.

Run `npm ci --ignore-scripts` and `npm test` for the original and v2 checks. Serve the repository with any static HTTP server to preview it. Implementation provenance and rights-review limits are documented in `docs/qidolab-2-provenance.md`.

## 2026-10-14 · Reviewed improvements

See [the corrected review implementation](docs/external-review-2026-10-14.md) for scope and remaining conditions. Public collections have shareable language URLs, the homepage has an English fallback before JavaScript, Traditional copy loads on demand, and all game entries link to [privacy and local progress](privacy/). Run `npm run build:metadata` after metadata changes and `npm run build:headers` after changing an inline script/importmap, then `npm test`.

## Licensing and rights / 版权与授权

This project is not offered under an open-source license. See [LICENSE](LICENSE) for the scoped proprietary notice covering implementation code and brand artwork only to the extent owned by Yizhen Jia. Ordinary use of the official website remains permitted as described there.

Questions, teaching text, solutions, educational illustrations, game instructions/copy, and translations are excluded from this notice pending separate provenance review, including when embedded in code. Their exclusion is not a reuse license or an originality claim. Third-party terms, valid prior grants, GitHub platform rights, and applicable legal exceptions remain unchanged; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

本次声明仅涵盖 Yizhen Jia 拥有相应权利的程序实现及品牌素材，保留相关权利；题目、教学文字、解答、教学插图、游戏说明及文案、翻译暂不纳入，待另行核查。排除不代表允许转载，也不代表已经确认原创。第三方授权及已有合法授权不受影响，网站正常使用不变。

Permission requests / 授权联系：hello@quidence.com
