# 煞不住啦！連線伺服器

伺服器負責判定碰撞、合車、撥人、救援和存點，每台電腦的畫面都以它為準。它同時提供網頁版，所以朋友只要開一個網址就能玩。

需要 Node.js 22 以上。第一次使用先在 `server` 資料夾執行 `npm install`。

## 在自己的電腦啟動

先在專案資料夾建置網頁版（改過遊戲才需要重做，約一分鐘）：

```powershell
node tools/web/build.mjs
```

再到 `server` 資料夾啟動：

```powershell
npm start
```

打開 `http://localhost:2567/`。開兩個瀏覽器視窗，一個建房、一個輸入房號，就能自己測雙人。

| 指令 | 用途 |
|---|---|
| `npm start` | 只有這台電腦連得到 |
| `npm run lan` | 同一個網路的電腦和平板也連得到，會印出要給他們的網址 |
| `npm run lan -- --port 3000` | 換連接埠，也可以用環境變數 `PORT` |
| `npm test` | 房間測試與畫面同步測試，約半分鐘 |

## 兩台電腦一起玩

1. 甲電腦執行 `npm run lan`。Windows 第一次會問防火牆，請允許「私人網路」。
2. 甲打開 `http://localhost:2567/`，按「建立房間」，畫面會出現 6 碼房號。
3. 乙電腦打開甲視窗印出的網址（例如 `http://192.168.1.20:2567/`），輸入房號，按「加入」。
4. 兩邊都按「準備」，倒數 3 秒後開始。

平板用同一個網址，橫著拿：左邊拖曳開車，右邊滑動轉鏡頭，右下角煞車與撥人。首頁和選單有「全螢幕」。

逐項確認：

| 做什麼 | 兩台都應該看到 |
|---|---|
| 甲轉鏡頭 | 乙的鏡頭不動 |
| 兩人對撞 | 同時撞上，一起扣成雙人車 |
| 合車後各往外拉 | 同時彈開 |
| 甲靠近後按滑鼠右鍵撥乙 | 同時打中，乙往同一邊飛 |
| 乙開下懸崖，甲到崖邊按空白鍵 | 乙掛在崖邊，被拉上來 |
| 乙的車解體，跑到甲旁邊按空白鍵 | 乙搭上甲的車尾 |
| 乙重新整理網頁 | 甲看到暫停，乙自動回到原座位，倒數後繼續 |
| 乙拔掉網路 10 秒再接回 | 約 6 秒後暫停，接回後位置和存點不變 |
| 乙關掉網頁 30 秒 | 甲可以選「繼續等」或「讓他離開」 |
| 甲按 R、乙也按 R（平板：選單的「提議回存點重來」，另一邊按「同意重來」） | 一起回共同存點 |
| 一起到終點 | 同樣的時間與次數 |

右上角會顯示來回延遲、校正次數和最大的校正距離，不同步時請截圖這一塊。按 H 可以隱藏。

## 放到自己的測試站

公開網址要用 HTTPS，遊戲會自動改用加密的 WSS 連線。讓伺服器只聽本機，前面放一個負責 HTTPS 的程式就好。`play.example.com` 請換成自己的網域。

Caddy（會自動申請憑證）：

```
play.example.com {
    reverse_proxy 127.0.0.1:2567
}
```

nginx：

```nginx
server {
    listen 443 ssl;
    server_name play.example.com;
    # ssl_certificate 與 ssl_certificate_key 照自己的憑證設定
    location / {
        proxy_pass http://127.0.0.1:2567;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
    }
}
```

房間放在記憶體裡，伺服器重開後正在玩的房間會結束，玩家會看到「房間已經關了」。

10 分鐘沒有人碰滑鼠、鍵盤或螢幕，房間會自動關掉，忘了關的網頁才不會一直佔著伺服器。時間在 `Protocol.ts` 的 `IDLE_MINUTES`。

有人斷線時，座位這樣保留：

- 還有人在線上：等 30 秒。遊戲中由線上的人決定要不要繼續等，準備畫面就直接讓出座位。
- 沒有人在線上：也是 10 分鐘。平板切去通訊軟體傳連結時，網頁會被凍住，房間不能因此不見。

