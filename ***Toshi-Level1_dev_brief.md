※このブリーフのファイルパス: Toshi-Level1_dev_brief.md（ブリーフ更新パッチは必ずこのパスに当てること）

# 理論株価スクリーナー（Toshi-Level1）— 開発ブリーフ

> **コードネーム:** Toshi-Level1
> **種別:** 個人用ローカルWebアプリ（日本株スクリーニング）
> **更新:** シャープレシオ・現在株価⭐バー・キャッシュ復元・日付自動更新・atomic write 実装後
> **運用ルール:** 開発終わりに Claude が §6・§7 を含む全体更新案を出す → ユーザーがこのファイルに追記保存

---

## 1. プロジェクト概要

「はっしゃん式」理論株価で日本株をスクリーニングする中期投資支援ツール。J-Quants V2 API（Freeプラン・約90日遅延）から財務データを取得し、割安・割高（α値）を判定する。個人利用・検証フェーズ。

- APIキーはメモリのみ保持（ファイル/localStorage保存なし）
- 財務・株価・銘柄マスターは proxy 側 `cache/*.json` に永続化
- フロントはバニラJS（フレームワークなし）、Chart.js のみ外部依存

---

## 2. スタック / 環境

| 項目 | 内容 |
|---|---|
| フロント | バニラ JS + Chart.js 4.4.0（CDN） |
| プロキシ | Flask CORS プロキシ `proxy.py`（127.0.0.1:8765） |
| データ源 | J-Quants V2 API（Free plan、約90日遅延、5 req/min） |
| 現在値 | Yahoo Finance v8 chart API（`yfinance` ライブラリ経由・認証問題回避済み） |
| 永続化 | localStorage（各種キャッシュ）＋ `cache/` 配下 JSON（proxy側） |
| 開発機 | Mac mini / Safari・Chrome / VSCode / Python 3 |
| Git | GitHub Desktop 運用（リモートpushなし、コマンドは最終手段） |
| 起動 | `理論株価スクリーナー.command`（proxy.py起動＋ブラウザを同時に開く） |

---

## 3. 固有の働き方ルール（このアプリ限定）

※全体の働き方ルールはプロフィール設定済み。ここにはアプリ固有の方針だけ。

- ファイルは常に**フォルダ構造ごと全ファイルまとめて**パッケージ（theory.js/sort.js 等の入れ忘れ防止）
- 出力前に構文チェック：JSは `node --check`、proxyは `python3 -m py_compile`
- proxy.py 変更時は必ず「ファイル差し替えが必要」と明示する
- `cache/*.json` と `.DS_Store` は `.gitignore`（Git追跡させない。`git rm -r --cached` 済み）
- **emptyFinsCodes 系の「失敗時に銘柄を恒久除外」最適化は入れない**（ゼロ件表示の原因になった）
- **updateRowBadge は table.js のみに定義**（conditions.js 重複で2行表示バグ）
- 安定性最優先。問題発生時は GitHub Desktop の「Discard All Changes」で v2 ベースへリバート

---

## 4. ファイル構成マップ

```
（プロジェクトルート）
  index.html                  HTML構造 + 追加<style>ブロック + script src一覧
  style.css                   全スタイル（ダークテーマ・ユーザー管理／別途保有）
  proxy.py                    Flask CORSプロキシ（ルート直下・js/の中ではない）
  理論株価スクリーナー.command    Mac起動ランチャー（要 chmod +x／実行ビット）
  cache/
    fins_cache.json           .gitignore対象
    master_cache.json         .gitignore対象
    price_cache.json          .gitignore対象
  js/                         （読み込み順＝依存順）
    theory.js       理論株価・α値・フォーマッタ（純粋関数・DOM非依存）
    state.js        全グローバル変数・各種キャッシュ(cond/fins/sharpe)・freshCodes・renderGen
    api.js          日付ユーティリティ・株価取得・detectLatestPriceDate（日付自動更新）
    chart.js        株式分割調整・Chart.js描画・buildChart
    table.js        テーブル描画・コア条件バッジ・シャープ列・brightenRow
    watchlist.js    名前付きウォッチリスト（複数グループ・オートコンプリート・IMEガード）
    sort.js         マルチキーソート
    background.js   BG財務収集・順次輝度上昇（bgFetchNext）
    connect.js      接続・キャッシュ復元(loadCachedFins)・キャッシュクリアボタン
    screening.js    スクリーニング実行・WL表示・Phase0/1/2・renderGenガード
    detail.js       詳細パネル・calcSharpe・現在株価⭐バー(fetchRTBar)
    conditions.js   コア4条件計算・BG軽量計算・詳細描画
    app.js          ツールチップ・ペインリサイザー（最後に読み込み）
```

