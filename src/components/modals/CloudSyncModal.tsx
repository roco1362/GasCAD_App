import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Cloud,
  CloudOff,
  Copy,
  ExternalLink,
  KeyRound,
  RefreshCw,
  Unlink,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  GITHUB_TOKEN_CREATE_URL,
  encodePairingCode,
  formatCooldownDuration,
  isFineGrainedGitHubToken,
  parseTokenOrPairingInput,
} from '../../services/storage/cloudSync';
import { useCloudSyncStore } from '../../store/useCloudSyncStore';
import { useLibraryStore } from '../../store/useLibraryStore';
import { useProjectStore } from '../../store/useProjectStore';
import { useUiStore } from '../../store/useUiStore';
import { BrandLogo } from '../common/BrandLogo';

function formatSyncTime(iso: string | null): string {
  if (!iso) return '尚未同步';
  try {
    return new Date(iso).toLocaleString('zh-TW', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function CloudSyncModal() {
  const open = useUiStore((s) => s.cloudSyncModalOpen);
  const close = useUiStore((s) => s.closeCloudSyncModal);
  const showToast = useUiStore((s) => s.showToast);

  const config = useCloudSyncStore((s) => s.config);
  const status = useCloudSyncStore((s) => s.status);
  const lastSyncedAt = useCloudSyncStore((s) => s.lastSyncedAt);
  const lastError = useCloudSyncStore((s) => s.lastError);
  const rateLimitedUntil = useCloudSyncStore((s) => s.rateLimitedUntil);
  const hasPendingAutoSync = useCloudSyncStore((s) => s.hasPendingAutoSync);
  const connectWithToken = useCloudSyncStore((s) => s.connectWithToken);
  const disconnect = useCloudSyncStore((s) => s.disconnect);
  const setSyncProjects = useCloudSyncStore((s) => s.setSyncProjects);
  const syncNow = useCloudSyncStore((s) => s.syncNow);

  const customBlockCount = useLibraryStore((s) => s.customBlocks.length);
  const blockGroupCount = useLibraryStore((s) => s.blockGroups.length);
  const projectCount = useProjectStore((s) => s.projects.length);

  const [tokenInput, setTokenInput] = useState('');
  const [syncProjectsDraft, setSyncProjectsDraft] = useState(true);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!open || !rateLimitedUntil || rateLimitedUntil <= Date.now()) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      if (now >= rateLimitedUntil) {
        window.clearInterval(timer);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [open, rateLimitedUntil]);

  if (!open) return null;

  const isSyncing = status === 'syncing';
  const cooldownRemainingSec =
    rateLimitedUntil && rateLimitedUntil > nowMs
      ? Math.max(1, Math.ceil((rateLimitedUntil - nowMs) / 1000))
      : 0;
  const isCoolingDown = cooldownRemainingSec > 0;
  const parsedDraft = parseTokenOrPairingInput(tokenInput);
  const isFineGrainedDraft = isFineGrainedGitHubToken(parsedDraft.token);

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await connectWithToken(tokenInput, syncProjectsDraft);
    showToast(res.message);
    if (res.ok) {
      setTokenInput('');
    }
  };

  const handleManualSync = async () => {
    const res = await syncNow('manual');
    showToast(res.message);
  };

  const handleCopyTokenForPairing = async () => {
    if (!config?.token) return;
    const pairingCode = encodePairingCode(config.token, config.gistId);
    try {
      await navigator.clipboard.writeText(pairingCode);
      showToast('已複製配對碼（含金鑰與 Gist ID）！貼到另一台裝置即可鎖定同一個雲端資料庫');
    } catch {
      showToast('剪貼簿複製失敗，請確認瀏覽器剪貼簿權限後重試');
    }
  };

  return (
    <div
      className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4 no-print"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-md overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between bg-slate-50">
          <div className="flex items-center gap-2">
            <BrandLogo size={26} />
            <h3 className="text-sm font-bold text-slate-800">跨裝置雲端自動同步 (GitHub)</h3>
          </div>
          <button type="button" onClick={close} className="text-slate-400 hover:text-slate-700">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3.5 text-xs">
          {/* 目前狀態摘要 */}
          <div
            className={`rounded-xl border p-3 ${
              config
                ? isSyncing
                  ? 'bg-blue-50/70 border-blue-200'
                  : isCoolingDown
                    ? 'bg-amber-50 border-amber-200'
                    : status === 'error'
                      ? 'bg-rose-50 border-rose-200'
                      : 'bg-emerald-50/70 border-emerald-200'
                : 'bg-slate-50 border-slate-200'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-bold">
                {config ? (
                  isSyncing ? (
                    <>
                      <RefreshCw className="w-4 h-4 text-blue-600 animate-spin shrink-0" />
                      <span className="text-blue-800">正在雙向同步...</span>
                    </>
                  ) : isCoolingDown ? (
                    <>
                      <Clock className="w-4 h-4 text-amber-600 shrink-0" />
                      <span className="text-amber-800">GitHub 限流冷卻中</span>
                    </>
                  ) : status === 'error' ? (
                    <>
                      <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                      <span className="text-rose-800">雲端同步異常</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span className="text-emerald-800">
                        已連線：{config.ownerLogin || 'GitHub 私有 Gist'}
                      </span>
                    </>
                  )
                ) : (
                  <>
                    <CloudOff className="w-4 h-4 text-slate-400 shrink-0" />
                    <span className="text-slate-700">尚未啟用跨裝置雲端同步</span>
                  </>
                )}
              </div>
              {config && (
                <span className="text-[10px] font-mono text-slate-500 shrink-0">
                  {formatSyncTime(lastSyncedAt)}
                </span>
              )}
            </div>

            <div className="mt-1.5 text-[11px] text-slate-600">
              本機目前：{customBlockCount} 個自訂圖塊 · {blockGroupCount} 個圖塊群 · {projectCount} 份案件
            </div>

            {config?.gistId && (
              <div
                className="mt-1 text-[10px] font-mono text-slate-500 truncate"
                title={config.gistId}
              >
                雲端資料庫 ID：{config.gistId.slice(0, 12)}…（請確認電腦與 iPhone 顯示相同）
              </div>
            )}

            {isCoolingDown ? (
              <div className="mt-2 text-[11px] text-amber-800 bg-white/85 border border-amber-200 rounded-lg px-2.5 py-1.5 leading-relaxed">
                {lastError?.includes('每小時 API 配額')
                  ? 'GitHub 每小時 API 配額已達上限（限流保護）'
                  : 'GitHub 寫入頻率過高（限流保護）'}
                ，將於{' '}
                <strong className="font-mono">{formatCooldownDuration(cooldownRemainingSec)}</strong>{' '}
                後自動補傳（本機資料已安全保存，冷卻期間會自動暫停推送以避免延長等待）。
              </div>
            ) : lastError ? (
              <div className="mt-2 text-[11px] text-rose-700 bg-white/80 border border-rose-200 rounded-lg px-2 py-1 leading-relaxed">
                {lastError}
              </div>
            ) : config && hasPendingAutoSync && !isSyncing ? (
              <div className="mt-2 text-[11px] text-sky-700 bg-white/80 border border-sky-200 rounded-lg px-2 py-1 leading-relaxed">
                本機有近期異動排隊中，將於數秒內自動合併上傳至雲端…
              </div>
            ) : null}
          </div>

          {config ? (
            /* ==================== 已連線狀態 ==================== */
            <div className="space-y-3">
              <label className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 cursor-pointer">
                <div>
                  <div className="font-semibold text-slate-800 text-[11px]">
                    同時同步「案件專案與資料夾」
                  </div>
                  <div className="text-[10px] text-slate-500">
                    關閉時僅同步右側圖塊庫（自訂圖塊、圖塊群與 6 大屬性）
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={config.syncProjects}
                  onChange={(e) => setSyncProjects(e.target.checked)}
                  className="w-4 h-4 accent-blue-600 shrink-0"
                />
              </label>

              <div className="rounded-xl bg-blue-50/70 border border-blue-100 p-2.5 text-[11px] text-blue-900 leading-relaxed">
                <strong>Windows ↔ iPhone 自動同步方式：</strong>
                <br />
                點下方「複製配對碼」，傳到 iPhone Chrome 開啟本頁 → 雲端同步貼上，即可 100% 鎖定同一個私人 GitHub Gist 雙向同步（不公開）。
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={isSyncing || isCoolingDown}
                  onClick={() => void handleManualSync()}
                  className="px-3 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 disabled:opacity-50 flex items-center justify-center gap-1.5 transition"
                >
                  {isCoolingDown ? (
                    <>
                      <Clock className="w-3.5 h-3.5" />
                      <span>冷卻中（{formatCooldownDuration(cooldownRemainingSec)}）</span>
                    </>
                  ) : (
                    <>
                      <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                      <span>立即雙向同步</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyTokenForPairing()}
                  className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 flex items-center justify-center gap-1.5 transition"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>複製配對碼</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  disconnect();
                  showToast('已中斷此裝置的雲端同步（本機與雲端資料均保留）');
                }}
                className="w-full px-3 py-1.5 rounded-xl border border-rose-200 bg-rose-50/60 text-rose-700 text-[11px] font-semibold hover:bg-rose-100 flex items-center justify-center gap-1 transition"
              >
                <Unlink className="w-3.5 h-3.5" />
                <span>中斷此裝置的雲端同步</span>
              </button>
            </div>
          ) : (
            /* ==================== 尚未連線：1 分鐘快速設定 ==================== */
            <form onSubmit={(e) => void handleConnect(e)} className="space-y-3">
              <div className="rounded-xl bg-blue-50/70 border border-blue-100 p-3 space-y-2 text-[11px] text-slate-700 leading-relaxed">
                <div className="font-bold text-blue-900">1 分鐘完成 Windows ↔ iPhone 雲端同步：</div>
                <ol className="list-decimal pl-4 space-y-1">
                  <li>
                    點下方按鈕前往 GitHub 產生 <strong>Classic Token</strong>（已自動勾選{' '}
                    <code className="px-1 bg-white rounded">gist</code> 權限），建議到期日選「No expiration」後按 Generate token。
                  </li>
                  <li>
                    複製產生的金鑰（<code className="px-1 bg-white rounded">ghp_...</code>），貼到下方欄位按連線。
                  </li>
                  <li>
                    另一台裝置直接貼上「<strong>配對碼</strong>」或同一把金鑰，就會自動對接同一個私有資料庫並雙向同步！
                  </li>
                </ol>
                <a
                  href={GITHUB_TOKEN_CREATE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 text-white text-[11px] font-semibold hover:bg-slate-800 transition"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>前往 GitHub 產生同步金鑰</span>
                  <ExternalLink className="w-3 h-3 opacity-80" />
                </a>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  貼上 GitHub 同步金鑰（ghp_...）或配對碼（僅保存於本機瀏覽器）
                </label>
                <input
                  type="password"
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                  placeholder="ghp_xxxxxxxxxxxx 或 gascad-sync:..."
                  autoComplete="off"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                />
                {isFineGrainedDraft && (
                  <div className="mt-1.5 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 leading-relaxed">
                    偵測到 Fine-grained Token（<code>github_pat_...</code>），GitHub 目前不支援此類型存取 Gist，請改用上方按鈕建立 Classic Token（<code>ghp_...</code>）。
                  </div>
                )}
              </div>

              <label className="flex items-center gap-2 text-[11px] text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={syncProjectsDraft}
                  onChange={(e) => setSyncProjectsDraft(e.target.checked)}
                  className="w-3.5 h-3.5 accent-blue-600"
                />
                <span>圖塊庫（圖塊／圖塊群／屬性）與全部案件專案一起同步</span>
              </label>

              <button
                type="submit"
                disabled={isSyncing || !tokenInput.trim() || isFineGrainedDraft}
                className="w-full px-3 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 disabled:opacity-45 flex items-center justify-center gap-1.5 transition"
              >
                {isSyncing ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>連線並合併同步中...</span>
                  </>
                ) : (
                  <>
                    <Cloud className="w-3.5 h-3.5" />
                    <span>連線並立即雙向同步</span>
                  </>
                )}
              </button>
            </form>
          )}
        </div>

        <div className="px-4 py-2.5 border-t border-slate-200 bg-slate-50 flex justify-end">
          <button
            type="button"
            onClick={close}
            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-medium hover:bg-slate-50"
          >
            關閉
          </button>
        </div>
      </div>
    </div>
  );
}