## 放進水豚大廳

線上版：<https://bow-capybara.ow-apybara.workers.dev/no-brakes/>（2026-12-25 上線）。

大廳跑在 Cloudflare，不需要另外開伺服器。`src/hub.ts` 讓同一份房間規則在那裡執行，遊戲看到大廳的設定就會改連大廳的房間。

1. 建置網頁版：`node tools/web/build.mjs`
2. 同步到大廳專案。這一步只改檔案，不會上線：

```powershell
node tools/hub/sync.mjs <大廳專案的 web-deploy 資料夾>
```

3. 用大廳專案自己的 `tools/publish-hub.ps1` 檢查與上線。上線會整包更新，所有遊戲正在進行的房間都會中斷。
4. 在大廳專案提交改動。另一台電腦沒有這些改動時，會發布不了大廳。

要暫停這款遊戲，照專案外面 `hub-release-2026-12-25` 資料夾裡的說明做。

兩種版本的差別：自己的伺服器用 Colyseus，大廳用一般的 WebSocket。畫面、操作與判定都一樣。

Cloudflare 免費方案每天有兩個上限，整個大廳共用，台灣時間早上 8 點重算：

| 上限 | 一間房玩一小時用掉 | 一天大約可以玩 |
|---|---|---|
| 100,000 次請求 | 約 11,600 次 | 8.5 小時 |
| 13,000 GB-秒 | 約 460 | 28 小時 |

用完之後，當天所有遊戲都開不了房。付費方案（每月 5 美元起）沒有這個每日上限。

有人[回報](https://community.cloudflare.com/t/durable-objects-free-quota-block-below-100k-after-websocket-20-1-adjustment/967650)請求數還不到 100,000（約 64,000）就被擋下，官方沒有說明。如果是真的，一天大約只能玩 5.5 小時。

## 測試

`npm test` 會跑兩部分：

- **房間**：真的伺服器和真的連線，測建房、加入、加入時線路不通、離開、斷線重連、重新整理、切分頁、房主離開、全部斷線、太久沒有人操作、過關和異常操作。
- **畫面同步**：在虛擬時間裡模擬八種線路，量兩台電腦同一刻的位置差、方向差，以及同一次撞擊差幾毫秒；再測斷網、切分頁、鎖螢幕後多久恢復一致，和兩邊的時鐘對得準不準。

跑過一次 `npm test` 之後，可以在 `server` 資料夾只跑一種線路：

```powershell
node build/sync.mjs 60 8 台灣一般網路
```

四個參數依序是每場秒數、場數、名稱、亂數起點。

房間測試也能測已經在本機開著的大廳：

```powershell
node --enable-source-maps build/room.mjs --hub http://127.0.0.1:8787/api/no-brakes
```

測試用的倒數和保留時間比較短，要先把大廳那份 `src/no-brakes/server/src/RoomCore.ts` 的 `times` 改成 `{ countdown: 700, hold: 1500, idle: 600_000 }`，測完再同步一次還原。自動關房要另外測：把 `idle` 改成 `3000`，指令加上 `太久沒有人操作`。

## 程式分工

| 檔案 | 內容 |
|---|---|
| `../assets/mine/scripts/sim/` | 遊戲規則，伺服器和每台電腦共用同一份 |
| `../assets/mine/scripts/net/Protocol.ts` | 傳什麼、怎麼打包。改了格式要把 `PROTOCOL` 加一，舊網頁才會提示更新 |
| `src/Authority.ts` | 收操作、每秒推進 60 步、發出判定，並依延遲調整前搖 |
| `src/RoomCore.ts` | 座位、準備、斷線保留、房主決定 |
| `src/MineRoom.ts`、`src/server.ts`、`src/index.ts` | 自己的伺服器（Colyseus） |
| `src/hub.ts` | 水豚大廳（Cloudflare） |

改了規則要同時重新建置網頁版並重開伺服器，兩邊的結果才會一樣。
