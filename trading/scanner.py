#!/usr/bin/env python3
"""OB/OTE scanner exclusively for all active Phemex perpetual futures."""
import json, os, time, urllib.request, urllib.parse
from datetime import datetime, timezone
from math import isfinite
try:
    from trading.mtf_gate import evaluate_mtf_gate
except ModuleNotFoundError:
    from mtf_gate import evaluate_mtf_gate
PHEMEX_BASE="https://api.phemex.com"
PHEMEX_FRAMES=("4h","1h","15m","5m","1m","1d","1w")
PHEMEX_RES={"1m":60,"5m":300,"15m":900,"1h":3600,"4h":14400,"1d":86400,"1w":604800}
PHEMEX_KLINE_LIMIT=500
TF_MS={"1m":60_000,"5m":300_000,"15m":900_000,"1h":3_600_000,"4h":14_400_000,"1d":86_400_000,"1w":604_800_000}
REPLAY_WINDOW_MS=20*60_000
MAX_SIGNAL_AGE_MS=30*60_000
UA={"User-Agent":"Mozilla/5.0 MyVirtualOffice-TradingScanner/1.0"}

def scan_cycle_is_complete(total, next_cursor, completed_count):
    """A scan cycle is complete only after every listed perpetual was validated."""
    return bool(total and next_cursor == 0 and completed_count == total)
def phemex_get(path, params=None):
    url=PHEMEX_BASE+path+("?"+urllib.parse.urlencode(params) if params else "")
    req=urllib.request.Request(url,headers=UA)
    with urllib.request.urlopen(req,timeout=10) as res:
        return json.loads(res.read().decode())

def phemex_bars(symbol, tf):
    response=phemex_get("/exchange/public/md/v2/kline/last",{
        "symbol":symbol,"resolution":PHEMEX_RES[tf],"limit":PHEMEX_KLINE_LIMIT
    })
    if response.get("code")!=0:
        raise RuntimeError("Phemex kline API: "+str(response.get("msg","unknown error")))
    rows=response.get("data",{}).get("rows",[])
    data=[]
    for row in rows:
        start=int(row[0])*1000
        interval=int(row[1])*1000
        data.append({"t":start,"o":float(row[3]),"h":float(row[4]),"l":float(row[5]),
                     "c":float(row[6]),"v":float(row[7]),"close_time":start+interval-1})
    now_ms=int(time.time()*1000)
    return sorted((x for x in data if x["close_time"] < now_ms),key=lambda x:x["t"])
def phemex_universe():
    response=phemex_get("/public/products")
    products=response.get("data",{}).get("perpProductsV2",[])
    eligible=[]
    for product in products:
        symbol=str(product.get("symbol","")).strip()
        status=product.get("status","Listed")
        if symbol and status in ("Listed","Trading","Normal",""):
            eligible.append(symbol)
    return sorted(set(eligible))

def overlap(a,b):
    return max(a[0],b[0]) <= min(a[1],b[1])

