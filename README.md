# Comfy File Station

兩個單檔 Node.js 服務，提供「密碼閘 + 檔案管理站」組合，將內網服務（例如 ComfyUI、檔案上傳站）安全地經反向代理暴露給團隊使用。

## 檔案一覽

| 檔案 | 用途 |
|---|---|
| `file-server.mjs` | 單頁檔案管理站：瀏覽／拖曳上傳／建資料夾／刪除／下載，含上傳進度條（速度+剩餘時間）與磁碟容量上限閘 |
| `auth-proxy.mjs` | HTTP Basic-Auth 反向代理：支援 WebSocket upgrade（兼容 ComfyUI/LiteGraph 实时推送），並將 Origin/Referer 對齊避免 upstream 的 cross-site 防護誤殺 |

## 快速開始

```bash
# 1) 檔案站（預設監聽 8080，僅內網）
NAS_ROOT=/srv/nas/public MODELS_ROOT=/data/models node file-server.mjs

# 2) 密碼閘（公網入口 → 檔案站）
AUTH_PASS=你的密碼 AUTH_USER=帳號 node auth-proxy.mjs 8080 8443
```

環境變數：

| 變數 | 預設 | 說明 |
|---|---|---|
| `PORT` | `8080` | 檔案站監聽端口（只綁 127.0.0.1） |
| `NAS_ROOT` | `/mnt/nas/comfyui/public` | input/output/workflows 所在根目錄 |
| `MODELS_ROOT` | `/data/comfyui-models` | models 頂層資料夾映射 |
| `MODELS_CAP_GB` | `100` | models 容量上限（GB） |
| `CF_URL_FILE` | `./cf-url.txt` | 可選：讀取 tunnel URL 顯示「ComfyUI」按鈕 |
| `AUTH_USER` / `AUTH_PASS` | `user` / （空＝不驗證） | auth-proxy 憑證 |

## 安全設計

- 路徑穿越防護：白名單頂層資料夾 + `..` 拒絕 + 解析後前綴複核
- 上傳上限 20GB/檔；models 庫另有總量閘（超過拒絕上傳）
- 檔名 HTML/JS 全轉義（防存儲型 XSS）
- 大檔上傳：`requestTimeout=0`，不受 Node 預設 300s 中斷
- Basic-Auth 同時覆蓋普通請求與 WebSocket upgrade
- 建議配對 Cloudflare Tunnel / 前置 HTTPS 使用，勿直接裸跑公網

## 注意事項

- 刪除操作為直接刪除（無回收站），請自行評估
- `auth-proxy.mjs` 已放行 upstream 的 Host 原值並重寫 Origin/Referer，以兼容 ComfyUI 的 origin 檢查
