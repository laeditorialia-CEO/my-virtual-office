// Scheduled Trading Intelligence monitor; deployed as the Supabase Edge Function trading-top20-monitor.
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SCAN_URL = "https://laeditorialia-ceo.github.io/my-virtual-office/trading/data/opportunities.json";
const headers = { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "Content-Type": "application/json" };
async function rest(path: string, init: RequestInit = {}) {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { ...init, headers: { ...headers, ...(init.headers || {}) } });
  const body = await response.text();
  if (!response.ok) throw new Error(`Supabase ${response.status}: ${body.slice(0, 500)}`);
  return body ? JSON.parse(body) : null;
}
async function allRows(path: string) {
  const rows: any[] = [];
  for (let from = 0; ; from += 1000) {
    const page = await rest(path, { headers: { Range: `${from}-${from + 999}`, Prefer: "count=none" } });
    rows.push(...(page || [])); if (!page || page.length < 1000) break;
  }
  return rows;
}
function sourceClass(source: string, explicit?: string) { if (explicit === "etf") return "equity"; if (explicit) return explicit; return source.includes("Yahoo Finance") ? "equity" : "crypto"; }
async function fetchBars(row: any, since: number) {
  const source = String(row.source || row.venue || ""), symbol = String(row.symbol || ""); let bars: any[] = [];
  if (source.includes("Phemex")) {
    // Read from the last verified candle, not just the latest five. Phemex's
    // kline/list range is exclusive at "to" and accepts fewer than 1000 bars.
    const from = Math.max(0, Math.floor((since - 60_000) / 60_000) * 60);
    const to = Math.max(from + 60, Math.min(from + 999 * 60, Math.floor(Date.now() / 60_000) * 60));
    const url = new URL("https://api.phemex.com/exchange/public/md/v2/kline/list");
    url.searchParams.set("symbol", symbol); url.searchParams.set("resolution", "60");
    url.searchParams.set("from", String(from)); url.searchParams.set("to", String(to));
    const r = await fetch(url); if (!r.ok) throw new Error(`Phemex HTTP ${r.status}`);
    const j = await r.json(); if (j.code !== 0) throw new Error("Phemex kline response error");
    bars = (j.data?.rows || []).map((x: any[]) => ({ t: Number(x[0])*1000, o:Number(x[3]), h:Number(x[4]), l:Number(x[5]), c:Number(x[6]) }));
  } else if (source.includes("Yahoo Finance")) {
    const url = new URL(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}`);
    url.searchParams.set("range","1d"); url.searchParams.set("interval","1m");
    const r = await fetch(url,{headers:{"User-Agent":"Mozilla/5.0 TradingIntelligenceMonitor/1.0"}});
    if (!r.ok) throw new Error(`Yahoo Finance HTTP ${r.status}`);
    const j = await r.json(), item=j.chart?.result?.[0], stamps=item?.timestamp||[], q=item?.indicators?.quote?.[0]||{};
    bars=stamps.map((t:number,i:number)=>({t:t*1000,o:Number(q.open?.[i]),h:Number(q.high?.[i]),l:Number(q.low?.[i]),c:Number(q.close?.[i])}));
  } else {
    const url=new URL("https://api.binance.com/api/v3/klines");
    url.searchParams.set("symbol",symbol); url.searchParams.set("interval","1m"); url.searchParams.set("startTime",String(Math.max(0,since-60_000))); url.searchParams.set("limit","1000");
    const r=await fetch(url); if(!r.ok)throw new Error(`Binance HTTP ${r.status}`);
    const j=await r.json(); bars=(j||[]).map((x:any[])=>({t:Number(x[0]),o:Number(x[1]),h:Number(x[2]),l:Number(x[3]),c:Number(x[4])}));
  }
  return bars.filter(b=>Number.isFinite(b.t)&&b.t>=since-60_000&&[b.o,b.h,b.l,b.c].every(Number.isFinite)).sort((a,b)=>a.t-b.t);
}
function hitEntry(bar:any,row:any){const low=Number(row.entry_min),high=Number(row.entry_max);return Number.isFinite(low)&&Number.isFinite(high)&&bar.l<=Math.max(low,high)&&bar.h>=Math.min(low,high);}
function exitForBar(bar:any,row:any){
  const long=String(row.side).toLowerCase()==="long",stop=Number(row.stop_loss),target=Number(row.take_profit_1);
  const stopHit=long?bar.l<=stop:bar.h>=stop,targetHit=long?bar.h>=target:bar.l<=target;
  if(stopHit)return{status:"lost",price:stop,outcome_r:-1};
  if(targetHit){const entry=(Number(row.entry_min)+Number(row.entry_max))/2,risk=Math.abs(entry-stop),reward=Math.abs(target-entry);if(!(risk>0))return null;return{status:"won",price:target,outcome_r:reward/risk};}
  return null;
}
async function writeEvent(row:any,eventType:string,price:number|null,outcomeR:number|null,details:any){
  await rest("trading_opportunity_events",{method:"POST",headers:{Prefer:"return=minimal"},body:JSON.stringify({owner_id:row.owner_id,opportunity_id:row.id,event_type:eventType,price,outcome_r:outcomeR,details})});
}
async function updateSignal(row:any,patch:any){
  const q=new URLSearchParams({id:`eq.${row.id}`,owner_id:`eq.${row.owner_id}`,status:`eq.${row.status}`});
  const updated=await rest(`trading_opportunities?${q}`,{method:"PATCH",headers:{Prefer:"return=representation"},body:JSON.stringify(patch)});
  return Array.isArray(updated)&&updated.length>0;
}
async function monitorSignal(row:any){
  const since=Date.parse(row.monitor_checked_at||row.top20_entered_at||row.observed_at||row.created_at||new Date().toISOString());
  const bars=await fetchBars(row,Number.isFinite(since)?since:Date.now()-120_000);let status=row.status;
  for(const bar of bars){
    if(status==="watching"){
      if(!hitEntry(bar,row))continue;
      const triggered=await updateSignal(row,{status:"triggered",updated_at:new Date().toISOString(),monitor_checked_at:new Date(bar.t).toISOString()});
      if(!triggered)return;status="triggered";row.status="triggered";
      await writeEvent(row,"entry_touched",null,null,{automatic:true,candle_time:new Date(bar.t).toISOString()});
      // OHLC no revela si el precio tocó primero la entrada o el TP/SL dentro de esta vela.
      // Empezar a evaluar salidas desde la siguiente vela evita victorias/pérdidas intrabar inventadas.
      continue;
    }
    if(status==="triggered"){
      const exit=exitForBar(bar,row);if(!exit)continue;
      const resolvedAt=new Date(bar.t+59_999).toISOString();
      const done=await updateSignal(row,{status:exit.status,outcome_r:exit.outcome_r,exit_price:exit.price,resolved_at:resolvedAt,updated_at:new Date().toISOString(),monitor_checked_at:resolvedAt});
      if(done)await writeEvent(row,exit.status==="won"?"take_profit_1":"stop_loss",exit.price,exit.outcome_r,{automatic:true,candle_time:new Date(bar.t).toISOString(),conservative_same_candle_rule:"stop_loss_first"});
      return;
    }
  }
  // A provider outage or empty response is not evidence that time was monitored.
  // Never advance the cursor without valid candles: doing so can skip missed SL/TP touches.
  if(!bars.length)return;
  const last=new Date(bars[bars.length-1].t+59_999).toISOString();
  const q=new URLSearchParams({id:`eq.${row.id}`,owner_id:`eq.${row.owner_id}`,status:`eq.${status}`});
  await rest(`trading_opportunities?${q}`,{method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify({monitor_checked_at:last,updated_at:new Date().toISOString()})});
}
Deno.serve(async(req:Request)=>{
  if(req.method!=="POST")return new Response("Method not allowed",{status:405});
  try{
    const cronSecret=req.headers.get("x-cron-secret")||"";if(!cronSecret)return new Response("Unauthorized",{status:401});
    const verified=await rest("rpc/verify_trading_monitor_secret",{method:"POST",body:JSON.stringify({candidate:cronSecret})});
    if(verified!==true)return new Response("Unauthorized",{status:401});
    const scanResponse=await fetch(`${SCAN_URL}?ts=${Date.now()}`,{headers:{"Cache-Control":"no-cache"}});
    if(!scanResponse.ok)throw new Error(`Scanner snapshot HTTP ${scanResponse.status}`);
    const snapshot=await scanResponse.json();
    const existing=await allRows("trading_opportunities?is_scanner_signal=eq.true&select=owner_id");
    const owners=[...new Set((existing||[]).map((r:any)=>r.owner_id).filter(Boolean))];
    const signals=(snapshot.opportunities||[]).filter((o:any)=>o?.id&&o?.symbol&&o?.timeframe&&o?.side);
    if(owners.length&&signals.length)for(const ownerId of owners){
      const payload=signals.map((o:any)=>{
        const source=String(o.source||""),zone=Array.isArray(o.entry_zone)?o.entry_zone:[null,null],targets=o.targets_r||{};
        return{owner_id:ownerId,signal_id:String(o.id),is_scanner_signal:true,pattern:String(o.pattern||"OB + OTE"),
          symbol:String(o.symbol).toUpperCase(),asset_class:sourceClass(source,o.asset_class),venue:source,timeframe:o.timeframe,
          side:String(o.side).toLowerCase(),entry_min:zone[0],entry_max:zone[1],stop_loss:o.invalidation,
          take_profit_1:targets["2R"]??o.target_2r,take_profit_2:targets["3R"]??null,take_profit_3:targets["4R"]??null,
          risk_reward:o.rr||2,status:"watching",rationale:String(o.pattern||"OB + OTE")+" · "+source,
          setup:{order_block:o.ob_zone||null,ote_zone:o.ote_zone||null,structure_reference:o.structure_reference??null,targets_r:targets},
          signal_snapshot:o,source,observed_at:o.activated_at||snapshot.updated_at};
      });
      await rest("trading_opportunities?on_conflict=owner_id%2Csignal_id",{method:"POST",headers:{Prefer:"resolution=ignore-duplicates,return=minimal"},body:JSON.stringify(payload)});
    }
    const rows=await allRows("trading_opportunities?is_scanner_signal=eq.true&select=*"),history=await allRows("trading_top20_history?select=*");
    const snapshotIds=new Set(signals.map((o:any)=>String(o.id)));
    const summaries=new Map<string,any>();
    for(const h of history){if(h.outcome!=="won"&&h.outcome!=="lost")continue;const value=Number(h.outcome_r);if(!Number.isFinite(value)||(h.outcome==="won"&&value<=0)||(h.outcome==="lost"&&value>=0))continue;const key=[h.owner_id,h.pattern,h.timeframe,h.side,h.symbol].join("|"),s=summaries.get(key)||{wins:[],losses:[]};(h.outcome==="won"?s.wins:s.losses).push(value);summaries.set(key,s);}
    const backtestStats=snapshot.backtest_stats||{};
    const ownersAll=[...new Set(rows.map((r:any)=>r.owner_id))];let rankedTotal=0,monitorErrors=0;
    for(const ownerId of ownersAll){
      for(const stale of rows.filter((r:any)=>r.owner_id===ownerId&&r.top20_active&&!snapshotIds.has(String(r.signal_id)))){
        const clear={top20_active:false,top20_rank:null,top20_probability:null,top20_rr:null,top20_source:null,top20_sample_size:null,top20_entered_at:null,monitor_checked_at:null,updated_at:new Date().toISOString()};
        await rest("trading_opportunities?id=eq."+stale.id+"&owner_id=eq."+ownerId+"&status=eq."+stale.status,{method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify(clear)});
        Object.assign(stale,clear);
      }
      const candidates=rows.filter((r:any)=>r.owner_id===ownerId&&snapshotIds.has(String(r.signal_id))&&["watching","triggered"].includes(r.status));
      const rankedSorted=candidates.map((o:any)=>{
        const entryMin=Number(o.entry_min),entryMax=Number(o.entry_max),stop=Number(o.stop_loss),target=Number(o.take_profit_1);
        const levelsValid=[entryMin,entryMax,stop,target].every(Number.isFinite)&&entryMin>0&&entryMax>0&&stop>0&&target>0&&
          (o.side==="long"?stop<Math.min(entryMin,entryMax)&&target>Math.max(entryMin,entryMax):
           o.side==="short"?stop>Math.max(entryMin,entryMax)&&target<Math.min(entryMin,entryMax):false);
        if(!levelsValid)return null;
        const s=summaries.get([ownerId,o.pattern,o.timeframe,o.side,o.symbol].join("|"));
        let winRate:number,rr:number,expectancy:number,rankSource:string,sampleSize:number;
        if(s&&s.wins.length+s.losses.length>=30&&s.losses.length){
          const outcomes=[...s.wins,...s.losses];
          if(!outcomes.every((v:number)=>Number.isFinite(v))||!s.wins.every((v:number)=>v>0)||!s.losses.every((v:number)=>v<0))return null;
          winRate=100*s.wins.length/outcomes.length;
          const avgWin=s.wins.reduce((a:number,b:number)=>a+b,0)/s.wins.length;
          const avgLoss=Math.abs(s.losses.reduce((a:number,b:number)=>a+b,0)/s.losses.length);
          rr=avgLoss>0?avgWin/avgLoss:0;
          expectancy=outcomes.reduce((a:number,b:number)=>a+b,0)/outcomes.length;
          rankSource="live";sampleSize=outcomes.length;
        }else{
          const key=[o.asset_class||"crypto",o.symbol,o.pattern,o.timeframe,o.side].join("|");
          const bt=backtestStats[key];
          if(!bt||Number(bt.sample_size)<30)return null;
          winRate=Number(bt.win_rate);rr=Number(bt.realized_rr);expectancy=Number(bt.average_r);rankSource="backtest";sampleSize=Number(bt.sample_size);
        }
        return Number.isFinite(winRate)&&winRate>=0&&winRate<=100&&Number.isFinite(rr)&&rr>0&&Number.isFinite(expectancy)?{o,winRate,rr,expectancy,rankSource,sampleSize}:null;
      }).filter(Boolean).sort((a:any,b:any)=>b.winRate-a.winRate||b.rr-a.rr||new Date(b.o.signal_snapshot?.activated_at||b.o.observed_at||b.o.created_at||0).getTime()-new Date(a.o.signal_snapshot?.activated_at||a.o.observed_at||a.o.created_at||0).getTime());
      const seen=new Set<string>();
      const ranked=rankedSorted.filter((v:any)=>{const key=[v.o.asset_class||"crypto",v.o.symbol,v.o.timeframe,v.o.side,v.o.pattern].join("|");if(seen.has(key))return false;seen.add(key);return true;}).slice(0,20);
      const rankedIds=new Map(ranked.map((v:any,i:number)=>[v.o.id,{rank:i+1,probability:v.winRate,rr:v.rr,source:v.rankSource,sampleSize:v.sampleSize}]));
      for(const row of candidates){
        const target:any=rankedIds.get(row.id),active=!!target,rank=target?.rank??null,probability=target?.probability??null,rr=target?.rr??null;
        const unchanged=row.top20_active===active&&(!active||(Number(row.top20_rank)===rank&&Number(row.top20_probability)===Number(probability)&&Number(row.top20_rr)===Number(rr)&&row.top20_source===target?.source&&Number(row.top20_sample_size)===Number(target?.sampleSize)));
        if(unchanged)continue;
        const update={top20_active:active,top20_rank:rank,top20_probability:probability,top20_rr:rr,top20_source:target?.source??null,top20_sample_size:target?.sampleSize??null,
          top20_entered_at:active?(row.top20_active?row.top20_entered_at:new Date().toISOString()):null,
          monitor_checked_at:active?row.monitor_checked_at:null,updated_at:new Date().toISOString()};
        await rest(`trading_opportunities?id=eq.${row.id}&owner_id=eq.${ownerId}&status=eq.${row.status}`,{method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify(update)});
        Object.assign(row,update);
      }
      rankedTotal+=ranked.length;
      for(const item of ranked){try{await monitorSignal(item.o);}catch(_e){monitorErrors++;}}
    }
    const closed=await allRows("trading_top20_history?select=id");
    return new Response(JSON.stringify({ok:true,snapshot_updated_at:snapshot.updated_at,owners:ownersAll.length,candidates:signals.length,ranked_active:rankedTotal,archived_top20:closed.length,monitor_errors:monitorErrors,checked_at:new Date().toISOString()}),{headers:{"Content-Type":"application/json"}});
  }catch(error){return new Response(JSON.stringify({ok:false,error:String(error?.message||error)}),{status:500,headers:{"Content-Type":"application/json"}});}
});