def detect(symbol, tf, data, historical=False):
    if len(data)<70: return []
    last=data[-1]; prev=data[-2]; prior=data[-61:-2]
    # Reprocess recent closed candles across scheduled runs; reject signals older than the replay window.
    now=int(time.time()*1000)
    if not historical and now-last["close_time"] > max(MAX_SIGNAL_AGE_MS, int(TF_MS[tf]*1.5)): return []
    hi=max(x["h"] for x in prior); lo=min(x["l"] for x in prior)
    found=[]
    # Bullish and bearish OBs: last opposite candle before a close-through displacement.
    bull_ob=None; bear_ob=None
    for i in range(len(data)-5,max(2,len(data)-36),-1):
        candle=data[i]
        after=data[i+1:min(i+5,len(data))]
        if candle["c"]<candle["o"] and after and max(x["c"] for x in after)>candle["h"] and max(x["c"] for x in after)>max(x["h"] for x in data[max(0,i-5):i] or [candle]):
            bull_ob=(candle["l"],candle["o"]); break
    for i in range(len(data)-5,max(2,len(data)-36),-1):
        candle=data[i]
        after=data[i+1:min(i+5,len(data))]
        if candle["c"]>candle["o"] and after and min(x["c"] for x in after)<candle["l"] and min(x["c"] for x in after)<min(x["l"] for x in data[max(0,i-5):i] or [candle]):
            bear_ob=(candle["o"],candle["h"]); break
    # Current dealing range; retracement bands are calculated independently for each direction.
    swing_hi=max(x["h"] for x in data[-61:-1]); swing_lo=min(x["l"] for x in data[-61:-1]); span=swing_hi-swing_lo
    if span<=0:return []
    ote_long=(swing_hi-span*.705,swing_hi-span*.62)
    ote_short=(swing_lo+span*.62,swing_lo+span*.705)
    # Rejection means wick into the zone and close back out in the intended direction.
    def bull_reject(z):
        return last["l"]<=z[1] and last["c"]>last["o"] and last["c"]>=z[0] and (last["c"]-last["l"])>=max((last["h"]-last["l"])*.55,1e-12)
    def bear_reject(z):
        return last["h"]>=z[0] and last["c"]<last["o"] and last["c"]<=z[1] and (last["h"]-last["c"])>=max((last["h"]-last["l"])*.55,1e-12)
    # Pattern A: direct confluence of the directional OB and OTE zones.
    if bull_ob and overlap(bull_ob,ote_long) and bull_reject((max(bull_ob[0],ote_long[0]),min(bull_ob[1],ote_long[1]))):
        z=(max(bull_ob[0],ote_long[0]),min(bull_ob[1],ote_long[1]))
        stop=min(bull_ob[0],last["l"]); risk=last["c"]-stop
        if risk>0: found.append(make(symbol,tf,"LONG","OB + OTE directo",last,z,stop,last["c"]+risk*2, "long",bull_ob,ote_long,data[-60:]))
    if bear_ob and overlap(bear_ob,ote_short) and bear_reject((max(bear_ob[0],ote_short[0]),min(bear_ob[1],ote_short[1]))):
        z=(max(bear_ob[0],ote_short[0]),min(bear_ob[1],ote_short[1]))
        stop=max(bear_ob[1],last["h"]); risk=stop-last["c"]
        if risk>0: found.append(make(symbol,tf,"SHORT","OB + OTE directo",last,z,stop,last["c"]-risk*2,"short",bear_ob,ote_short,data[-60:]))
    # Pattern B: confirm a prior break, then wait for a later retest into
    # the new impulse's own OB + OTE overlap.
    if bear_ob:
        broken=next((i for i in range(len(data)-9,len(data)-2) if i>0 and data[i]["c"]>bear_ob[1] and data[i-1]["c"]<=bear_ob[1]),None)
        if broken is not None:
            impulse=data[broken+1:-1]
            opposite=[x for x in impulse if x["c"]<x["o"]]
            if impulse and opposite:
                impulse_low=min(x["l"] for x in data[broken+1:-1])
                impulse_high=max(x["h"] for x in data[broken+1:-1])
                move=impulse_high-impulse_low
                retest_ob=(opposite[-1]["l"],opposite[-1]["o"])
                ote=(impulse_high-move*.705,impulse_high-move*.62)
                zone=(max(retest_ob[0],ote[0]),min(retest_ob[1],ote[1]))
                if move>0 and zone[0]<=zone[1] and bull_reject(zone):
                    stop=min(zone[0],last["l"]); risk=last["c"]-stop
                    if risk>0: found.append(make(symbol,tf,"LONG","Ruptura OB menor + retesteo OB/OTE",last,zone,stop,last["c"]+risk*2,"long",retest_ob,ote,data[-60:]))
    if bull_ob:
        broken=next((i for i in range(len(data)-9,len(data)-2) if i>0 and data[i]["c"]<bull_ob[0] and data[i-1]["c"]>=bull_ob[0]),None)
        if broken is not None:
            impulse=data[broken+1:-1]
            opposite=[x for x in impulse if x["c"]>x["o"]]
            if impulse and opposite:
                impulse_high=max(x["h"] for x in data[broken+1:-1])
                impulse_low=min(x["l"] for x in data[broken+1:-1])
                move=impulse_high-impulse_low
                retest_ob=(opposite[-1]["o"],opposite[-1]["h"])
                ote=(impulse_low+move*.62,impulse_low+move*.705)
                zone=(max(retest_ob[0],ote[0]),min(retest_ob[1],ote[1]))
                if move>0 and zone[0]<=zone[1] and bear_reject(zone):
                    stop=max(zone[1],last["h"]); risk=stop-last["c"]
                    if risk>0: found.append(make(symbol,tf,"SHORT","Ruptura OB menor + retesteo OB/OTE",last,zone,stop,last["c"]-risk*2,"short",retest_ob,ote,data[-60:]))
    return found


