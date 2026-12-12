import unittest
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from trading.scanner import simulate_historical_outcome, summarize_backtests, aggregate_strategy_stats, scan_cycle_is_complete
from trading.mtf_gate import evaluate_mtf_gate


class ScanCycleCompletionTests(unittest.TestCase):
    def test_cycle_does_not_close_when_any_contract_is_incomplete(self):
        self.assertFalse(scan_cycle_is_complete(141, 0, 140))

    def test_cycle_closes_only_after_full_contract_coverage(self):
        self.assertTrue(scan_cycle_is_complete(141, 0, 141))

    def test_cycle_does_not_close_before_cursor_wraps(self):
        self.assertFalse(scan_cycle_is_complete(141, 15, 141))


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
        self.assertIn("crypto|BTCUSDT|OB|1h|long", stats)
        self.assertIn("crypto|ETHUSDT|OB|1h|long", stats)
        aggregated = aggregate_strategy_stats(stats)
        self.assertIn("strategy|OB|1h|long", aggregated)
        self.assertEqual(stats["crypto|BTCUSDT|OB|1h|long"]["sample_size"], 1)
        self.assertEqual(stats["crypto|ETHUSDT|OB|1h|long"]["sample_size"], 1)
        self.assertEqual(aggregated["strategy|OB|1h|long"]["sample_size"], 2)

    def test_strategy_stats_aggregate_across_contracts(self):
        per_symbol = {
            "crypto|BTCUSDT|OB|1h|long": {"sample_size": 20, "wins": 12, "losses": 8, "sum_win_r": 6.0, "sum_loss_r": 2.0},
            "crypto|ETHUSDT|OB|1h|long": {"sample_size": 15, "wins": 6, "losses": 9, "sum_win_r": 6.0, "sum_loss_r": 4.5},
        }
        grouped = aggregate_strategy_stats(per_symbol)["strategy|OB|1h|long"]
        self.assertEqual(grouped["sample_size"], 35)
        self.assertEqual(grouped["wins"], 18)
        self.assertEqual(grouped["losses"], 17)
        self.assertEqual(grouped["contracts_contributing"], 2)

    def test_strategy_aggregation_uses_exact_r_sums_not_rounded_averages(self):
        per_symbol = {
            "crypto|BTCUSDT|OB|5m|long": {"sample_size": 2, "wins": 1, "losses": 1,
                "sum_win_r": 1.234567891, "sum_loss_r": 1.0},
            "crypto|ETHUSDT|OB|5m|long": {"sample_size": 2, "wins": 1, "losses": 1,
                "sum_win_r": 2.0, "sum_loss_r": 1.0},
        }
        grouped = aggregate_strategy_stats(per_symbol)["strategy|OB|5m|long"]
        self.assertAlmostEqual(grouped["average_r"], (1.234567891 + 2.0 - 2.0) / 4, places=6)
        self.assertAlmostEqual(grouped["realized_rr"], (1.234567891 + 2.0) / 2, places=6)
        self.assertEqual(grouped["contracts_contributing"], 2)

    def test_legacy_rounded_stats_are_not_used_for_new_aggregates(self):
        legacy = {"crypto|BTCUSDT|OB|5m|long": {
            "sample_size": 40, "wins": 25, "losses": 15,
            "average_r": 0.2, "realized_rr": 2.0
        }}
        self.assertEqual(aggregate_strategy_stats(legacy), {})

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


class MultiTimeframeGateTests(unittest.TestCase):
    def make_bars(self, count, base, drift, interval_ms):
        rows=[]
        for i in range(count):
            close=base+i*drift
            rows.append({"t":i*interval_ms,"o":close-drift*.4,"h":close+abs(drift)*.5+0.01,"l":close-abs(drift)*.5-0.01,"c":close,"close_time":i*interval_ms+interval_ms-1})
        return rows

    def test_gate_blocks_missing_or_misaligned_context(self):
        bars={"4h":self.make_bars(80,100,1,14400000),"1h":self.make_bars(80,100,-1,3600000),"15m":self.make_bars(80,100,1,900000)}
        self.assertFalse(evaluate_mtf_gate(bars,"LONG")["passed"])

    def test_gate_passes_aligned_context_and_15m_bos(self):
        bars={"4h":self.make_bars(80,100,1,14400000),"1h":self.make_bars(80,100,1,3600000),"15m":self.make_bars(80,100,1,900000)}
        result=evaluate_mtf_gate(bars,"LONG")
        self.assertTrue(result["passed"])
        self.assertIn("BOS alcista",result["confirmation_15m"])

    def test_gate_rejects_invalid_execution_direction(self):
        self.assertFalse(evaluate_mtf_gate({},"FLAT")["passed"])


if __name__ == "__main__":
    unittest.main()
