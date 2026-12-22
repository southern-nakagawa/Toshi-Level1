// ══ シャープレシオ ════════════════════════════════════════════════
const SHARPE_RISK_FREE_RATE=0.01; // 無リスク金利（定数仮置き・日本国債目安）
const SHARPE_TRADING_DAYS=252;
// priceHist: [{date,close},...] 昇順・最大2年(504営業日)を想定
function calcSharpe(priceHist){
  if(!priceHist||priceHist.length<30)return null;
  const sorted=priceHist.slice().sort((a,b)=>a.date.localeCompare(b.date));
  const closes=sorted.map(p=>p.close).filter(c=>c>0);
  if(closes.length<30)return null;
  const rets=[];
  for(let i=1;i<closes.length;i++){
    rets.push(closes[i]/closes[i-1]-1);
  }
  if(!rets.length)return null;
  const meanD=rets.reduce((a,b)=>a+b,0)/rets.length;
  const varD=rets.reduce((a,r)=>a+(r-meanD)**2,0)/rets.length;
  const stdD=Math.sqrt(varD);
  if(stdD===0)return null;
  const annReturn=meanD*SHARPE_TRADING_DAYS;
  const annStd=stdD*Math.sqrt(SHARPE_TRADING_DAYS);
  const sharpe=(annReturn-SHARPE_RISK_FREE_RATE)/annStd;
  return{
    sharpe:Math.round(sharpe*100)/100,
    annReturn:Math.round(annReturn*1000)/10,  // %表示
    annStd:Math.round(annStd*1000)/10,        // %表示
    years:Math.round(closes.length/SHARPE_TRADING_DAYS*10)/10
  };
}

function renderSharpeBlock(sh){
  const vEl=document.getElementById("sharpe-val"),sEl=document.getElementById("sharpe-sub");
  if(!vEl)return;
  if(!sh){vEl.textContent="算出不可";vEl.style.color="var(--muted)";if(sEl)sEl.textContent="株価データ不足";return;}
  const color=sh.sharpe>=1?"var(--green)":sh.sharpe>=0?"var(--amber)":"var(--red)";
  vEl.textContent=sh.sharpe.toFixed(2);
  vEl.style.color=color;
  if(sEl)sEl.textContent=`年率リターン ${sh.annReturn}% ／ 年率σ ${sh.annStd}%（${sh.years}年分）`;
}

// ══ 株規模・リスク分類ヘルパー ════════════════════════════════════
function classifySize(mc){
  if(mc>=1e12)return{label:'大型株',color:'#3b82f6',note:'機関投資家も多く安定',level:'中長期向き・安定'};
  if(mc>=3e10)return{label:'中型株',color:'#10b981',note:'バランス型。中長期向き',level:'中長期向き・標準'};
  if(mc>=5e9) return{label:'小型株',color:'#f59e0b',note:'流動性に注意。中〜上級者向き',level:'上級者向き・注意'};
  return{label:'超小型株',color:'#ef4444',note:'売買困難な場合あり。上級者専用',level:'上級者専用・高リスク'};
}
function pbrZone(pbr){
  if(pbr<0.3) return{label:'超割安注意',color:'#ef4444',note:'バリュートラップの可能性が高い'};
  if(pbr<0.5) return{label:'要観察',color:'#f59e0b',note:'割安だが業績確認が必要'};
  if(pbr<=3)  return{label:'標準圏 ✓',color:'#10b981',note:'一般的な評価範囲（安心帯）'};
  if(pbr<=5)  return{label:'やや割高',color:'#f59e0b',note:'高成長期待が織り込まれている'};
  return{label:'割高圏',color:'#ef4444',note:'高成長が継続しないと危険'};
}
function roaStability(roas){
  const valid=roas.filter(v=>v>0);
  if(valid.length<3)return{label:'データ不足',color:'#6b7280',std:null};
  const mean=valid.reduce((a,b)=>a+b,0)/valid.length;
  const std=Math.sqrt(valid.reduce((a,v)=>a+(v-mean)**2,0)/valid.length);
  if(std<1.5)return{label:'高安定 ✓',color:'#10b981',std:Math.round(std*10)/10};
  if(std<4)  return{label:'標準',color:'#eab308',std:Math.round(std*10)/10};
  return{label:'変動大',color:'#ef4444',std:Math.round(std*10)/10};
}
function liquidityRisk(mc){
  if(mc>=1e11)return{label:'流動性 十分',color:'#10b981',note:'大口の売買も問題なし'};
  if(mc>=3e10)return{label:'流動性 普通',color:'#eab308',note:'通常の売買は問題なし'};
  if(mc>=5e9) return{label:'流動性 注意',color:'#f59e0b',note:'大量注文でスリッページに注意'};
  return{label:'流動性 高リスク',color:'#ef4444',note:'売買が成立しにくい場合あり'};
}