**ディレクトリ確認用 find コマンド（備忘録）:**
```
find . -type d \( -name cache -o -name .git -o -name __pycache__ \) -prune -o -print | sort
```

---

## 5. 主要機能サマリ

### 5.1 はっしゃん式 理論株価（theory.js）
- 理論株価 = (資産価値 + 事業価値) × (1 − リスク率)
  - 資産価値 = BPS × eqRate ／ 事業価値 = 15 × 予想EPS × min(ROA,0.3) × 10 × lev
- α値(%) = (理論株価 − 株価) / 株価 × 100
- 予想EPS = fOp × 0.7 / 発行株数
- **共通関数 `calcStockMetrics(stmts, price)`**（theory.js）：一覧（screening.js）と詳細上部（detail.js）の両方がこれを呼ぶ。別々に書くと数値がずれるため一本化（2026-12）
- 予想経常利益 fOp の優先順（2026-12改定。旧版はFY基準時に今期実績を使っていた）
  - 基準がFY → 同じ期の**来期予想** `NxFOdP`／`NxFOP`、またはそれより新しい期の今期予想
  - 基準が四半期 → 同じ期の今期予想 `FOdP`／`FOP`
  - どちらも無い → 実績の年率換算（`fSrc`：FYは「実」、四半期は「推」。来期予想は「来」、今期予想は「予」）
- 実データ確認：FY基準 3122銘柄中 2813銘柄が来期予想を保持
- ROA 四半期年率換算：1Q×4 / 2Q×2 / 3Q×4/3 / FY×1
- 基準レコード選択（BPS＞0の最新）はスクリーニング・詳細上段・条件計算で統一
- **株価の基準日**：詳細上部も一覧の基準日の終値（`screeningPrices[code]`）を優先。α値を銘柄間で比べるため日付をそろえる。無い銘柄のみ従来の値
- 財務履歴テーブルは「期ごとの値」で別計算（PBR＝1固定・期ごとの予想・分割補正）。上部と一致しないのは仕様
- J-Quants V2 の財務フィールド：`OP`＝営業利益、`OdP`＝経常利益、開示日は `DiscDate`（`DisclosureDate` ではない）

### 5.2 スクリーニング（screening.js）
- フィルタ：市場・業種・α値上下限・自己資本比率・ROA・配当利回り・コア条件適合数・バリュートラップ除外
- **Phase0**：既存キャッシュで即時表示（真っ白回避・暗く表示）
- **Phase1**：finsCache済みを即表示 → **Phase2**：不足分を14秒間隔で取得し20件ごと更新
- AbortController で中断可。**renderGen（描画世代トークン）**でビュー切替時の競合を無効化
- 中断時は既存結果を残す（lastResults があればテーブル維持）

### 5.3 企業価値コア4条件（conditions.js）
- ①正相関度 ②割安修正（要・個別株価履歴／詳細表示時）／ ③持続成長 ④配当成長（fins のみ／BG計算可）
- 2段階計算：BG時は③④のみ(bgOnly:true)、詳細表示で①②③④完全計算し上書き
- リスト最右にドット4つ表示。condScore ソートは condCache 動的参照

