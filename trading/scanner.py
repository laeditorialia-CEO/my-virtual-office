#!/usr/bin/env python3
"""Independent per-timeframe OB/OTE scanner for Binance Spot and Phemex USDT perpetuals."""
import json, os, time, urllib.request, urllib.parse
from datetime import datetime, timezone

BASE="https://data-api.binance.vision"
PHEMEX_BASE="https://api.phemex.com"
FRAMES=("4h","1h","15m","5m","1m")
BINANCE_FRAMES=FRAMES+("1d","1w")
PHEMEX_FRAMES=FRAMES+("1d","1w")
PHEMEX_RES={"1m":60,"5m":300,"15m":900,"1h":3600,"4h":14400,"1d":86400,"1w":604800}
PHEMEX_MAX_SYMBOLS=10
PHEMEX_MAX_TICKER_CHECKS=15
PHEMEX_KLINE_LIMIT=500
LIMIT=500
MAX_SYMBOLS=25
EXCLUDED_BASES={"USDC","USDT","FDUSD","TUSD","USDP","DAI","USDE","PYUSD","BUSD","EUR","AEUR","USTC","USDD","FRAX","USD1","RLUSD","USDS","USDG","USDY","EURC","EURI","EURCV"}
EXCLUDED_SUFFIXES=("UP","DOWN","BULL","BEAR")
TF_MS={"1m":60_000,"5m":300_000,"15m":900_000,"1h":3_600_000,"4h":14_400_000,"1d":86_400_000,"1w":604_800_000}
REPLAY_WINDOW_MS=20*60_000
MAX_SIGNAL_AGE_MS=30*60_000
UA={"User-Agent":"Mozilla/5.0 MyVirtualOffice-TradingScanner/1.0"}
YAHOO_BASE="https://query1.finance.yahoo.com"
YAHOO_UNIVERSE={
    "equity":["AAPL","MSFT","NVDA","AMZN","GOOGL","META","TSLA","JPM","BRK-B","SPY","QQQ"],
    "commodity":["GC=F","SI=F","CL=F","NG=F","HG=F"],
    "forex":["EURUSD=X","GBPUSD=X","USDJPY=X"],
    "index":["^GSPC","^NDX","^DJI"]
}

def get(path, params=None):
    url=BASE+path+("?"+urllib.parse.urlencode(params) if params else "")
    req=urllib.request.Request(url,headers=UA)
    with urllib.request.urlopen(req,timeout=18) as res:
        return json.loads(res.read().decode())

def yahoo_bars(symbol, interval="1h", period="60d"):
    encoded=urllib.parse.quote(symbol,safe="")
    duration_ms={"1h":3_600_000,"1d":86_400_000}[interval]
    url=YAHOO_BASE+"/v8/finance/chart/"+encoded+"?"+urllib.parse.urlencode({"range":period,"interval":interval,"events":"div,splits"})
    req=urllib.request.Request(url,headers=UA)
    with urllib.request.urlopen(req,timeout=18) as res:
        payload=json.loads(res.read().decode())
    result=payload.get("chart",{}).get("result") or []
    if not result: raise RuntimeError("Yahoo Finance sin datos para el símbolo")
    item=result[0]
    stamps=item.get("timestamp") or []
    quote_data=(item.get("indicators",{}).get("quote") or [{}])[0]
    rows=[]
    for i,stamp in enumerate(stamps):
        try:
            o=quote_data["open"][i]; h=quote_data["high"][i]; l=quote_data["low"][i]; close=quote_data["close"][i]
            if None in (o,h,l,close): continue
            start=int(stamp)*1000
            rows.append({"t":start,"o":float(o),"h":float(h),"l":float(l),"c":float(close),
                         "v":float((quote_data.get("volume") or [0]*len(stamps))[i] or 0),
                         "close_time":start+duration_ms-1})
        except (IndexError,TypeError,ValueError):
            continue
    return sorted([x for x in rows if x["close_time"]<int(time.time()*1000)],key=lambda x:x["t"])