def simulate_historical_outcome(signal, data, signal_index, max_holding_bars=100):
    zone=signal.get("entry_zone") or []
    if len(zone)!=2:return None
    low,high=sorted((float(zone[0]),float(zone[1])))
    entry=(low+high)/2
    stop=float(signal.get("invalidation") or 0)
    target=float(signal.get("target_2r") or 0)
    risk=abs(entry-stop)
    if risk<=0 or not target:return None
    long=str(signal.get("side","")).upper()=="LONG"
    entered=False
    last_index=min(len(data),signal_index+1+max_holding_bars)
    for j in range(max(0,signal_index),last_index):
        bar=data[j]
        entry_bar=False
        if not entered:
            if float(bar["l"])<=high and float(bar["h"])>=low:
                entered=True
                entry_bar=True
            else:
                continue
        stop_hit=float(bar["l"])<=stop if long else float(bar["h"])>=stop
        target_hit=float(bar["h"])>=target if long else float(bar["l"])<=target
        # OHLC cannot order entry and exit touches inside one candle.
        # A same-candle stop is conservatively a loss; a target-only touch
        # is not credited because it may have occurred before the entry.
        if stop_hit:
            return {"outcome":"lost","outcome_r":-1.0,"exit_index":j}
        if target_hit and not entry_bar:
            return {"outcome":"won","outcome_r":abs(target-entry)/risk,"exit_index":j}
    return None

def backtest_symbol(symbol, tf, data, asset_class, source):
    outcomes=[]
    blocked_until={}
    for end in range(70,max(70,len(data)-1)):
        found=detect(symbol,tf,data[:end+1],historical=True)
        for signal in found:
            if not signal.get("id"):continue
            key=(signal.get("pattern"),signal.get("side"))
            if end<=blocked_until.get(key,-1):continue
            result=simulate_historical_outcome(signal,data,end+1)
            if result:
                blocked_until[key]=result["exit_index"]
                outcomes.append({"asset_class":asset_class,"pattern":signal["pattern"],
                    "timeframe":tf,"side":signal["side"].lower(),"outcome":result["outcome"],
                    "outcome_r":result["outcome_r"],"symbol":symbol,"source":source})
            else:
                blocked_until[key]=min(len(data)-1,end+100)
    return outcomes

def backtest_mtf_symbol(symbol, tf, data, bars_by_tf, asset_class="crypto", source="Phemex Futures"):
    """Backtest only execution signals that passed the MTF gate using information available at that candle close."""
    outcomes=[]
    blocked_until={}
    context_frames=("4h","1h","15m")
    for end in range(70,max(70,len(data)-1)):
        found=detect(symbol,tf,data[:end+1],historical=True)
        if not found:
            continue
        asof=int(data[end]["close_time"])
        historical_context={
            frame:[bar for bar in bars_by_tf.get(frame,[]) if int(bar["close_time"])<=asof]
            for frame in context_frames
        }
        for signal in found:
            if not signal.get("id"):
                continue
            key=(signal.get("pattern"),signal.get("side"))
            if end<=blocked_until.get(key,-1):
                continue
            gate=evaluate_mtf_gate(historical_context,signal.get("side"))
            if not gate.get("passed"):
                continue
            result=simulate_historical_outcome(signal,data,end+1)
            if result:
                blocked_until[key]=result["exit_index"]
                outcomes.append({"asset_class":asset_class,"pattern":signal["pattern"],
                    "timeframe":tf,"side":signal["side"].lower(),"outcome":result["outcome"],
                    "outcome_r":result["outcome_r"],"symbol":symbol,"source":source,
                    "mtf_gate_version":2})
            else:
                blocked_until[key]=min(len(data)-1,end+100)
    return outcomes

