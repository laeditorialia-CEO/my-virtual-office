"""Conservative multi-timeframe gate for Phemex Futures signals."""
from math import isfinite

def _ema(values, period):
    if len(values) < period:
        return None
    alpha = 2.0 / (period + 1.0)
    value = float(values[0])
    for item in values[1:]:
        value = float(item) * alpha + value * (1.0 - alpha)
    return value

def _frame_context(bars):
    if len(bars) < 60:
        return {"direction": None, "reason": "histórico insuficiente"}
    closed = bars[:-1] if bars[-1].get("close_time", 0) >= __import__("time").time()*1000 else bars
    if len(closed) < 60:
        return {"direction": None, "reason": "histórico insuficiente"}
    last = closed[-1]
    prior = closed[-21:-1]
    if len(prior) < 20:
        return {"direction": None, "reason": "estructura insuficiente"}
    high = max(float(x["h"]) for x in prior)
    low = min(float(x["l"]) for x in prior)
    close = float(last["c"])
    bullish_sweep = float(last["l"]) < low and close > low and close > float(last["o"])
    bearish_sweep = float(last["h"]) > high and close < high and close < float(last["o"])
    bullish_bos = close > high
    bearish_bos = close < low
    closes = [float(x["c"]) for x in closed[-100:]]
    e20, e50 = _ema(closes, 20), _ema(closes, 50)
    ema_long = e20 is not None and e50 is not None and close > e20 > e50
    ema_short = e20 is not None and e50 is not None and close < e20 < e50
    bullish = bullish_sweep or bullish_bos or ema_long
    bearish = bearish_sweep or bearish_bos or ema_short
    if bullish == bearish:
        return {"direction": None, "reason": "estructura mixta o contradictoria"}
    direction = "LONG" if bullish else "SHORT"
    evidence = "barrido alcista" if bullish_sweep else "BOS alcista" if bullish_bos else "EMA20>EMA50" if ema_long else "barrido bajista" if bearish_sweep else "BOS bajista" if bearish_bos else "EMA20<EMA50"
    return {"direction": direction, "reason": evidence}

def _recent_15m_confirmation(bars, direction):
    if len(bars) < 30:
        return False, "15m: histórico insuficiente"
    closed = bars[:-1] if bars[-1].get("close_time", 0) >= __import__("time").time()*1000 else bars
    for end in range(len(closed)-1, max(19, len(closed)-4), -1):
        last = closed[end]
        prior = closed[end-20:end]
        if len(prior) < 20:
            continue
        high = max(float(x["h"]) for x in prior)
        low = min(float(x["l"]) for x in prior)
        if direction == "LONG":
            if float(last["c"]) > high:
                return True, "15m: BOS alcista"
            if float(last["l"]) < low and float(last["c"]) > low and float(last["c"]) > float(last["o"]):
                return True, "15m: barrido de mínimos y recuperación"
        else:
            if float(last["c"]) < low:
                return True, "15m: BOS bajista"
            if float(last["h"]) > high and float(last["c"]) < high and float(last["c"]) < float(last["o"]):
                return True, "15m: barrido de máximos y rechazo"
    return False, "15m: sin BOS ni barrido confirmado reciente"

def evaluate_mtf_gate(bars_by_tf, direction):
    """Require aligned 4H/1H context, 15m BOS/liquidity confirmation and execution timeframe."""
    if direction not in ("LONG", "SHORT"):
        return {"passed": False, "reason": "dirección de ejecución no válida"}
    context = {}
    for tf in ("4h", "1h"):
        context[tf] = _frame_context(bars_by_tf.get(tf, []))
        if context[tf]["direction"] != direction:
            return {"passed": False, "reason": tf + ": contexto no alineado (" + str(context[tf]["direction"] or "sin sesgo") + ")"}
    confirmed, reason15 = _recent_15m_confirmation(bars_by_tf.get("15m", []), direction)
    if not confirmed:
        return {"passed": False, "reason": reason15}
    return {"passed": True, "direction": direction,
            "context_4h": context["4h"]["reason"], "context_1h": context["1h"]["reason"],
            "confirmation_15m": reason15}