def aggregate_bars(data, duration_ms, offset_ms=0):
    groups={}
    for bar in data:
        bucket=((bar["t"]+offset_ms)//duration_ms)*duration_ms-offset_ms
        if bucket not in groups:
            groups[bucket]={"t":bucket,"o":bar["o"],"h":bar["h"],"l":bar["l"],"c":bar["c"],"v":bar["v"]}
        else:
            g=groups[bucket]; g["h"]=max(g["h"],bar["h"]); g["l"]=min(g["l"],bar["l"])
            g["c"]=bar["c"]; g["v"]+=bar["v"]
    now=int(time.time()*1000)
    return [{"t":t,**g,"close_time":t+duration_ms-1} for t,g in sorted(groups.items()) if t+duration_ms<=now]

def phemex_get(path, params=None):
    url=PHEMEX_BASE+path+("?"+urllib.parse.urlencode(params) if params else "")
    req=urllib.request.Request(url,headers=UA)
    with urllib.request.urlopen(req,timeout=10) as res:
        return json.loads(res.read().decode())

def phemex_universe():
    response=phemex_get("/public/products")
    data=response.get("data",{})
    products=data.get("perpProductsV2",[])
    eligible=[]
    for product in products:
        symbol=product.get("symbol","")
        status=product.get("status","Listed")
        if not symbol.endswith("USDT") or status not in ("Listed","Trading","Normal",""):
            continue
        if product.get("quoteCurrency","USDT")!="USDT":
            continue
        base=symbol[:-4]
        if base in EXCLUDED_BASES or any(base.endswith(x) for x in EXCLUDED_SUFFIXES):
            continue
        eligible.append(symbol)
    candidates=[]
    # Bound ticker lookups to protect the public API rate limit.
    for symbol in eligible[:PHEMEX_MAX_TICKER_CHECKS]:
        try:
            ticker=phemex_get("/md/v2/ticker/24hr",{"symbol":symbol}).get("result",{})
            turnover=float(ticker.get("turnoverRv",0) or 0)
            if turnover>0:
                candidates.append((turnover,symbol))
        except Exception:
            continue
        time.sleep(.12)
    candidates.sort(reverse=True)
    return [symbol for _,symbol in candidates[:PHEMEX_MAX_SYMBOLS]]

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
    return sorted(data,key=lambda x:x["t"])

def bars(symbol, tf):
    raw=get("/api/v3/klines",{"symbol":symbol,"interval":tf,"limit":LIMIT})
    now=int(time.time()*1000)
    return [{"t":int(x[0]),"o":float(x[1]),"h":float(x[2]),"l":float(x[3]),"c":float(x[4]),"v":float(x[5]),"close_time":int(x[6])}
            for x in raw if int(x[6])<now]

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
    for j in range(signal_index+1,last_index):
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
            result=simulate_historical_outcome(signal,data,end)
            if result:
                blocked_until[key]=result["exit_index"]
                outcomes.append({"asset_class":asset_class,"pattern":signal["pattern"],
                    "timeframe":tf,"side":signal["side"].lower(),"outcome":result["outcome"],
                    "outcome_r":result["outcome_r"],"symbol":symbol,"source":source})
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
            "rr":2.0,"source":"Binance Spot","candle_close":closed}