// ══ 財務キャッシュの陳腐化判定 ════════════════════════════════════
// 最新FYレコードのBPSが空（＝通期予想の枠のみ）で、かつ期末から
// STALE_DAYS 経過していれば「本決算が到達しているはず」と判断する。
const STALE_DAYS=150;
function isFinsStale(stmts){
  if(!stmts||!stmts.length)return false;
  const fys=stmts.filter(s=>s.CurPerType==="FY"&&s.CurFYEn);
  if(!fys.length)return false;
  const latest=fys[fys.length-1];
  if(safe(latest.BPS)>0)return false;              // 実績あり → 最新
  const end=new Date(latest.CurFYEn+"T00:00:00Z");
  if(isNaN(end))return false;
  const days=(Date.now()-end.getTime())/86400000;
  return days>=STALE_DAYS;
}

// ══ 詳細パネル ══════════════════════════════════════════════════
async function loadDetail(code,screened){
  activeCode=code;
  document.getElementById("d-empty").classList.add("hidden");
  const dc=document.getElementById("d-content");
  dc.classList.remove("hidden");
  dc.innerHTML='<div class="loading-wrap" style="padding:40px"><div class="spinner"></div><div class="loading-text">取得中\u2026</div></div>';
  try{if(chart)chart.destroy();}catch(e){}
  chart=null;
  detailLoading=true;  // BG競合を回避
  try{
    const myCode=code;
    const info=(masterCache||[]).find(s=>s.Code===code)||{};
    let stmts;
    // BGで最近確認済みの銘柄は、本決算未到達（isFinsStale）でも取り直さない
    const _recent=typeof isCheckedRecently==="function"&&isCheckedRecently(code);
    if(finsCache[code]&&finsCache[code].length&&(_recent||!isFinsStale(finsCache[code]))){
      stmts=finsCache[code];
    }else{
      const _stale=finsCache[code]&&finsCache[code].length;
      if(_stale){
        dc.innerHTML='<div class="loading-wrap" style="padding:40px"><div class="spinner"></div><div class="loading-text">決算更新を確認中\u2026（約14秒）</div></div>';
        delete condCache[code];
        if(typeof saveCondCache==="function")saveCondCache();
      }
      const fr=await fetch(`${PROXY}/proxy/fins?code=${code}`+(_stale?"&force=1":"")).then(r=>r.json());
      if(activeCode!==myCode){detailLoading=false;return;}
      stmts=Array.isArray(fr.data)?fr.data:(fr.data?[fr.data]:[]);
      finsCache[code]=stmts;
      if(typeof markFinsChecked==="function")markFinsChecked(code);  // 確認日を記録
    }
    // 株価取得: キャッシュ優先・空なら最大2回リトライ（稀な取得失敗対策）
    let quotes=[];
    if(detailPriceCache[code]&&detailPriceCache[code].length){
      quotes=detailPriceCache[code];
    }else{
      for(let attempt=0;attempt<2;attempt++){
        try{
          const pr=await fetch(`${PROXY}/proxy/prices?code=${code}`).then(r=>r.json());
          if(activeCode!==myCode){detailLoading=false;return;}
          quotes=pr.data||[];
          if(quotes.length){detailPriceCache[code]=quotes;break;}
        }catch(e){}
        if(attempt===0)await new Promise(r=>setTimeout(r,600));  // 0.6秒待ってリトライ
      }
    }
    freshCodes.add(code);  // 閲覧済み → 明るく表示

    // 株価は一覧の基準日の終値を優先（α値を銘柄間で比べるため日付をそろえる）
    const latestQ=quotes.length?quotes[quotes.length-1]:{};
    const latestPrice=safe(latestQ.C||latestQ.Close);
    const _bq=screeningPrices&&screeningPrices[code];
    const basePrice=_bq?safe(_bq.AdjC||_bq.Close||_bq.C||_bq.AdjustmentClose):0;  // 一覧と同じく調整後終値を優先
    const price=basePrice>0?basePrice:(screened?screened.price:(latestPrice||0));
    // 指標計算は theory.js の共通関数（一覧と同じ結果になる）
    const m=calcStockMetrics(stmts,price,(_bq&&basePrice>0)?safe(_bq.MktCap):0)||
      {bps:0,eq:0,shares:0,fEps:0,fSrc:"",roa:0,pbr:1,div:0,t:calcTheory(0,0,0,0,1),alpha:null};
    const {bps,eq,shares,pbr,div,t}=m;
    const fEpsRaw=m.fEps,roaRaw=m.roa,a=m.alpha;
    const tDisplay=t;
    const lv  =levelOf(a);
    const div4=div>0?Math.round(div/0.04):0;
    const vt  =price>0&&pbr<0.3&&(a??0)>100;
    const marketCap=price*shares;
    const priceHist=getSplitAdjustedHistory(quotes).slice(-504);
    const quoteByDate={};
    quotes.forEach(q=>quoteByDate[(q.Date||"").slice(0,10)]=q);
    const splitEvents=[];
    const sortedPH=priceHist.slice().sort((a,b)=>a.date.localeCompare(b.date));
    for(let i=1;i<sortedPH.length;i++){
      const cur=sortedPH[i],prev=sortedPH[i-1];
      const curOrig =parseFloat((quoteByDate[cur.date] ||{}).Close||(quoteByDate[cur.date] ||{}).C||0);
      const prevOrig=parseFloat((quoteByDate[prev.date]||{}).Close||(quoteByDate[prev.date]||{}).C||0);
      if(curOrig>0&&prevOrig>0&&cur.close>0&&prev.close>0){
        const curF=curOrig/cur.close,prevF=prevOrig/prev.close;
        if(prevF>1.05&&curF<1.05&&prevF/curF>1.5){const f=Math.round(prevF);if(f>=2)splitEvents.push({date:cur.date,factor:f});}
      }
    }
    function getCumSplitFactor(pDate){let cum=1;splitEvents.forEach(ev=>{if(ev.date>pDate)cum*=ev.factor;});return cum;}
    const qNumMap={'1Q':1,'2Q':2,'3Q':3,'FY':4};
    function approxPeriodEnd(s){
      const fy=new Date((s.CurFYEn||"2000-01-01")+"T00:00:00Z");
      fy.setMonth(fy.getMonth()-(4-(qNumMap[s.CurPerType]||4))*3);return fy;
    }
    function effectiveDate(s){
      const disc=(s.DisclosureDate||"").slice(0,10);
      return disc>="2000-01-01"?disc:approxPeriodEnd(s).toISOString().slice(0,10);
    }
    const allBps=stmts.filter(s=>parseFloat(s.BPS||0)>0);
    const fyRecs=allBps.filter(s=>s.CurPerType==="FY").slice(-8);
    const qRecs =allBps.filter(s=>['1Q','2Q','3Q'].includes(s.CurPerType)).slice(-6);
    const histRecs=[...fyRecs,...qRecs].sort((a,b)=>approxPeriodEnd(a)-approxPeriodEnd(b));
    const chartHistRecs=[...allBps].sort((a,b)=>approxPeriodEnd(a)-approxPeriodEnd(b));

    function buildHistArray(recs){
      const out=[];
      recs.forEach(s=>{
        const _bps=safe(s.BPS),_ta=safe(s.TA),_eq=safe(s.EqAR),_eqN=_eq>1?_eq/100:_eq;
        const _op=safe(s.OdP||s.OP),_ns=safe(s.Sales),_sh=safe(s.ShOutFY);
        const _fOp=safe(s.FOdP||s.FOP||s.NxFOdP||s.NxFOP);
        const _div=safe(s.FDivAnn||s.FDivFY||s.DivAnn||s.NxFDivAnn);
        const isFY=s.CurPerType==="FY",qNum=qNumMap[s.CurPerType]||4;
        const _annualOp=qNum<4?_op*(4/qNum):_op,_roa=_annualOp>0&&_ta>0?_annualOp/_ta:0;
        const _fOpEff=isFY?(_fOp>0?_fOp:_op):(_fOp>0?_fOp:_annualOp),_isFcast=_fOp>0;
        const _fEps=_fOpEff>0&&_sh>0?_fOpEff*.7/_sh:0;
        const _opU=Math.max(_fOp,isFY?_op:_annualOp),_fEpsU=_opU>0&&_sh>0?_opU*.7/_sh:0;
        const _t=calcTheory(_bps,_fEps,_roa,_eqN,1),_tU=calcTheory(_bps,_fEpsU,_roa,_eqN,1);
        const pEnd=approxPeriodEnd(s),pEndStr=pEnd.toISOString().slice(0,10);
        const periodLabel=isFY?(s.CurFYEn||"").slice(0,7):pEnd.toISOString().slice(0,7)+" ("+s.CurPerType+")";
        const sf=getCumSplitFactor(pEndStr),splitNote=sf>1?"÷"+sf:"";
        const fEpsNote=(isFY?(_isFcast?"":"実"):(_isFcast?"予":"推"))+splitNote;
        out.push({
          period:periodLabel,effectivePeriod:effectiveDate(s),isFY,perType:s.CurPerType||"FY",
          theory:Math.round(_t.theory/sf),upper:Math.round(_tU.upper/sf),
          bps:Math.round(_bps/sf),fEps:Math.round(_fEps/sf*10)/10,fEpsNote,
          roa:Math.round(_roa*1000)/10,eq:Math.round(_eqN*1000)/10,
          sales:Math.round(_ns/1e8*10)/10,opProfit:Math.round(_op/1e8*10)/10,
          div:Math.round(_div/sf*10)/10,div4:_div>0?Math.round(_div/0.04/sf):0,
          opm:_ns>0?Math.round(_op/_ns*1000)/10:null
        });
      });
      return out;
    }
    const hist=buildHistArray(histRecs),chartHist=buildHistArray(chartHistRecs);
    const dObj={
      info,code,price,latestPrice,screeningDate,t:tDisplay,a,lv,lcolor:LCOLOR[lv]||"#6b7280",
      bps,fEps:Math.round(fEpsRaw*10)/10,roa:Math.round(roaRaw*1000)/10,
      eq:Math.round(eq*1000)/10,pbr:Math.round(pbr*100)/100,
      div,div4,divYield:div>0&&price>0?Math.round(div/price*10000)/100:0,
      hist,chartHist,priceHist,vt,marketCap,shares
    };
    renderDetail(dObj);
    if(typeof computeConditions==="function"){
      try{const cond=computeConditions(dObj);condCache[code]=cond;if(typeof saveCondCache==="function")saveCondCache();renderConditionBlock(code,cond);updateRowBadge(code);}
      catch(e){console.warn("[COND]",e);}
    }
    try{
      const sh=calcSharpe(priceHist);
      sharpeCache[code]=sh;  // nullでも「計算済み・データ不足」として保持
      saveSharpeCache();
      if(typeof updateRowSharpe==="function")updateRowSharpe(code);
      if(typeof renderSharpeBlock==="function")renderSharpeBlock(sh);
    }catch(e){console.warn("[SHARPE]",e);}
    // リストの該当行を標準の明るさに戻す（閲覧済み）
    const _tr=document.querySelector('#results-tbody tr[data-code="'+code+'"]');
    if(_tr)_tr.style.opacity="";
    // 現在株価の⭐バーを取得（チャートと完全分離・setTimeoutでイベントループ後）
    const _maxB=Math.max(dObj.price,dObj.t.theory,dObj.t.upper,1);
    const _theory=dObj.t.theory,_jq=dObj.price,_c=code;
    setTimeout(function(){try{fetchRTBar(_c,_maxB,_theory,_jq);}catch(e){}},0);
  }catch(e){
    document.getElementById("d-content").innerHTML=`<div class="empty-detail">エラー: ${e.message}</div>`;
  }finally{
    detailLoading=false;
  }
}