### 5.4 営業利益率（OPM）
- 営業利益率 = 営業利益 ÷ 売上高 × 100（現在は `OdP` ベース）
- 一覧テーブル最右列（ソート可能）＋詳細パネル財務履歴テーブルに表示
- screening.js の `calcScreenResults` で算出（`opm` フィールド）
- 色分け：10%以上 green / 5%未満 red / それ以外 標準
- 売上高ゼロの銘柄（金融業等）は「—」表示

### 5.5 シャープレシオ
- **2年・年率換算(×√252)・無リスク金利1.0%**
- state.js に sharpeCache（localStorage永続化・condCacheパターン踏襲）
- detail.js に calcSharpe＋詳細カード（renderSharpeBlock）、table.js に列（buildSharpeCell/updateRowSharpe）
- screening.js に sharpe フィールド（ソート用）、index.html にソート可能な「シャープ」列ヘッダ

### 5.6 現在株価⭐と株価トレンド（detail.js / proxy.py・2026-12-20改定）
- **⭐**：「株価水準イメージ」の一番上の「株価」バー（J-Quants基準日＝約90日前）の上に、現在株価の位置を⭐だけで重ねる（`px-bar-bg` 内の `rt-bar-star`）。現在値はバーのツールチップに表示。旧版の「現在⭐」行（現在値・90日前比・α値の3項目）は廃止
- Yahoo Finance v8 chart API 経由（認証不要）。現在値が無い場合（相場前・休場）は**前回終値**を使用
- **株価トレンド枠**（シャープレシオの隣・1列分・`trend-card`）：株探のトレンド表示に相当。目先5日線・短期25日線・中期75日線・長期200日線の**向き**（移動平均の前日比。±0.01%未満は横ばい →）と**乖離率**（現在株価 − 移動平均）÷ 移動平均。色は矢印だけ（上向き＝緑・下向き＝赤。株探は赤・青）。乖離率は通常色（矢印の向きと乖離の符号は別物で、両方に色を付けると食い違って見えるため）。グラフへの移動平均線の追加は見送り（グラフは約90日遅れのJ-Quantsで、線が多くなり見づらいため）
- 計算は proxy.py の `_calc_trend(closes, price)`。`/proxy/realtime?codes=&trend=1` のときだけ Yahoo から過去1年の日足を取得して計算（`trend` なしは従来どおり5日分）
- 描画は detail.js の `renderTrendBlock(body, rt)`
- 枠のレイアウト：左に4本分の矢印と乖離率（`trend-body`）、右に説明欄（「株価トレンド」／「現在」（前回終値のときは注記 `trend-prev`）／現在株価を他の数値と同じ `.mv` フォントで表示 `trend-price`／「乖離率」）。説明欄は下揃えで、「乖離率」が％の行と同じ高さに来る
- **チャート完全非干渉**：fetchRTBar を setTimeout でイベントループ後に実行。過去に fetch が try-catch 内でチャートを壊した経緯あり
- ⭐は `overflow:visible`＋`z-index`＋`text-shadow` で上下切れ回避

### 5.7 ウォッチリスト（watchlist.js）
- **名前付き複数グループ**（タブ切替・新規/名前変更/削除・ドラッグ並び替え）
- コード/社名オートコンプリート（**IMEガード** `isComposing`/`keyCode===229` で変換確定Enter誤登録を防止）
- 詳細からの登録は openWatchPicker でリスト選択ポップアップ（複数リストへ同時登録可）
- 一括株価に無い銘柄は個別株価を補完取得、計算不可でも incompleteRow で全件表示
- **ファイル二重化（2026-12）**：localStorage に加え proxy 経由で `cache/watchlist.json` にも保存。保存のたびに直前の内容を `watchlist.json.bak` に退避
  - 接続完了時に `syncWatchlistFile()`：localStorage が空でファイルに中身があればファイルから復元
  - **`wlSynced` フラグ**：突き合わせ前はファイルへ書かない（読み込み失敗で空になった状態がファイルを潰すのを防ぐ）
  - 背景：state.js は `screener_wl_groups` の読み込みに失敗すると空を既定値にし、次の操作で空を確定保存する。2026-12 に久しぶりの起動でウォッチリストが空になった（復元不可だった）

