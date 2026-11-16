# 洛杉磯數位沙盤：資料管線

這些腳本把公開地圖資料轉成 `la-sandbox/data/` 裡的串流資料包。網站本身不需要它們；只有在想更新資料版本或調整範圍時才需要重跑。

## 需求

- Python 3.11+：`duckdb`、`shapely` 2、`numpy`、`scipy`、`pillow`
- Node.js 20+：`delatin`（地形三角網）
- 約 3 GB 暫存空間。所有腳本都以「目前工作目錄」為暫存區，會建立 `raw/`、`work/`、`out/` 三個資料夾，請在倉庫以外的地方執行。
- 若需透過代理連線，設定 `HTTPS_PROXY` 與 `SSL_CERT_FILE`；DuckDB 擴充套件也可預先下載到 `work/duckext/`。

## 步驟

```bash
S=/path/to/Qidolab/scripts/la-sandbox      # 腳本位置
mkdir -p work raw out/data && npm install delatin

python3 $S/stac_list.py                    # 找出涵蓋範圍的 Overture 檔案 → work/stac_hits.json
python3 $S/extract.py                      # 下載範圍內的建築、道路、水體、行政區等 → raw/overture/
python3 $S/extract_outer.py                # 外圍區域的海岸線
python3 $S/tiles.py dem 13 -118.97 33.56 -117.58 34.40
python3 $S/tiles.py dem 10 -120.6 32.4 -115.9 35.6
python3 $S/tiles.py usgs 13 -118.97 33.56 -117.58 34.40
python3 $S/tiles.py usgs 10 -120.6 32.4 -115.9 35.6

python3 $S/dem.py && python3 $S/img.py     # 重投影到本地公尺座標
python3 $S/terrain1.py                     # 海陸遮罩、海域高程修正
python3 $S/terrain2.py 1.5 24              # 依坡度決定容許誤差（平地 1.5 m、陡坡 24 m）
node $S/node/tinw.mjs tin_inner && node $S/node/tinw.mjs tin_outer
python3 $S/terrain3.py                     # 切成 8×5 區塊 → out/data/terrain.bin
python3 $S/ground.py                       # 航照分塊、法線圖、植被估計
python3 $S/buildings.py                    # 建築分級與分塊
python3 $S/roads.py                        # 道路串接、橋面高度解算
python3 $S/misc.py                         # 泳池、球場、停車場、樹、水體、碼頭、機場、行政區
python3 $S/lights.py                       # 夜間燈光圖、海岸距離
python3 $S/pack.py                         # 4×4 圖塊資料包、天際線、高速公路
python3 $S/places.py                       # 地標（對照圖資驗證座標）、城市、街區
python3 $S/manifest.py /path/to/Qidolab/la-sandbox/data
```

`geo.py` 定義投影原點與範圍，必須與 `la-sandbox/js/config.js` 保持一致。`landmarks_data.py` 是人工整理的地標清單。

## 資料來源與授權

| 內容 | 來源 | 授權 |
| --- | --- | --- |
| 建築、道路、水體、土地利用、行政區 | Overture Maps Foundation 2026-10-21.0（含 OpenStreetMap 貢獻者資料） | ODbL 1.0／CDLA-Permissive 2.0，依圖層而定 |
| 高程 | Mapzen／AWS Terrain Tiles（美國境內為 USGS 3DEP） | 公有領域／各來源條款 |
| 航照 | USGS The National Map，USGSImageryOnly（NAIP） | 公有領域 |

`la-sandbox/data/` 內的檔案屬於上述資料的衍生作品，散布時須保留「© OpenStreetMap 貢獻者、Overture Maps Foundation」的標示；頁面右下角與「資料來源與限制」對話框已包含。