// ══ 現在株価を横バーに⭐でプロット（Yahoo Finance・チャート非干渉） ══════
async function fetchRTBar(code,maxB,theory,jqPrice){
  const body=document.getElementById("trend-body");
  try{
    const r=await fetch(PROXY+"/proxy/realtime?codes="+code+"&trend=1");
    const d=await r.json();
    const rt=(d.data||{})[code];
    if(!rt||!rt.price){if(body)body.innerHTML='<span class="ms">現在株価を取得できませんでした</span>';return;}
    // 「株価」バー（J-Quants基準日＝約90日前）の上に現在地の⭐を重ねる
    const star=document.getElementById("rt-bar-star");
    const bg=document.getElementById("px-bar-bg");
    if(star&&bg){
      const pos=Math.min(100,Math.round(rt.price/maxB*100));
      star.style.left=pos+"%";
      star.style.display="";
      bg.dataset.tip="⭐ 現在株価 ¥"+fmtPrice(rt.price)+(rt.isPrev?"（前回終値）":"")+"&#10;Yahoo Finance の参考値。バーは約90日前（J-Quants基準日）の株価";
      bg.dataset.tip=bg.dataset.tip.replace("&#10;","\n");
    }
    if(body)renderTrendBlock(body,rt);
    renderSplitNote(rt,jqPrice);
    // 基準日（約90日前）の株価からの騰落率
    const _chg=document.getElementById("trend-chg");
    if(_chg&&jqPrice>0){
      const p=Math.round((rt.price-jqPrice)/jqPrice*100);
      _chg.textContent="（"+(p>0?"+":"")+p+"%）";
      _chg.style.color=p<0?"var(--red)":p>0?"var(--green)":"";
      _chg.dataset.tip="基準日（"+(screeningDate||"—")+"）の株価 ¥"+fmtPrice(jqPrice)+" からの騰落率";
    }
  }catch(e){
    // 取得失敗時は⭐・トレンドを表示しない（チャート等に影響なし）
    if(body)body.innerHTML='<span class="ms">現在株価を取得できませんでした</span>';
  }
}