### 5.8 キャッシュ・鮮度・日付
- 接続時 `loadCachedFins()` が `/proxy/fins_all` から全財務を復元（**fins_all は app.run() の前に定義。後ろだとデッドコードで404**）
- **freshCodes**：明るい行＝最近（`FRESH_DAYS`＝30日以内）に財務を確認した銘柄。起動時に background.js が確認日 `screener_fins_checked` から作り直す（§5.14）。APIを使わずに明るくする処理は廃止
- **日付自動更新**：detectLatestPriceDate が1日1回トヨタ(72030)プローブで最新営業日を再検出（screener_detect_day で判定）
- ヘッダーに「🗑 キャッシュ」クリアボタン（ウォッチリスト・財務・コア条件は既定で消えない。§5.12）

### 5.9 proxy.py 安定性
- スロットリング **threading.Lock** でスレッドセーフ化（同時実行の429防止）。RATE_INTERVAL=14秒
- **atomic write**：save_json は `.tmp` に書込→`os.fsync`→`os.replace`
- **SIGINTハンドラ**で Ctrl+C 連打を無視し保存を完了してから終了（`_saving` フラグ）

### 5.10 財務キャッシュの鮮度管理（銘柄単位）
- **背景**：J-Quants の fins は開示ごとにレコードが積まれる。3Q短信に含まれる「通期予想」枠は FY レコードだが BPS が空。本決算（5月頃開示・Free は約90日遅延で8月中旬到達）が来ると BPS 入りの FY 実績レコードが**別途追加**される
- 基準レコード選択は「BPS>0の最新」なので、本決算未取得だと直前3Qが採用され「決算が古い」ように見える（設計通りの動作）
- **`/proxy/fins?code=&force=1`**：キャッシュを無視して再取得＋**即保存**（通常の `valid % 20` 条件をバイパス）
- **自動再取得（B案）**：detail.js の `isFinsStale()` が「最新FYのBPSが空」かつ「期末から `STALE_DAYS`（150日）経過」を判定。該当時のみ詳細表示で自動 force 取得＋condCache破棄。**ただしBGで30日以内に確認済みの銘柄は取り直さない**
- **手動再取得**：詳細パネルの外部リンク列先頭に「🔄 財務再取得」ボタン（`refetch-btn`）。確認日も記録する
- **個別株価キャッシュ（2026-12）**：`/proxy/prices?code=` は `cache/detail_price_cache.json` に銘柄別で保存し、**今日すでに取得済みならキャッシュを返す**（Freeプランは1日1回しか増えない）。明るい行は2回目以降のクリックが即表示。株価クリア時はこれも消える

### 5.11 財務履歴のマージ保持（A案）
- **背景**：J-Quants が返す期間は過去に向かって切り詰められる可能性があり、force再取得で丸ごと差し替えると古いレコードが失われ、コア条件（③持続成長・④配当成長）の精度が落ちる
- **`merge_fins(old, new)`**（proxy.py）：既存キャッシュと新規取得を和集合でマージ。キーは `(CurFYEn, CurPerType)`
- 同一キーは新側で上書きするが、**新側のBPSが空かつ旧側に実績があれば旧を残す**（3Q短信の通期予想枠が本決算の実績を潰すのを防ぐ）
- 返却はキーの辞書順ソート。`CurPerType` は "1Q"<"2Q"<"3Q"<"FY" となるため同一期内も正しい順序（**各所が「配列末尾＝最新」を前提にしているため順序維持は必須**）
- force再取得時のみマージ。通常取得（初回）はそのまま保存

