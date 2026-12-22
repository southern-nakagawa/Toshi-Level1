// ══ はっしゃん式理論株価 ══════════════════════════════════════════
function eqRate(eq){return eq>=.8?.8:eq>=.67?.75:eq>=.5?.7:eq>=.33?.65:eq>=.1?.6:.5}
function lev(eq){return 1/Math.min(1,Math.max(.66,eq+.33))}
function riskRate(pbr){
  if(pbr>=.5)return 0;if(pbr>=.41)return .2;if(pbr>=.34)return .33;
  if(pbr>=.25)return .5;if(pbr>=.21)return .66;
  if(pbr>=.04)return .75+((.20-pbr)/.16*.20);return .975}
function calcTheory(bps,fEps,roa,eq,pbr){
  const av=bps*eqRate(eq);
  const bv=fEps>0&&roa>0?15*fEps*Math.min(roa,.3)*10*lev(eq):0;
  const t=Math.max(0,(av+bv)*(1-riskRate(pbr)));
  return{theory:Math.round(t),upper:Math.round(av+bv*2),asset:Math.round(av),business:Math.round(bv)}}
function calcAlpha(t,p){return p>0?Math.round((t-p)/p*1000)/10:null}
function levelOf(a){
  if(a===null)return"不明";if(a>100)return"超割安";if(a>50)return"割安";
  if(a>10)return"準割安";if(a>-10)return"適正";if(a>-30)return"準割高";
  if(a>-50)return"割高";return"超割高"}
const LCOLOR={超割安:"#10b981",割安:"#34d399",準割安:"#6ee7b7",適正:"#94a3b8",
  準割高:"#fbbf24",割高:"#f97316",超割高:"#ef4444",不明:"#6b7280"};
function safe(v,d=0){const n=parseFloat(v);return isNaN(n)?d:n}

// ══ 数値フォーマット統一 ══════════════════════════════════════════
const fmtPrice = v => Math.round(v).toLocaleString();
const fmtAlpha = v => (v>=0?"+":"")+Number(v).toFixed(1);
const fmtPct1  = v => Number(v).toFixed(1);
const fmtEps   = v => Number(v).toFixed(1);
const fmtPbr   = v => Number(v).toFixed(2);

// ══ 銘柄指標の共通計算（一覧・詳細パネル上部で共用） ════════════════
// 別々に書くと数値がずれるため、理論株価・α値の計算はこの関数に一本化する。
// 基準レコード: BPS>0 の最新レコード（四半期含む）
// 予想経常利益の優先順:
//   基準がFY   → 同じ期の来期予想(NxFOdP/NxFOP)、またはそれより新しい期の今期予想(FOdP/FOP)
//   基準が四半期 → 同じ期の今期予想(FOdP/FOP)
//   どちらも無い → 実績の年率換算（fSrc: FYは"実"、四半期は"推"）
// 株式分割（併合）比の判定: 基準日の株数 ÷ 基準レコードの株数 が既知の比に3%以内で一致すれば採用
// 分割は 1.5・2・2.5・3…100倍（複数回の分割の組み合わせ 4×2=8 等も含む）、併合は 1/2…1/100
const SPLIT_RATIOS=(function(){
  const a=[1.5,2.5];
  for(let n=2;n<=100;n++){a.push(n);a.push(1/n);}
  return a;
})();
function detectSplitFactor(curShares,recShares){
  if(!(curShares>0)||!(recShares>0))return 1;
  const r=curShares/recShares;
  for(const c of SPLIT_RATIOS){if(Math.abs(r-c)/c<0.03)return c;}
  return 1;
}

// mktCap: 一括株価の時価総額（百万円）。基準日の株数を出して、基準レコード開示後の株式分割を補正する
function calcStockMetrics(stmts,price,mktCap){
  if(!stmts||!stmts.length)return null;
  const valid=stmts.filter(s=>safe(s.BPS)>0);
  if(!valid.length)return null;
  const ls=valid[valid.length-1];
  const lsIdx=stmts.lastIndexOf(ls);
  const curShares=mktCap>0&&price>0?mktCap*1e6/price:0;
  const split=detectSplitFactor(curShares,safe(ls.ShOutFY));
  const bps=safe(ls.BPS)/split,ta=safe(ls.TA),eq=safe(ls.EqAR);
  const eqNorm=eq>1?eq/100:eq;
  const op=safe(ls.OdP||ls.OP);
  const ns=safe(ls.Sales);
  const shares=safe(ls.ShOutFY)*split;
  const q={'1Q':1,'2Q':2,'3Q':3,'FY':4}[ls.CurPerType]||4;
  const annOp=q<4?op*(4/q):op;
  let fOp=0,fSrc="";
  for(let i=stmts.length-1;i>=0&&!fOp;i--){
    const s=stmts[i];
    let v=0,src="";
    if(q===4){
      if(s.CurFYEn>ls.CurFYEn){v=safe(s.FOdP||s.FOP);src="予";}
      else if(s.CurFYEn===ls.CurFYEn){v=safe(s.NxFOdP||s.NxFOP);src="来";}
    }else if(s.CurFYEn===ls.CurFYEn){
      v=safe(s.FOdP||s.FOP);src="予";
    }
    if(v>0){fOp=v;fSrc=src;}
  }
  if(!fOp&&annOp>0){fOp=annOp;fSrc=q===4?"実":"推";}
  const fEps=fOp>0&&shares>0?fOp*.7/shares:0;
  const roa=annOp>0&&ta>0?annOp/ta:0;
  const pbr=bps>0&&price>0?price/bps:1;
  let div=0,divIdx=-1;
  for(let i=stmts.length-1;i>=0;i--){
    const v=safe(stmts[i].FDivAnn||stmts[i].FDivFY||stmts[i].DivAnn||stmts[i].NxFDivAnn);
    if(v>0){div=v;divIdx=i;break;}
  }
  if(split!==1&&div>0){
    if(divIdx<=lsIdx){
      div=div/split;  // 基準レコード以前の配当は分割前の基準
    }else{
      // 新しい開示の予想は分割後の基準で出ていることが多い。基準レコードの実績配当との比で判定
      const ref=safe(ls.DivAnn||ls.FDivAnn);
      if(ref>0){
        const lr=Math.log(ref/div),lf=Math.log(split);
        if(Math.abs(lr-lf)>=Math.abs(lr))div=div/split;  // 分割前の基準に近い → 補正
      }
    }
  }
  const t=calcTheory(bps,fEps,roa,eqNorm,pbr);
  return {ls,bps,ta,eq,eqNorm,op,ns,shares,annOp,fOp,fSrc,fEps,roa,pbr,div,t,split,
          alpha:calcAlpha(t.theory,price)};
}
