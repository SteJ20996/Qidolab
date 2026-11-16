# 洛杉磯數位沙盤：資料管線

這些腳本把公開地圖資料轉成 `la-sandbox/data/` 裡的串流資料包。網站本身不需要它們；只有在想更新資料版本或調整範圍時才需要重跑。

## 需求

- Python 3.11+：`duckdb`、`shapely` 2（精細街區需 2.1 以上與 GEOS 3.12 以上）、`numpy`、`scipy`、`pillow`；精細街區另需 `laspy`、`lazrs`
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

`tinw.mjs` 會從自己所在的資料夾載入 `node_modules/delatin`；請在 `$S/node` 內安裝，或把含有 `tinw.mjs` 與 `node_modules` 的資料夾路徑設為 `LA_NODE_DIR`。

## 精細街區（`detail/`）

以光達點雲逐棟重建一個街區。目前只有一區：2403 Pointer Dr 周邊（郵遞地址 Walnut，行政上是洛杉磯郡非建制地區）。額外需要 `laspy` 與 `lazrs`（讀取 LAZ），以及上面步驟產生的 `raw/overture/`、`work/stac_hits.json` 與 `out/data/`。請在 `manifest.py` 之前執行，成果才會一起同步。

```bash
D=$S/detail
python3 $D/detail_fetch.py                 # NAIP 0.3 m 影像（RGB、近紅外）、3DEP 1 m 高程、門牌、光達點雲；只以範圍框查詢
python3 $D/detail_base.py                  # 影像與光達重取樣到同一個本地公尺網格
python3 $D/detail_recon.py                 # 逐棟屋頂重建 → work/detail_recon.pkl
python3 $D/detail_pack.py out/data         # 正射貼圖、地形補丁、樹木、房屋網格 → out/data/detail/
```

| 腳本 | 作用 |
| --- | --- |
| `detail_geo.py` | 影像服務「實際回傳」的範圍。ArcGIS 影像服務會把要求的範圍擴成與輸出尺寸相同的長寬比；`detail_fetch.py` 先以 `f=json` 取回實際範圍並比對，不符即中止 |
| `ept_fetch.py` | 走訪 USGS 公開光達資料集的 Entwine 八叉樹，下載範圍內的節點 |
| `roofs.py` | 屋頂重建：區域成長分割平面 → 吸附到共同斜度與屋身方向 → 以上下包絡求出屋脊／斜脊／天溝 → 在高度不連續處拆成多個量體 → 每個屋面輸出為多邊形，頂點落在平面的精確交線上 |
| `detail_lean.py` | 估計航照的屋頂傾斜位移（把光達屋頂輪廓在影像邊緣圖上滑動）；結果寫死在 `detail_photo.py` 的 `LEAN` |
| `detail_photo.py` | 依屋頂高度把屋頂影像拉回原位、填補被遮住的地面、與底圖做白平衡 |
| `detail_terrain.py` | 1 公尺光達地形，邊緣 6–46 公尺內漸變到沙盤原本的地形，再做自適應三角網 |
| `detail_trees.py` | 由樹冠高度模型找出樹頂與樹冠範圍，依回波的垂直分布分出棕櫚與柱狀樹 |
| `detail_pack.py` | 牆、封簷板、門窗與車庫（`detail_hints.json` 可指定個別房屋的車庫與大門位置）、煙囪、每棟的量測摘要，寫成資料包 |
| `dview.py`、`roof_side.py` | 檢查用：航照／光達並排圖、單棟的側視點雲 |

重建時值得先看的三個數字：光達地面點與 1 公尺高程的差（中位數應在 ±0.1 公尺內，否則是對位錯了）、每棟的平面擬合殘差（約 0.03–0.05 公尺）、`open_frac`（輪廓內其實是空地的比例，偏高代表輪廓與現況不符）。

## 資料來源與授權

| 內容 | 來源 | 授權 |
| --- | --- | --- |
| 建築、道路、水體、土地利用、行政區 | Overture Maps Foundation 2026-10-21.0（含 OpenStreetMap 貢獻者資料） | ODbL 1.0／CDLA-Permissive 2.0，依圖層而定 |
| 高程 | Mapzen／AWS Terrain Tiles（美國境內為 USGS 3DEP） | 公有領域／各來源條款 |
| 航照 | USGS The National Map，USGSImageryOnly（NAIP） | 公有領域 |
| 精細街區的光達點雲與 1 公尺高程 | USGS 3DEP（`USGS_LPC_CA_LosAngeles_2016_LAS_2018`，AWS 公開資料集；3DEPElevation 影像服務） | 公有領域 |
| 精細街區的航照 | USDA NAIP，經 USGS NAIP 影像服務 | 公有領域 |

`la-sandbox/data/` 內的檔案屬於上述資料的衍生作品，散布時須保留「© OpenStreetMap 貢獻者、Overture Maps Foundation」的標示；頁面右下角與「資料來源與限制」對話框已包含。