def summarize_backtests(outcomes):
    grouped={}
    for item in outcomes:
        symbol=str(item.get("symbol") or "").strip().upper()
        outcome=item.get("outcome")
        try: value=float(item.get("outcome_r"))
        except (TypeError,ValueError): continue
        if not symbol or outcome not in ("won","lost") or not __import__("math").isfinite(value): continue
        if (outcome=="won" and value<=0) or (outcome=="lost" and value>=0): continue
        key="|".join((item["asset_class"],symbol,item["pattern"],item["timeframe"],item["side"]))
        bucket=grouped.setdefault(key,{"wins":[],"losses":[]})
        bucket["wins" if outcome=="won" else "losses"].append(value)
    stats={}
    for key,bucket in grouped.items():
        wins,losses=bucket["wins"],bucket["losses"]
        sample=len(wins)+len(losses)
        if not sample:continue
        avg_win=sum(wins)/len(wins) if wins else None
        avg_loss=abs(sum(losses)/len(losses)) if losses else None
        rr=avg_win/avg_loss if avg_win is not None and avg_loss and avg_loss>0 else None
        stats[key]={"sample_size":sample,"wins":len(wins),"losses":len(losses),
            "win_rate":round(100*len(wins)/sample,3),
            "realized_rr":round(rr,6) if rr is not None else None,
            "average_r":round(sum(wins+losses)/sample,6),
            "source":"historical_ohlc_backtest","minimum_sample":30}
    return stats

def make(symbol,tf,side,pattern,last,zone,stop,target,kind,ob_zone,ote_zone,chart_candles):
    closed=last["close_time"]
    entry=(zone[0]+zone[1])/2
    # Anchor invalidation beyond the local minor structure, not merely the
    # signal candle or a fixed distance. Use the latest eight closed candles.
    minor_window=chart_candles[-8:] if chart_candles else []
    if not minor_window: return {"id":None}
    minor_low=min(float(c["l"]) for c in minor_window)
    minor_high=max(float(c["h"]) for c in minor_window)
    minor_range=max(minor_high-minor_low,abs(entry)*1e-8)
    buffer=max(minor_range*0.02,abs(entry)*1e-8)
    if side=="LONG":
        structure_reference=minor_low
        stop=min(float(stop),minor_low)-buffer
        stop_basis="Por debajo del mínimo de estructura menor (8 velas)"
        risk=entry-stop
    else:
        structure_reference=minor_high
        stop=max(float(stop),minor_high)+buffer
        stop_basis="Por encima del máximo de estructura menor (8 velas)"
        risk=stop-entry
    if risk<=0: return {"id":None}
    targets={str(r)+"R":round(entry+(risk*r if side=="LONG" else -risk*r),10) for r in (2,3,4,5,10)}
    target=targets["2R"]
    return {"id":symbol+"-"+tf+"-"+side+"-"+str(closed)+"-"+pattern[:2],
            "symbol":symbol,"timeframe":tf,"side":side,"pattern":pattern,"status":"ACTIVATED",
            "activated_at":datetime.fromtimestamp(closed/1000,timezone.utc).isoformat(),
            "price":last["c"],"entry_reference":round(entry,10),
            "entry_zone":[round(zone[0],10),round(zone[1],10)],
            "ob_zone":[round(ob_zone[0],10),round(ob_zone[1],10)],
            "ote_zone":[round(ote_zone[0],10),round(ote_zone[1],10)],
            "chart_candles":[{"t":int(c["t"]),"o":round(c["o"],10),"h":round(c["h"],10),"l":round(c["l"],10),"c":round(c["c"],10)} for c in chart_candles],
            "structure_reference":round(structure_reference,10),"stop_basis":stop_basis,
            "invalidation":round(stop,10),"target_2r":round(target,10),"targets_r":targets,
            "rr":2.0,"source":"Phemex Futures","candle_close":closed}