// 基準日より後の株式分割を注記（Yahooの分割情報）。
// 基準日の株価 ÷ 現在値 が分割比に近ければ J-Quants 未反映（株価・BPS等は分割前の基準のまま）
// 未反映のときだけ短く出す（反映済み・基準日不明のときは出さない）
function renderSplitNote(rt,basePrice){
  const el=document.getElementById("split-note");
  if(!el)return;
  el.textContent="";
  const bd=screeningDate;
  if(!bd)return;  // スクリーニング完了前は基準日が無く判定できない
  const after=(rt.splits||[]).filter(function(s){return s.date>bd&&s.num>0&&s.den>0;});
  if(!after.length)return;
  const f=after.reduce(function(p,s){return p*s.num/s.den;},1);
  const r=basePrice>0&&rt.price>0?basePrice/rt.price:1;
  const unreflected=Math.abs(Math.log(r)-Math.log(f))<Math.abs(Math.log(r));
  if(!unreflected)return;
  const label=after.map(function(s){return s.date+" 1→"+Number((s.num/s.den).toFixed(2));}).join("、");
  el.textContent="✂1→"+Number(f.toFixed(2))+"未反映";
  el.dataset.tip="基準日（"+bd+"）より後に株式分割（"+label+"）。\nJ-Quants未反映のため、株価・BPS・理論株価等は分割前の基準（α値は正しい）";
}

