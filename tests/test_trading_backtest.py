import unittest
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from trading.scanner import simulate_historical_outcome, summarize_backtests


class HistoricalBacktestTests(unittest.TestCase):
    def setUp(self):
        self.long_signal = {
            "side": "LONG",
            "entry_zone": [100.0, 101.0],
            "invalidation": 95.0,
            "target_2r": 111.0,
        }

    def test_long_take_profit_after_entry(self):
        candles = [
            {"l": 100.2, "h": 100.8},
            {"l": 100.1, "h": 112.0},
        ]
        result = simulate_historical_outcome(self.long_signal, candles, 0)
        self.assertEqual(result["outcome"], "won")
        self.assertGreater(result["outcome_r"], 0)

    def test_stop_loss_wins_if_both_levels_hit_same_candle(self):
        candles = [{"l": 94.0, "h": 112.0}]
        result = simulate_historical_outcome(self.long_signal, candles, -1)
        self.assertEqual(result["outcome"], "lost")
        self.assertEqual(result["outcome_r"], -1.0)

    def test_no_entry_touch_is_not_counted(self):
        candles = [{"l": 102.0, "h": 104.0}, {"l": 103.0, "h": 105.0}]
        result = simulate_historical_outcome(self.long_signal, candles, 0)
        self.assertIsNone(result)

    def test_target_touch_on_entry_candle_is_not_credited(self):
        candles = [{"l": 100.0, "h": 112.0}, {"l": 102.0, "h": 108.0}]
        result = simulate_historical_outcome(self.long_signal, candles, -1)
        self.assertIsNone(result)

    def test_backtest_summary_keeps_symbols_separate_and_rejects_bad_rows(self):
        rows = [
            {"asset_class":"crypto","symbol":"BTCUSDT","pattern":"OB","timeframe":"1h","side":"long","outcome":"won","outcome_r":2},
            {"asset_class":"crypto","symbol":"ETHUSDT","pattern":"OB","timeframe":"1h","side":"long","outcome":"lost","outcome_r":-1},
            {"asset_class":"crypto","symbol":"BTCUSDT","pattern":"OB","timeframe":"1h","side":"long","outcome":"lost","outcome_r":1},
            {"asset_class":"crypto","pattern":"OB","timeframe":"1h","side":"long","outcome":"won","outcome_r":2},
        ]
        stats = summarize_backtests(rows)
        self.assertEqual(set(stats), {"crypto|BTCUSDT|OB|1h|long", "crypto|ETHUSDT|OB|1h|long"})
        self.assertEqual(stats["crypto|BTCUSDT|OB|1h|long"]["sample_size"], 1)
        self.assertEqual(stats["crypto|ETHUSDT|OB|1h|long"]["sample_size"], 1)

    def test_target_touch_on_entry_candle_is_not_credited(self):
        candles = [{"l": 100.0, "h": 112.0}, {"l": 102.0, "h": 108.0}]
        result = simulate_historical_outcome(self.long_signal, candles, -1)
        self.assertIsNone(result)

    def test_backtest_summary_keeps_symbols_separate_and_rejects_bad_rows(self):
        rows = [
            {"asset_class":"crypto","symbol":"BTCUSDT","pattern":"OB","timeframe":"1h","side":"long","outcome":"won","outcome_r":2},
            {"asset_class":"crypto","symbol":"ETHUSDT","pattern":"OB","timeframe":"1h","side":"long","outcome":"lost","outcome_r":-1},
            {"asset_class":"crypto","symbol":"BTCUSDT","pattern":"OB","timeframe":"1h","side":"long","outcome":"lost","outcome_r":1},
            {"asset_class":"crypto","pattern":"OB","timeframe":"1h","side":"long","outcome":"won","outcome_r":2},
        ]
        stats = summarize_backtests(rows)
        self.assertEqual(set(stats), {"crypto|BTCUSDT|OB|1h|long", "crypto|ETHUSDT|OB|1h|long"})
        self.assertEqual(stats["crypto|BTCUSDT|OB|1h|long"]["sample_size"], 1)
        self.assertEqual(stats["crypto|ETHUSDT|OB|1h|long"]["sample_size"], 1)

    def test_backtest_summary_uses_completed_samples_only(self):
        stats = summarize_backtests([
            {"asset_class": "crypto", "pattern": "OB + OTE directo", "timeframe": "1h",
             "side": "long", "symbol": "BTCUSDT", "outcome": "won", "outcome_r": 2.0},
            {"asset_class": "crypto", "pattern": "OB + OTE directo", "timeframe": "1h",
             "side": "long", "symbol": "BTCUSDT", "outcome": "lost", "outcome_r": -1.0},
        ])
        item = stats["crypto|BTCUSDT|OB + OTE directo|1h|long"]
        self.assertEqual(item["sample_size"], 2)
        self.assertEqual(item["win_rate"], 50.0)
        self.assertEqual(item["realized_rr"], 2.0)


if __name__ == "__main__":
    unittest.main()
