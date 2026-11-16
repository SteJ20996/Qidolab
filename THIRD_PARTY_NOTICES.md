# Third-party notices and scope

The root [LICENSE](LICENSE) does not relicense third-party materials.

## Direct development dependency

The root package.json declares the following dependency as of 2026-10-18:

| Package | Declared version | Purpose | Upstream license reference |
| --- | --- | --- | --- |
| jsdom | ^26.1.0 | Development / DOM tests | [MIT](https://github.com/jsdom/jsdom/blob/main/LICENSE.txt) |

The license shipped with the actual installed version controls. Transitive dependencies, browser binaries, and other tooling have their own terms. Preserve the license texts, copyright notices, and any required NOTICE files when redistributing their materials; these links do not replace those obligations.

## Los Angeles sand table (`la-sandbox/`)

Bundled libraries (license texts are kept beside the files in `la-sandbox/vendor/`):

| Component | Version | License |
| --- | --- | --- |
| three.js | r170 | [MIT](la-sandbox/vendor/three.LICENSE) |
| earcut | 3.2.4 | [ISC](la-sandbox/vendor/earcut.LICENSE) |

`scripts/la-sandbox/node/tinw.mjs` loads [delatin](https://github.com/mapbox/delatin) (ISC) at build time only; it is not redistributed here. The detail-zone scripts in `scripts/la-sandbox/detail/` use [laspy](https://github.com/laspy/laspy) (BSD-2-Clause) and [lazrs](https://github.com/laz-rs/laz-rs-python) (MIT) at build time only; neither is redistributed.

Generated data in `la-sandbox/data/` is derived from:

| Data | Source | Terms |
| --- | --- | --- |
| Buildings, roads, water, land use, divisions | Overture Maps Foundation release 2026-10-21.0, which includes data © OpenStreetMap contributors | ODbL 1.0 or CDLA-Permissive 2.0, depending on the layer |
| Elevation | Mapzen / AWS Terrain Tiles (USGS 3DEP within the United States) | Public domain for the USGS portion; see the Terrain Tiles attribution list for others |
| Aerial imagery | USGS The National Map, USGSImageryOnly (NAIP) | U.S. public domain |
| Detail zone (`data/detail/`): lidar point cloud and 1 m elevation | USGS 3D Elevation Program, `USGS_LPC_CA_LosAngeles_2016_LAS_2018` and the 3DEPElevation image service | U.S. public domain |
| Detail zone: 0.6 m aerial imagery | USDA NAIP through the USGS NAIP image service | U.S. public domain |
| Detail zone: roof outlines and address points | Overture Maps Foundation (outlines are © OpenStreetMap contributors, from the Los Angeles County building import) | ODbL 1.0 / per-source terms of the Overture addresses theme |

Files derived from ODbL sources remain under the ODbL. The page shows the required attribution in its lower-right corner and in its "資料來源與限制" dialog; keep both when redistributing.

## Review boundary

This is an initial dependency reference, not a complete third-party inventory or a clearance certificate. No existing third-party license or attribution is removed or overridden. Fonts, images, icons, copied snippets, and other assets must retain any applicable upstream terms; do not assume that absence of an attribution establishes ownership.

Questions, teaching text, solutions, educational illustrations, game instructions/copy, and translations are outside this licensing update and await separate provenance review, including when embedded in code. This document makes no originality or non-infringement finding about them.