// 株探のトレンド表示に相当（移動平均線の向き＋乖離率・Yahoo現在値ベース）
function renderTrendBlock(body,rt){
  const tr=rt.trend||{};
  const tp=document.getElementById("trend-price");
  if(tp)tp.textContent="¥"+fmtPrice(rt.price);
  const pv=document.getElementById("trend-prev");
  if(pv)pv.textContent=rt.isPrev?"（前回終値）":"";
  const lbl={5:"目先",25:"短期",75:"中期",200:"長期"};
  body.innerHTML=[5,25,75,200].map(function(n){
    const t=tr[String(n)];
    if(!t){
      return '<div style="flex:1;text-align:center"><div style="font-size:10px;color:var(--muted)">'+lbl[n]+'</div>'
        +'<div style="font-size:18px;line-height:30px;color:var(--muted)">—</div>'
        +'<div style="font-size:10px;color:var(--muted)">'+n+'日線</div></div>';
    }
    const arrow={up:"↗",down:"↘",flat:"→"}[t.dir]||"→";
    const col=t.dir==="up"?"var(--green)":t.dir==="down"?"var(--red)":"var(--muted)";
    // 色は矢印（平均線の向き）だけに持たせる。乖離率は符号で読めるので通常色（色が食い違って見えるため）
    const dc="inherit";
    return '<div style="flex:1;text-align:center" data-tip="'+n+'日移動平均 ¥'+fmtPrice(t.ma)+'">'
      +'<div style="font-size:10px;color:var(--muted)">'+lbl[n]+'</div>'
      +'<div style="font-size:16px;line-height:24px;width:26px;margin:2px auto;color:'+col+';border:1.5px solid '+col+';border-radius:5px">'+arrow+'</div>'
      +'<div style="font-size:10px;color:var(--muted)">'+n+'日線</div>'
      +'<div style="font-size:11px;font-weight:700;color:'+dc+'">'+(t.dev>=0?"+":"")+Number(t.dev).toFixed(2)+'%</div>'
      +'</div>';
  }).join("");
}