### 5.12 キャッシュクリアの分離（A＋B案）
- **背景**：マージ実装により財務履歴が「再取得では復元できない資産」になったため、全消去の危険度が上昇
- **既定は財務を消さない**：`/proxy/cache_clear` は株価・マスターのみクリア。財務は `?fins=1` 指定時のみ
- **退避**：財務を消す場合も `fins_cache.json` → `fins_cache.json.bak` へ `os.replace` でリネーム（削除ではない）
- **フロント**：connect.js のクリアボタンは二段階confirm。1段目=株価等の確認、2段目=「財務も消すか」（キャンセルが推奨側）。`alsoFins` が false ならフロントの `finsCache` も保持
- **コア条件も財務と同じ扱い（2026-12）**：`screener_cond_cache` は `alsoFins` のときだけ消す。コア条件は財務データから計算され、①②は詳細を開かないと復活しないため（以前は株価クリアで消えていた）
- シャープレシオ `screener_sharpe_cache` はクリア対象外。元々「詳細を一度開いた銘柄のみ」の仕様

### 5.13 proxy.py エンドポイント
`/proxy/connect` `/disconnect` `/status` `/master` `/prices`（date=一括／code=個別・当日キャッシュ） `/fins`（code=&force=1&lazy=1） `/fins_all`（全キャッシュ一括・app.run前） `/realtime`（Yahoo Finance現在値・v8 chart・&trend=1で移動平均トレンド） `/cache_info` `/cache_clear`（?fins=1で財務も消去） `/watchlist`（GET／POST・ファイル二重化） `/shutdown`

### 5.14 BGの財務取り直し（background.js・2026-12全面改定）
- **方針**：一覧の表示順（上から）→ 一覧に無い銘柄はマスター順で、「最終確認から `FRESH_DAYS`（30日）を超えた」銘柄を13秒/件で取り直す
- **確認日** `finsCheckedAt`（localStorage `screener_fins_checked`）：`markFinsChecked(code)` で記録し、同時に freshCodes に追加して行を明るくする。BG・スクリーニングの Phase2・詳細の自動再取得・🔄財務再取得の全経路で記録
- `needsRefresh(code)` は**確認日だけで判定**。財務が空かどうかは見ない（ETF等は空で返るため、空を条件にすると同じ銘柄を取り直し続ける。2026-12 に 13050 で無限ループした）
- BGは常に `force=1&lazy=1` で取得し proxy 側でマージ。`lazy=1` のときは即保存せず**20件ごとに保存**（67MBを13秒ごとに書かないため。残りは終了時の save_all が保存）
- 失敗した銘柄はセッション中 `bgFailed` でスキップ。401（未接続）でBG停止
- 初回は確認日の記録が無いので全行が暗い状態から始まり、一巡に約16時間
- **行の再計算（2026-12-20）**：`markFinsChecked` から table.js の `refreshRow(code)` を呼び、その行を最新の財務で再計算して差し替える（共通の `buildRow(r)` で作成）。並び順・フィルタは再判定しない。基準日の株価が無い行は触らない
  - 背景：BGが取り直しても一覧は古い財務のまま残り、詳細と数値がずれた。例：日東富士製粉（20030）は1→4の株式分割で BPS 5420→1373.83・配当 280→70円になったが、一覧は分割前の財務×分割後の株価で計算され、配当利回り約14.6%・α値過大と表示されていた

---

## 6. 現在地・次の一手

- **今どこ：** 安定稼働中（2026-12-19）。今回の実装：ウォッチリストのファイル二重化（§5.7）、コア条件をキャッシュクリアから保護（§5.12）、BGの財務取り直しを確認日方式に改定（§5.14）、個別株価の当日キャッシュ（§5.10）、一覧と詳細の計算を共通関数に一本化＋FY基準は来期予想を使用（§5.1）。BGの取り直し・ウォッチリスト保存・即表示は動作確認済み。
- **次やる：** 営業利益率を `OP`（営業利益）ベースに切り替えるか判断（現在は `OdP`＝経常利益で計算しており名称と不一致）。候補は §17相当の未実装項目（チャート期間切替・CSVエクスポート・移動平均線・IRカレンダー 等）。
- **未検証：** 財務を消すクリアでの `.bak` 退避。
- **検証済み（2026-12-19）：** 共通関数適用後、一覧と詳細上部の理論株価・α値が一致。