def aggregate_strategy_stats(per_symbol_stats):
    """Aggregate only completed, validated OHLC outcomes across Phemex contracts."""
    buckets={}
    for key,item in per_symbol_stats.items():
        parts=key.split("|",4)
        if len(parts)!=5 or parts[0]!="crypto" or not isinstance(item,dict):
            continue
        _,symbol,pattern,tf,side=parts
        try:
            n=int(item.get("sample_size",0)); wins=int(item.get("wins",0)); losses=int(item.get("losses",0))
            avg=float(item.get("average_r"))
            rr=item.get("realized_rr")
            rr=float(rr) if rr is not None else None
        except (TypeError,ValueError):
            continue
        if n<=0 or wins+losses!=n:
            continue
        total_r=avg*n
        # Reconstruct positive/negative R sums from the stored expectancy and realized R:R.
        if wins and losses and rr is not None and rr>0:
            denominator=wins*rr-losses
            if abs(denominator)<1e-12 and abs(total_r)<1e-9:
                avg_loss=1.0
            elif abs(denominator)>1e-12:
                avg_loss=total_r/denominator
            else:
                continue
            if not isfinite(avg_loss) or avg_loss<=0:
                continue
            sum_loss=avg_loss*losses
            sum_win=rr*avg_loss*wins
        elif wins and not losses:
            sum_win=total_r; sum_loss=0.0
        elif losses and not wins:
            sum_win=0.0; sum_loss=-total_r
        else:
            continue
        b=buckets.setdefault((pattern,tf,side),{"n":0,"wins":0,"losses":0,"sum_win":0.0,"sum_loss":0.0})
        b["n"]+=n; b["wins"]+=wins; b["losses"]+=losses
        b["sum_win"]+=sum_win; b["sum_loss"]+=sum_loss
    aggregated={}
    for (pattern,tf,side),b in buckets.items():
        n=b["n"]
        avg_win=b["sum_win"]/b["wins"] if b["wins"] else None
        avg_loss=b["sum_loss"]/b["losses"] if b["losses"] else None
        rr=avg_win/avg_loss if avg_win is not None and avg_loss is not None and avg_loss>0 else None
        aggregated["strategy|"+pattern+"|"+tf+"|"+side]={
            "sample_size":n,"wins":b["wins"],"losses":b["losses"],
            "win_rate":round(100*b["wins"]/n,3),
            "realized_rr":round(rr,6) if rr is not None else None,
            "average_r":round((b["sum_win"]-b["sum_loss"])/n,6),
            "source":"historical_ohlc_backtest_aggregated_phemex",
            "minimum_sample":30,"contracts_contributing":sum(1 for k in per_symbol_stats if k.startswith("crypto|") and k.endswith("|"+pattern+"|"+tf+"|"+side))
        }
    return aggregated