function renderDetail(d){
  const dc=document.getElementById("d-content");
  const ac=(d.a??0)>=0?"var(--green)":"var(--red)";
  const maxB=Math.max(d.price,d.t.theory,d.t.upper,1);
  const pct=v=>Math.round(v/maxB*100);
  const watched=(typeof isWatchedAny==="function")?isWatchedAny(d.code):isWatched(d.code);
  const sz=d.marketCap>0?classifySize(d.marketCap):null;
  const pz=pbrZone(d.pbr);
  const roas=d.hist.map(h=>h.roa).filter(v=>v>0);
  const rs=roaStability(roas);
  const lq=d.marketCap>0?liquidityRisk(d.marketCap):null;
  const mcDisplay=d.marketCap>0?(d.marketCap>=1e12
    ?(Math.round(d.marketCap/1e11)/10).toFixed(1)+"兆円"
    :Math.round(d.marketCap/1e8).toLocaleString()+"億円"):"—";

  dc.innerHTML=`
<div class="detail-header">
  <div>
    <div class="d-code">${d.code}</div>
    <div class="d-name">${d.info.CoName||""}</div>
    <div class="d-sub">${d.info.MktNm||""} ／ ${d.info.S33Nm||""}</div>
  </div>
  <div style="display:flex;flex-direction:column;align-items:flex-end;gap:6px">
    <button class="close-btn" id="close-detail">✕</button>
    <button class="watch-btn${watched?" watched":""}" id="watch-btn">${watched?"★ リスト編集":"☆ リスト登録"}</button>
  </div>
</div>
<div class="ext-links">
  <button class="ext-link" id="refetch-btn" style="cursor:pointer;background:none" data-tip="この銘柄の財務データだけを再取得します（約14秒）。&#10;決算発表後に最新の実績値へ更新したいときに使用">🔄 財務再取得</button>
  <span style="font-size:11px;color:var(--muted);align-self:center;flex-shrink:0">外部リンク:</span>
  <a class="ext-link" href="https://irbank.net/${d.code.slice(0,4)}/results" target="_blank"
    data-tip="IR Bank: 過去10年の財務データを無料閲覧（最も詳細）">📊 IR Bank</a>
  <a class="ext-link" href="https://kabutan.jp/stock/?code=${d.code.slice(0,4)}" target="_blank"
    data-tip="株探: 決算・ニュース・チャートを確認">📈 株探</a>
  <a class="ext-link" href="https://finance.yahoo.co.jp/quote/${d.code.slice(0,4)}.T" target="_blank"
    data-tip="Yahoo!ファイナンス: 株価・指標・掲示板">💹 Yahoo!</a>
  <a class="ext-link" href="https://minkabu.jp/stock/${d.code.slice(0,4)}" target="_blank"
    data-tip="みんかぶ: 予想・目標株価・口コミ">👥 みんかぶ</a>
  <a class="ext-link" href="https://www.release.tdnet.info/inbs/I_main_00.html?code=${d.code}" target="_blank"
    data-tip="TDnet: 決算短信・有価証券報告書の原本（適時開示）">📄 適時開示</a>
</div>
${d.vt?`<div class="vt-banner" data-tip="PBR ${fmtPbr(d.pbr)}倍かつα値 +${fmtPct1(d.a??0)}%。市場が割安と評価しない何らかの理由がある可能性があります。&#10;業績悪化・財務リスク・業界衰退など。IR Bankで過去10年の実績を確認してください。">
  ⚠️ <strong>バリュートラップ注意！</strong> PBR ${fmtPbr(d.pbr)}倍 × α値 +${fmtPct1(d.a??0)}%
  <span style="color:#fca5a5;margin-left:8px;font-size:11px">→ 市場が割安と見なさない要因がある可能性。業績・財務の詳細確認を推奨</span>
</div>`:""}
<div class="metric-grid">
  <div class="mc hl">
    <div class="ml">株価（基準日: ${d.screeningDate||"―"}）</div>
    <div class="mv">¥${fmtPrice(d.price)}</div>
    <div class="ms">PBR: ${fmtPbr(d.pbr)}倍${d.latestPrice&&d.latestPrice!==d.price?` ／ 参考最新: <span style="color:var(--amber)">¥${fmtPrice(d.latestPrice)}</span>`:""}</div>

  </div>
  <div class="mc hl">
    <div class="ml">α値（割安度）</div>
    <div class="mv" style="color:${ac}">${fmtAlpha(d.a??0)}%</div>
    <div class="ms"><span class="lbadge" style="background:${d.lcolor}">${d.lv}</span></div>
  </div>
  <div class="mc"><div class="ml">理論株価</div><div class="mv" style="color:var(--gold)">¥${fmtPrice(d.t.theory)}</div>
    <div class="ms">資産:¥${fmtPrice(d.t.asset)} ＋ 事業:¥${fmtPrice(d.t.business)}</div></div>
  <div class="mc"><div class="ml">上限株価</div><div class="mv" style="color:var(--amber)">¥${fmtPrice(d.t.upper)}</div>
    <div class="ms">割高ライン目安</div></div>
  <div class="mc"><div class="ml">ROA</div>
    <div class="mv ${d.roa>=5?"pos":d.roa<2?"neg":""}">${fmtPct1(d.roa)}%</div>
    <div class="ms">事業効率性</div></div>
  <div class="mc"><div class="ml">自己資本比率</div>
    <div class="mv ${d.eq>=50?"pos":d.eq<30?"neg":""}">${fmtPct1(d.eq)}%</div>
    <div class="ms">財務健全性</div></div>
  <div class="mc"><div class="ml">BPS（1株純資産）</div><div class="mv">${fmtPrice(d.bps)}</div>
    <div class="ms">解散価値の基準</div></div>
  <div class="mc"><div class="ml">予想EPS（はっしゃん式）</div><div class="mv">${fmtEps(d.fEps)}</div>
    <div class="ms">予想経常利益×0.7÷株式数</div></div>
  ${d.div>0?`<div class="mc"><div class="ml">配当（年間）</div>
    <div class="mv" style="color:var(--accent)">¥${d.div}</div>
    <div class="ms">利回り: ${fmtPct1(d.divYield)}%</div></div>
  <div class="mc"><div class="ml">配当4%ライン</div><div class="mv">¥${fmtPrice(d.div4)}</div>
    <div class="ms">長期保有の目安</div></div>`:""}
  <div class="mc" id="sharpe-card" data-tip="シャープレシオ = (年率リターン − 無リスク金利1.0%) ÷ 年率標準偏差&#10;過去最大2年の株価データから算出。1.0以上で良好、2.0以上で優秀とされる目安">
    <div class="ml">シャープレシオ（2年・年率）</div>
    <div class="mv" id="sharpe-val">計算中…</div>
    <div class="ms" id="sharpe-sub"></div>
  </div>
  <div class="mc" id="trend-card" style="display:flex;align-items:flex-end;gap:8px" data-tip="株価トレンド（株探の表示に相当）&#10;矢印＝移動平均線の向き（前日比）／％＝現在株価の移動平均からの乖離率&#10;Yahoo Finance の過去1年の日足から算出">
    <div id="trend-body" style="display:flex;gap:2px;flex:1"><span class="ms">取得中…</span></div>
    <div style="flex-shrink:0">
      <div class="ml">株価トレンド</div>
      <div class="ml" style="margin-bottom:0">現在<span id="trend-chg" style="margin-left:4px"></span><span id="trend-prev" style="margin-left:4px"></span><span id="split-note" style="margin-left:4px;color:var(--amber)"></span></div>
      <div class="mv" id="trend-price">—</div>
      <div class="ms">乖離率</div>
    </div>
  </div>
</div>
<div class="size-wrap">
  <h4 style="margin:0 0 8px;font-size:12px;color:var(--muted)">株規模・投資難易度</h4>
  <div class="size-grid">
    ${sz?`<div class="size-item" data-tip="時価総額（株価×発行株数）による規模分類。&#10;大型株: 1兆円以上 / 中型株: 300億〜1兆円 / 小型株: 50〜300億円 / 超小型株: 50億円未満&#10;${sz.note}">
      <span class="size-badge" style="background:${sz.color}22;color:${sz.color};border:1px solid ${sz.color}44">${sz.label}</span>
      <div><div style="font-size:11px;color:var(--muted)">時価総額: ${mcDisplay}</div>
      <div style="font-size:11px;color:var(--muted)">${sz.level}</div></div></div>`:""}
    ${lq?`<div class="size-item" data-tip="流動性リスク（時価総額ベース）。&#10;${lq.note}&#10;流動性が低いと希望価格での売買が困難になる場合があります">
      <span class="size-badge" style="background:${lq.color}22;color:${lq.color};border:1px solid ${lq.color}44">${lq.label}</span>
      <div style="font-size:11px;color:var(--muted)">${lq.note}</div></div>`:""}
    <div class="size-item" data-tip="PBR安心度: PBR（株価純資産倍率）の評価ゾーン。&#10;0.5〜3倍が一般的に安全圏。0.3未満はバリュートラップリスク。3倍超は成長期待&#10;${pz.note}">
      <span class="size-badge" style="background:${pz.color}22;color:${pz.color};border:1px solid ${pz.color}44">PBR: ${pz.label}</span>
      <div style="font-size:11px;color:var(--muted)">${pz.note}</div></div>
    <div class="size-item" data-tip="業績安定度: ROAの標準偏差（過去${roas.length}期分）。&#10;低いほど業績が安定していて予測しやすい。&#10;1.5%未満: 高安定 / 1.5〜4%: 標準 / 4%超: 変動大${rs.std!==null?" (σ="+rs.std+"%)":""}">
      <span class="size-badge" style="background:${rs.color}22;color:${rs.color};border:1px solid ${rs.color}44">業績安定: ${rs.label}</span>
      <div style="font-size:11px;color:var(--muted)">${rs.std!==null?"ROA変動 ±"+rs.std+"% ("+roas.length+"期)":roas.length+"期のデータ"}</div></div>
  </div>
</div>
<div class="bar-wrap"><h4>株価水準イメージ</h4>
  <div class="bar-row">
    <span class="bar-lbl" style="color:var(--muted)" data-tip="J-Quantsの最新利用可能日の終値（約90日前）。⭐は現在株価">株価</span>
    <div class="bar-bg" id="px-bar-bg" style="position:relative;overflow:visible"><div class="bar-fill" style="width:${pct(d.price)}%;background:var(--accent)"></div>
      <span id="rt-bar-star" style="position:absolute;top:50%;left:0;transform:translate(-50%,-50%);font-size:14px;line-height:1;display:none;pointer-events:none;z-index:3;text-shadow:0 0 3px rgba(0,0,0,.7)">⭐</span></div>
    <span class="bar-val" style="color:var(--accent)">¥${fmtPrice(d.price)}</span>
  </div>
  <div class="bar-row">
    <span class="bar-lbl" style="color:var(--gold)" data-tip="はっしゃん式による理論上の適正株価">理論株価</span>
    <div class="bar-bg"><div class="bar-fill" style="width:${pct(d.t.theory)}%;background:var(--gold)"></div></div>
    <span class="bar-val" style="color:var(--gold)">¥${fmtPrice(d.t.theory)}</span>
  </div>
  <div class="bar-row">
    <span class="bar-lbl" style="color:var(--amber)" data-tip="実績利益ベースで事業価値を最大評価した上限価格">上限株価</span>
    <div class="bar-bg"><div class="bar-fill" style="width:${pct(d.t.upper)}%;background:var(--amber)"></div></div>
    <span class="bar-val" style="color:var(--amber)">¥${fmtPrice(d.t.upper)}</span>
  </div>
  ${d.div4>0?`<div class="bar-row">
    <span class="bar-lbl" style="color:var(--accent)" data-tip="配当利回りが4%になる株価">配当4%</span>
    <div class="bar-bg"><div class="bar-fill" style="width:${pct(d.div4)}%;background:var(--accent)"></div></div>
    <span class="bar-val" style="color:var(--accent)">¥${fmtPrice(d.div4)}</span>
  </div>`:""}
</div>
<div class="chart-wrap">
  <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px">
    <h4 style="margin:0">株価推移（過去2年・分割調整済み）
      <span style="font-size:10px;color:var(--muted)">— 株価 &nbsp;— 理論株価 &nbsp;— 上限株価${d.div>0?` &nbsp;<span style="color:#ef4444">— 配当利回り(右軸)</span>`:""}</span>
    </h4>
    <div class="chart-toggle">
      <button id="yscale-all" class="${chartScaleMode==='all'?'active':''}">全体</button>
      <button id="yscale-price" class="${chartScaleMode==='price'?'active':''}">株価基準</button>
    </div>
  </div>
  <canvas id="price-chart" height="160"></canvas>
</div>
${d.hist.length?`<div class="hist-wrap"><h4>財務履歴</h4>
  <table class="hist-tbl"><thead><tr>
    <th data-tip="FY=通期決算（実績）&#10;1Q/2Q/3Q=四半期報告（当期年間予想ベース）">期</th>
    <th data-tip="はっしゃん式理論株価（PBR=1基準）">理論株価</th>
    <th>BPS</th>
    <th data-tip="予=当期年間予想 実=実績OdP 推=FOdP無・年率換算推計">予想EPS</th>
    <th>ROA%</th><th>自己資本比率%</th><th>売上(億)</th><th>経常利益(億)</th><th>営業利益率%</th>
  </tr></thead><tbody>
  ${d.hist.map(h=>`<tr class="${h.isFY?"":"hist-q-row"}">
    <td style="${h.isFY?"":"color:var(--muted);font-size:12px"}">${h.period}</td>
    <td style="color:${h.isFY?"var(--gold)":"#a07830"}">¥${fmtPrice(h.theory)}</td>
    <td>${fmtPrice(h.bps)}</td>
    <td>${fmtEps(h.fEps)}${h.fEpsNote?`<span style="color:var(--muted);font-size:9px;margin-left:2px">(${h.fEpsNote})</span>`:""}</td>
    <td class="${h.roa>=5?"pos":h.roa<2?"neg":""}">${fmtPct1(h.roa)}%</td>
    <td class="${h.eq>=50?"pos":h.eq<30?"neg":""}">${fmtPct1(h.eq)}%</td>
    <td>${h.sales}</td>
    <td class="${h.opProfit>0?"pos":"neg"}">${h.opProfit}</td>
    <td class="${h.opm!==null?(h.opm>=10?"pos":h.opm<5?"neg":""):""}">${h.opm!==null?fmtPct1(h.opm)+"%":"—"}</td>
  </tr>`).join("")}
  </tbody></table></div>`:""}
<div id="cond-block"></div>
<div style="height:24px"></div>`;

  document.getElementById("close-detail").addEventListener("click",closeDetail);
  const _rfBtn=document.getElementById("refetch-btn");
  if(_rfBtn)_rfBtn.addEventListener("click",async function(){
    _rfBtn.disabled=true;_rfBtn.textContent="🔄 取得中…";
    try{
      const r=await fetch(PROXY+"/proxy/fins?code="+d.code+"&force=1");
      const j=await r.json();
      if(j.error)throw new Error(j.error);
      finsCache[d.code]=j.data||[];
      if(typeof markFinsChecked==="function")markFinsChecked(d.code);  // 確認日を記録
      delete condCache[d.code];
      if(typeof saveCondCache==="function")saveCondCache();
      loadDetail(d.code,null);
    }catch(e){
      _rfBtn.disabled=false;_rfBtn.textContent="🔄 再取得失敗";
      console.warn("[REFETCH]",e);
    }
  });
  document.getElementById("watch-btn").addEventListener("click",(e)=>{
    if(typeof openWatchPicker==="function"){
      openWatchPicker(d.code,d.info,e.currentTarget);
    }else{
      toggleWatch(d.code,d.info);
      const w=isWatched(d.code);
      const btn=document.getElementById("watch-btn");
      btn.textContent=w?"★ 登録解除":"☆ ウォッチ登録";
      btn.classList.toggle("watched",w);
    }
  });
  currentDetailData=d;
  ["yscale-all","yscale-price"].forEach(id=>{
    const el=document.getElementById(id);
    if(el)el.addEventListener("click",()=>{
      chartScaleMode=id==="yscale-all"?"all":"price";
      document.getElementById("yscale-all").classList.toggle("active",chartScaleMode==="all");
      document.getElementById("yscale-price").classList.toggle("active",chartScaleMode==="price");
      buildChart(currentDetailData,chartScaleMode);
    });
  });
  buildChart(d,chartScaleMode);
}