---

## 7. 既知の問題 / 保留

- **`.command` ランチャーの軽微な挙動（保留）：** proxy 起動済みの場合、`PROXY_PID` 未設定のまま `wait` に到達しウィンドウが即閉じる。ブラウザは開くので実害なし。気になれば要修正。
- **proxy.py はAPIキーをメモリのみ保持** → 再起動のたびに再入力が必要（仕様・既存挙動）。
- **詳細表示の14秒待ちはその日初回のみ**（個別株価の当日キャッシュで解消）。本決算未到達で30日以内に未確認の銘柄は、`isFinsStale()` による財務再取得も走るので計28秒になる。
- **detail.js の `effectiveDate()` は `DisclosureDate` を見ているが、V2 のフィールド名は `DiscDate`**。常に期末推定日へフォールバックしている（保留・実害は小さい）。
- **state.js に残る freshCodes の保存・復元（`screener_fresh_codes`）は実質未使用**（background.js が確認日から作り直すため）。害はないので削除は任意。
- **財務キャッシュは再取得では復元できない**（マージで積み上げた過去レコードはAPIが返さなくなると戻らない）。`fins_cache.json` は実質的な資産。バックアップを取る価値がある。
- **チャート系変更は要注意** → 現在株価取得(fetchRTBar)は setTimeout で完全分離済み。チャートに触る変更時は破損の再発に注意。
- **updateRowBadge の重複定義禁止**（table.js のみ）。
- **emptyFinsCodes 系の恒久除外最適化は導入しない**（過去にゼロ件表示を招いた）。

---

## 付録：詳細仕様（旧要件定義の保持事項）

### A. α値の水準ラベル
超割安(>100)/割安(50〜100)/準割安(10〜50)/適正(−10〜10)/準割高(−30〜−10)/割高(−50〜−30)/超割高(<−50)

### B. 株規模・投資難易度（detail.js）
- 時価総額 = price × shares。大型(≥1兆)/中型(≥300億)/小型(≥50億)/超小型(<50億)
- classifySize / liquidityRisk / pbrZone / roaStability
- バリュートラップ警告：PBR<0.3 かつ α>100% で赤バナー

### C. 外部リンク（5桁→4桁 `code.slice(0,4)`）
IR Bank / 株探 / Yahoo!ファイナンス / みんかぶ / 適時開示(TDnet)

### D. チャート（chart.js）
- 直近504営業日（約2年）・分割調整済み終値
- 分割調整優先：AdjustmentClose → AdjustmentFactor×Close → 終値急変からの自動検出
- 理論株価ライン：確定期間は黄系実線、財務データ不足期間はグレー破線
- 配当利回りライン：右軸0〜8%・赤破線

### E. 財務履歴テーブル
- FY直近8期・四半期直近6期、各行その期のデータのみで独立計算
- EPS注記：（なし）当期予想 / 実=FY実績 / 予=四半期年間予想 / 推=年率換算推計

### F. キャッシュ保存タイミング（proxy.py）
- 財務：20件ごと・切断時・終了時（atomic write）
- マスター・株価bulk：取得時即保存
- 起動時：旧形式(dict単体)→新形式(list)へ自動変換

### G. 主要CSS変数
`--accent #3b82f6`（株価）/ `--gold #eab308`（理論株価）/ `--amber #f59e0b`（上限株価）/ `--green #10b981` / `--red #ef4444` / `--muted #94a3b8`。背景 `#0d1120`、テキスト `#e2e8f0`

### H. 詳細メトリクスのレイアウト
CSS Grid で「数値=左・説明(ラベル/補足)=右2行」（index.html の `<style>` で `.metric-grid .mc` を grid-template-areas 上書き。文字サイズは標準）
