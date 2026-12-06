# BTCUSDT analog lab v1

Scope: Binance spot BTCUSDT, public completed candles; no order placement.
Use the same forecast and review math in the app and `lab_cli.mjs`.

- One forecast per UTC hourly anchor. 12 completed close shapes on 15m/1h/4h/1d, plus trailing hourly volatility. Search 36 nearest past examples from the public 2018–2025 archive. The archive includes at most one sampled anchor per day; UTC hours rotate. No source chart records, account information or credentials are part of the shipped archive.
- Match standardized log-close paths. Anchor prices and outcomes are immutable once saved. A dashed line is a pointwise median; shaded area is a pointwise 20th–80th percentile, not an interval with validated coverage. Direction abstains below the directional vote and 0.1% median move thresholds.
- After six elapsed hours, the original six exact hourly candles are scored. Chart-based hypotheses identify observed discrepancies rather than attributing news or causes. Direction, path MAE, flat-price baseline and band hits are separate.
- Reviewed independent horizons may supply at most 4 of the 36 examples after 12 closed nonoverlapping records, only if already closed when predicting and equally similar or closer than the original cutoff. This is a feedback cache, not model retraining or a proven improvement.
- The dedicated IndexedDB store retains records independent of the 8-chart limit; full JSON export/import includes this store. On login and successful review/prediction, a recent copy (up to 48) can be stored on a synced BTC spot chart without using a new chart slot. Server confirmation is displayed only after a read-back. No cloud mirror exists if there is no stored BTC spot chart. Backups do not replace the full local ledger. Do not rely on this mechanism as exclusive long-term storage or concurrent cross-client transactions. The app does not run when closed.
- Replay in `lab-v1-replay.json`: 1,460 nonoverlapping 6h horizons in 2025 with only 2018–2024 analogs allowed. Brier score 0.25609 vs 0.24971 base-rate; path MAE 0.57181 vs 0.55878 percentage points for unchanged price. Baseline not beaten. The displayed forecast is research-only.

Rebuild the index with `python fractal-engine/export_lab.py fractal-btc-v1.bin archive2018_2020.npz archive2021_2023.npz archive2024_2025.npz`.
Test `node --test test/fractal_core.test.js`; optional mock-browser integration `python test/fractal_browser.py` with Python Playwright and Chromium installed. To replay against a published-candle fixture, pass JSON with `start`, `end` and `series` by timeframe (bar timestamps are opens in UTC milliseconds) to `node test/fractal_replay.js`.