def main():
    results=[]; backtest_outcomes=[]; errors=[]
    snapshot_path="trading/data/opportunities.json"
    try:
        with open(snapshot_path,"r",encoding="utf-8") as fh: previous=json.load(fh)
    except Exception:
        previous={}
    try:
        symbols=phemex_universe()
    except Exception as exc:
        symbols=[]
        errors.append({"source":"Phemex Futures","error":"Catálogo: "+str(exc)[:180]})
    total=len(symbols)
    import hashlib
    universe_fingerprint=hashlib.sha256("\n".join(symbols).encode("utf-8")).hexdigest()[:16]
    batch_size=15
    cursor=int(previous.get("scan_cursor",0) or 0)
    if total:
        cursor=cursor%total
        batch=symbols[cursor:cursor+batch_size]
        next_cursor=(cursor+len(batch))%total
    else:
        batch=[]; next_cursor=0

    prior_progress=previous.get("scan_progress") or {}
    same_universe=(prior_progress.get("universe_fingerprint")==universe_fingerprint and int(prior_progress.get("total_symbols",0) or 0)==total)
    baseline_from_cursor=False
    if same_universe:
        completed=set(prior_progress.get("completed_symbols") or [])
        attempted=set(prior_progress.get("attempted_symbols") or [])
        failed={k:v for k,v in dict(prior_progress.get("failed_symbols") or {}).items() if v}
        cycle=int(prior_progress.get("cycle",1) or 1)
        last_cycle=prior_progress.get("last_cycle")
    else:
        old_total=int(previous.get("universe_symbols",0) or 0)
        old_cursor=int(previous.get("scan_cursor",0) or 0)
        if old_total==total and 0<old_cursor<total and not previous.get("errors"):
            completed=set(symbols[:old_cursor])
            attempted=set(symbols[:old_cursor])
            baseline_from_cursor=True
        else:
            completed=set(); attempted=set()
        failed={}
        cycle=1
        last_cycle=None

    # Retry unresolved contracts before starting another pass through the universe.
    # Rotate through the failed set in bounded batches so persistent API failures
    # cannot starve the other unresolved contracts.
    retry_candidates=sorted(failed)
    retry_offset=int(prior_progress.get("retry_offset",0) or 0)
    if retry_candidates:
        retry_offset%=len(retry_candidates)
        batch=retry_candidates[retry_offset:retry_offset+batch_size]
        next_retry_offset=retry_offset+len(batch)
        if next_retry_offset>=len(retry_candidates):
            next_retry_offset=0
        next_cursor=cursor
    elif len(completed)==total and total:
        batch=[]
        next_cursor=0
        next_retry_offset=0
    else:
        next_retry_offset=0

    symbol_errors={}
    failure_diagnostics=dict(previous.get("failure_diagnostics") or {}) if same_universe else {}
    symbol_error_details={}
    batch_frame_counts={}
    frames_succeeded=0
    for symbol in batch:
        attempted.add(symbol)
        bars_by_tf={}
        frame_counts={}
        for tf in PHEMEX_FRAMES:
            try:
                candles=phemex_bars(symbol,tf)
                bars_by_tf[tf]=candles
                frame_counts[tf]=len(candles)
                frames_succeeded+=1
            except Exception as exc:
                frame_counts[tf]=0
                message=str(exc)[:180]
                errors.append({"source":"Phemex Futures","symbol":symbol,"timeframe":tf,"error":message})
                symbol_errors.setdefault(symbol,[]).append(tf)
                symbol_error_details.setdefault(symbol,{})[tf]=message
            time.sleep(.12)
        batch_frame_counts[symbol]=frame_counts

        required_frames=("4h","1h","15m","5m","1m")
        if all(tf in bars_by_tf and len(bars_by_tf[tf])>=70 for tf in required_frames):
            for tf in ("5m","1m"):
                backtest_outcomes.extend(backtest_mtf_symbol(symbol,tf,bars_by_tf[tf],bars_by_tf))
            # Daily and weekly frames are also part of the full market scan, even though not execution frames.
            missing_frames=[tf for tf in required_frames if tf not in bars_by_tf or len(bars_by_tf[tf])<70]
            missing_frames.extend(tf for tf in ("1d","1w") if tf not in bars_by_tf or len(bars_by_tf[tf])<1)
            for missing_tf in missing_frames:
                if missing_tf not in symbol_error_details.get(symbol,{}):
                    observed=len(bars_by_tf.get(missing_tf,[]))
                    required=70 if missing_tf in required_frames else 1
                    symbol_error_details.setdefault(symbol,{})[missing_tf]=f"Insufficient closed candles: {observed}/{required}"
            if not missing_frames:
                completed.add(symbol)
                failed.pop(symbol,None)
                failure_diagnostics.pop(symbol,None)
            else:
                failed[symbol]=sorted(set(symbol_errors.get(symbol,[])) | set(missing_frames))
                if symbol_error_details.get(symbol):
                    failure_diagnostics[symbol]={**failure_diagnostics.get(symbol,{}),**symbol_error_details[symbol]}
        else:
            missing=[tf for tf in required_frames if tf not in bars_by_tf or len(bars_by_tf[tf])<70]
            missing.extend(tf for tf in ("1d","1w") if tf not in bars_by_tf or len(bars_by_tf[tf])<1)
            for missing_tf in missing:
                if missing_tf not in symbol_error_details.get(symbol,{}):
                    observed=len(bars_by_tf.get(missing_tf,[]))
                    required=70 if missing_tf in required_frames else 1
                    symbol_error_details.setdefault(symbol,{})[missing_tf]=f"Insufficient closed candles: {observed}/{required}"
            failed[symbol]=sorted(set(symbol_errors.get(symbol,[])) | set(missing))
            if symbol_error_details.get(symbol):
                failure_diagnostics[symbol]={**failure_diagnostics.get(symbol,{}),**symbol_error_details[symbol]}

        # Current signals are created only after all required MTF data is present.
        if all(tf in bars_by_tf and len(bars_by_tf[tf])>=70 for tf in required_frames):
            for tf in ("5m","1m"):
                candles=bars_by_tf[tf]
                lookback=max(2,min(30,(REPLAY_WINDOW_MS//TF_MS[tf])+1))
                for end in range(max(70,len(candles)-lookback+1),len(candles)+1):
                    found=[x for x in detect(symbol,tf,candles[:end]) if x.get("id")]
                    for item in found:
                        gate=evaluate_mtf_gate(bars_by_tf,item.get("side"))
                        if not gate.get("passed"):
                            continue
                        item["id"]="PHEMEX-"+item["id"]
                        item["source"]="Phemex Futures"
                        item["asset_class"]="crypto"
                        item["mtf_gate"]=gate
                        item["execution_timeframe"]=tf
                        item["mtf_gate_version"]=2
                        results.append(item)

    # Keep every attempted contract accounted for; retries can later move it to completed.
    for unresolved_symbol in attempted:
        if unresolved_symbol not in completed and unresolved_symbol not in failed:
            failed[unresolved_symbol]=["not_completed_in_current_scan_cycle"]

    now_ms=int(time.time()*1000)
    retained=[x for x in previous.get("opportunities",[]) if x.get("id") and x.get("mtf_gate_version")==2 and x.get("mtf_gate",{}).get("passed") is True and now_ms-int(x.get("candle_close",0))<=6*60*60*1000]
    merged={x["id"]:x for x in retained}
    merged.update({x["id"]:x for x in results if x.get("id")})
    all_results=sorted(merged.values(),key=lambda x:x.get("activated_at",""),reverse=True)[:500]

    # Reset old independent-timeframe statistics: they are not valid samples for the new MTF-gated method.
    stats=dict(previous.get("backtest_stats",{})) if int(previous.get("backtest_version",0) or 0)==2 else {}
    stats={k:v for k,v in stats.items() if not k.startswith("strategy|")}
    stats.update(summarize_backtests(backtest_outcomes))
    stats.update(aggregate_strategy_stats(stats))

    cycle_complete=scan_cycle_is_complete(total,next_cursor,len(completed))
    complete_count=len(completed)
    coverage_pct=round(100*complete_count/total,2) if total else 0.0
    if cycle_complete:
        last_cycle={"cycle":cycle,"completed_count":complete_count,"total_symbols":total,
                    "coverage_pct":coverage_pct,"failed_symbols":sorted(failed),
                    "completed_at":datetime.now(timezone.utc).isoformat()}
        next_progress={"cycle":cycle+1,"universe_fingerprint":universe_fingerprint,
            "total_symbols":total,"completed_symbols":[],"attempted_symbols":[],
            "failed_symbols":{},"last_cycle":last_cycle,"baseline_from_cursor":False,
            "retry_offset":0}
        coverage_complete=complete_count==total
    else:
        last_cycle=last_cycle
        next_progress={"cycle":cycle,"universe_fingerprint":universe_fingerprint,
            "total_symbols":total,"completed_symbols":sorted(completed),
            "attempted_symbols":sorted(attempted),"failed_symbols":failed,
            "last_cycle":last_cycle,"baseline_from_cursor":baseline_from_cursor,
            "retry_offset":next_retry_offset}
        coverage_complete=False
    next_progress.update({"completed_count":len(next_progress["completed_symbols"]),
        "attempted_count":len(next_progress["attempted_symbols"]),
        "coverage_pct":round(100*len(next_progress["completed_symbols"])/total,2) if total else 0.0,
        "cursor":next_cursor})

    payload={"updated_at":datetime.now(timezone.utc).isoformat(),"source":"Phemex Futures API",
             "universe":"Universo completo del catálogo oficial de perpetuos activos de Phemex, recorrido por lotes rotatorios; sin límite de universo ni filtro por volumen.",
             "timeframes":{"Phemex Futures":list(PHEMEX_FRAMES)},"symbols_scanned":len(batch),
             "frames_scanned":len(batch)*len(PHEMEX_FRAMES),
             "frames_succeeded":frames_succeeded,
             "phemex_symbols_scanned":len(batch),"universe_symbols":total,"scan_cursor":next_cursor,"batch_size":batch_size,
             "coverage_complete_this_cycle":coverage_complete,"scan_progress":next_progress,"last_batch_frame_counts":batch_frame_counts,
             "failure_diagnostics":failure_diagnostics,
             "opportunities":all_results,"backtest_version":2,"backtest_stats":stats,
             "backtest_sample_count":sum(int(v.get("sample_size",0)) for k,v in stats.items() if not k.startswith("strategy|")),
             "strategy_sample_count":sum(int(v.get("sample_size",0)) for k,v in stats.items() if k.startswith("strategy|")),
             "mtf_gate":{"enabled":True,"version":2,"context":["4h","1h"],"confirmation":"15m BOS o barrido de liquidez reciente","execution":["5m","1m"],"require_context_alignment":True,"historical_backtest_uses_same_gate":True},
             "errors":errors[:100],
             "limitations":["Solo contratos perpetuos activos de Phemex; no spot, otros exchanges ni mercados tradicionales.",
             "El universo completo se recorre en lotes rotatorios de hasta 15 contratos por ejecución; la cobertura total requiere varios ciclos.",
             "La cobertura se registra por contrato y solo cuenta como completa cuando los siete marcos han devuelto histórico suficiente.",
             "Las probabilidades de 5m/1m se recalculan con backtest histórico que aplica la misma compuerta 4H/1H, 15m y 5m/1m sin datos futuros.",
             "Las probabilidades históricas se agregan por patrón, temporalidad de ejecución y dirección; exigen 30 resultados cerrados.",
             "El backtest OB/OTE usa velas cerradas y no garantiza resultados ni envía órdenes.",
             "GitHub Actions se programa nominalmente cada 10 minutos; no garantiza tiempo real."]}
    os.makedirs("trading/data",exist_ok=True)
    with open(snapshot_path,"w",encoding="utf-8") as fh: json.dump(payload,fh,ensure_ascii=False,separators=(",",":"))
    print("Scanned batch",len(batch),"of",total,"Phemex perpetual contracts; coverage",next_progress["completed_count"],"/",total,"(",next_progress["coverage_pct"],"%) cursor",next_cursor,"MTF-gated signals",len(results),"errors",len(errors))
if __name__=="__main__": main()
