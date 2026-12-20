// ══ バックグラウンド収集 ══════════════════════════════════════════
// 方針：一覧の上から順に「財務が未取得」または「最終確認から FRESH_DAYS 日を超えた」銘柄を
// 1件ずつ取り直す（proxy 側で既存キャッシュとマージ・20件ごとに保存）。
// 明るい行＝FRESH_DAYS 日以内に確認済みの銘柄。
const FRESH_DAYS=30;
let finsCheckedAt=(function(){
  try{
    const o=JSON.parse(localStorage.getItem("screener_fins_checked")||"{}");
    return (o&&typeof o==="object")?o:{};
  }catch(e){return {};}
})();
const bgFailed=new Set();  // このセッションで取得に失敗した銘柄（繰り返し叩かない）

function bgTodayStr(){
  const d=new Date();
  return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");
}
function isCheckedRecently(code){
  const s=finsCheckedAt[code];
  if(!s)return false;
  const t=new Date(s+"T00:00:00");
  if(isNaN(t))return false;
  return (Date.now()-t.getTime())/86400000<FRESH_DAYS;
}
function markFinsChecked(code){
  finsCheckedAt[code]=bgTodayStr();
  try{localStorage.setItem("screener_fins_checked",JSON.stringify(finsCheckedAt));}catch(e){}
  freshCodes.add(code);
  if(typeof refreshRow==="function")refreshRow(code);  // 一覧の行を最新の財務で再計算
  if(typeof brightenRow==="function")brightenRow(code);
  if(typeof updateRowBadge==="function")updateRowBadge(code);
}
// 確認日だけで判定する。ETF等は財務が空で返るため、空を条件にすると同じ銘柄を取り直し続ける
function needsRefresh(code){
  return !isCheckedRecently(code);
}

// 明るさは「最近確認した銘柄」から作り直す（以前の、APIなしで明るくした分は引き継がない）
freshCodes=new Set(Object.keys(finsCheckedAt).filter(isCheckedRecently));

// 一覧の表示順 → 一覧に無い銘柄はマスター順
function bgQueue(){
  const seen=new Set(),q=[];
  document.querySelectorAll("#results-tbody tr[data-code]").forEach(function(tr){
    const c=tr.dataset.code;
    if(c&&!seen.has(c)){seen.add(c);q.push(c);}
  });
  if(masterCache)masterCache.forEach(function(s){
    if(!seen.has(s.Code)){seen.add(s.Code);q.push(s.Code);}
  });
  return q;
}

function updateBgUI(){
  const tog=document.getElementById("bg-toggle");
  if(tog)tog.checked=bgEnabled;
  const st=document.getElementById("bg-status");
  if(!st)return;
  if(!bgEnabled){st.textContent="";return;}
  if(!masterCache){st.textContent="BG待機中";return;}
  const remaining=masterCache.filter(s=>needsRefresh(s.Code)&&!bgFailed.has(s.Code)).length;
  if(!remaining){st.style.color="var(--green)";st.textContent="✓ 確認完了";return;}
  st.style.color="var(--muted)";
  st.textContent=bgRunning?`⟳ BG更新中 残${remaining}件`:`◉ BG待機 ${remaining}件`;
}

function startBgIfNeeded(){
  if(!bgEnabled||bgRunning||!masterCache)return;
  bgRunning=true;updateBgUI();
  bgTimer=setTimeout(bgFetchNext,BG_INTERVAL_MS);
}

async function bgFetchNext(){
  if(!bgEnabled||!masterCache){bgRunning=false;updateBgUI();return;}
  if(document.getElementById("screen-btn").disabled||detailLoading){
    bgTimer=setTimeout(bgFetchNext,BG_INTERVAL_MS);return;
  }
  const code=bgQueue().find(c=>!bgFailed.has(c)&&needsRefresh(c));
  if(!code){bgRunning=false;updateBgUI();return;}
  try{
    const r=await fetch(`${PROXY}/proxy/fins?code=${code}&force=1&lazy=1`);
    if(r.status===401){bgRunning=false;updateBgUI();return;}  // 未接続 → 停止
    const d=await r.json();
    if(d.error)throw new Error(d.error);
    finsCache[code]=d.data||[];
    markFinsChecked(code);
    // BG時に計算できる条件を自動評価（API追加なし・③④のみ）
    if(typeof computeConditionsBG==='function'){
      try{computeConditionsBG(code);}catch(e){}
    }
  }catch(e){
    bgFailed.add(code);
    console.warn("[BG] 取得失敗",code,e);
  }
  updateBgUI();
  bgTimer=setTimeout(bgFetchNext,BG_INTERVAL_MS);
}

// BG トグル初期化
(function(){
  const tog=document.getElementById("bg-toggle");
  tog.checked=bgEnabled;
  tog.addEventListener("change",e=>{
    bgEnabled=e.target.checked;
    localStorage.setItem("screener_bg_enabled",bgEnabled);
    if(bgEnabled){startBgIfNeeded();}
    else{clearTimeout(bgTimer);bgRunning=false;}
    updateBgUI();
  });
})();