def main():
    tickers=get("/api/v3/ticker/24hr")
    symbols=sorted([x for x in tickers
                    if x["symbol"].endswith("USDT")
                    and x["symbol"][:-4] not in EXCLUDED_BASES
                    and not any(x["symbol"][:-4].endswith(y) for y in EXCLUDED_SUFFIXES)
                    and float(x.get("quoteVolume",0))>2_000_000],
                   key=lambda x:float(x.get("quoteVolume",0)),reverse=True)[:MAX_SYMBOLS]
    results=[]; backtest_outcomes=[]; errors=[]
    for item in symbols:
        symbol=item["symbol"]
        for tf in BINANCE_FRAMES:
            try:
                candles=bars(symbol,tf)
                backtest_outcomes.extend(backtest_symbol(symbol,tf,candles,"crypto","Binance Spot"))
                # Replay up to 20 minutes of closed candles so 1m/5m/15m activations between runs are not lost.
                lookback=max(2,min(30,(REPLAY_WINDOW_MS//TF_MS[tf])+1))
                for end in range(max(70,len(candles)-lookback+1),len(candles)+1):
                    found=detect(symbol,tf,candles[:end])
                    for signal in found:
                        signal["asset_class"]="crypto"
                        signal["source"]="Binance Spot"
                    results.extend(x for x in found if x.get("id"))
            except Exception as exc:
                errors.append({"source":"Binance Spot","symbol":symbol,"timeframe":tf,"error":str(exc)[:180]})
            time.sleep(.035)
    binance_count=len(symbols)
    phemex_symbols=[]
    try:
        phemex_symbols=phemex_universe()
    except Exception as exc:
        errors.append({"source":"Phemex Perpetual Futures","error":"Product catalogue: "+str(exc)[:180]})
    for symbol in phemex_symbols:
        for tf in PHEMEX_FRAMES:
            try:
                candles=phemex_bars(symbol,tf)
                backtest_outcomes.extend(backtest_symbol(symbol,tf,candles,"crypto","Phemex Perpetual Futures"))
                lookback=max(2,min(30,(REPLAY_WINDOW_MS//TF_MS[tf])+1))
                for end in range(max(70,len(candles)-lookback+1),len(candles)+1):
                    found=[x for x in detect(symbol,tf,candles[:end]) if x.get("id")]
                    for item in found:
                        item["id"]="PHEMEX-"+item["id"]
                        item["source"]="Phemex Perpetual Futures"
                        item["asset_class"]="crypto"
                    results.extend(found)
            except Exception as exc:
                errors.append({"source":"Phemex Perpetual Futures","symbol":symbol,"timeframe":tf,"error":str(exc)[:180]})
            time.sleep(.12)
    # Broad non-crypto coverage through Yahoo Finance public chart data.
    yahoo_counts={k:0 for k in YAHOO_UNIVERSE}
    yahoo_frames=("1h","4h","1d","1w")
    yahoo_frame_counts={tf:0 for tf in yahoo_frames}
    for asset_class, symbols_yf in YAHOO_UNIVERSE.items():
        for symbol in symbols_yf:
            try:
                hourly=yahoo_bars(symbol,"1h","60d")
                daily=yahoo_bars(symbol,"1d","730d")
                series={"1h":hourly,"4h":aggregate_bars(hourly,4*3_600_000),
                        "1d":daily,"1w":aggregate_bars(daily,7*86_400_000,3*86_400_000)}
                for tf in yahoo_frames:
                    candles=series[tf]
                    if len(candles)<70: continue
                    backtest_outcomes.extend(backtest_symbol(symbol,tf,candles,asset_class,"Yahoo Finance · "+asset_class))
                    yahoo_frame_counts[tf]+=1
                    lookback=max(2,min(30,(REPLAY_WINDOW_MS//TF_MS[tf])+1))
                    for end in range(max(70,len(candles)-lookback+1),len(candles)+1):
                        found=[x for x in detect(symbol,tf,candles[:end]) if x.get("id")]
                        for item in found:
                            item["id"]="YF-"+item["id"]
                            item["source"]="Yahoo Finance · "+asset_class
                            item["asset_class"]=asset_class
                        results.extend(found)
                yahoo_counts[asset_class]+=1
            except Exception as exc:
                errors.append({"source":"Yahoo Finance","asset_class":asset_class,"symbol":symbol,"error":str(exc)[:180]})
            time.sleep(.06)
    # Replayed candles can rediscover the same setup; keep one record per stable signal ID.
    results=list({x["id"]:x for x in results if x.get("id")}.values())
    results.sort(key=lambda x:x["activated_at"],reverse=True)
    total_symbols=binance_count+len(phemex_symbols)
    payload={"updated_at":datetime.now(timezone.utc).isoformat(),"source":"Binance Spot + Phemex Perpetual Futures + Yahoo Finance public chart data",
             "universe":"Top 25 non-stablecoin Binance USDT spot pairs by quote volume + top 10 by turnover among first 15 eligible Phemex contracts + curated Yahoo Finance symbols: 11 equities/ETFs, 5 commodities, 3 forex pairs, 3 indices",
             "timeframes":{"Binance Spot":list(BINANCE_FRAMES),"Phemex Perpetual Futures":list(PHEMEX_FRAMES),"Yahoo Finance":list(yahoo_frames)},"symbols_scanned":total_symbols+sum(yahoo_counts.values()),"frames_scanned":binance_count*len(BINANCE_FRAMES)+len(phemex_symbols)*len(PHEMEX_FRAMES)+sum(yahoo_frame_counts.values()),
             "binance_symbols_scanned":binance_count,"phemex_symbols_scanned":len(phemex_symbols),"yahoo_symbols_scanned":yahoo_counts,"yahoo_timeframes_scanned":yahoo_frame_counts,
             "opportunities":results,"backtest_stats":summarize_backtests(backtest_outcomes),"backtest_sample_count":len(backtest_outcomes),"errors":errors[:50],
             "limitations":["Each timeframe is analyzed independently; no higher-timeframe confirmation gate.",
             "Yahoo Finance adds equities, ETFs, commodities, forex and indices on 1h, 4h, 1d and 1w. Its public chart endpoint is unofficial and may be delayed, rate-limited or unavailable; failures are reported per symbol.",
             "Both long and short setups are evaluated with equal priority; sorted by activation time.",
             "Historical OB/OTE backtest uses closed OHLC bars, next 100 bars maximum, entry-zone touch before exit, and stop-first handling when TP/SL occur in the same candle. Backtest estimates are not guarantees; no orders are sent.",
             "GitHub Actions schedule is nominally every 5 minutes and is not guaranteed real-time."]}
    os.makedirs("trading/data",exist_ok=True)
    with open("trading/data/opportunities.json","w",encoding="utf-8") as f: json.dump(payload,f,ensure_ascii=False,separators=(",",":"))
    print("Scanned",binance_count,"Binance spot +",len(phemex_symbols),"Phemex perpetual +",sum(yahoo_counts.values()),"Yahoo Finance symbols /",binance_count*len(BINANCE_FRAMES)+len(phemex_symbols)*len(FRAMES)+sum(yahoo_frame_counts.values()),"symbol-timeframe combinations; activated:",len(results),"errors:",len(errors))
if __name__=="__main__": main()
