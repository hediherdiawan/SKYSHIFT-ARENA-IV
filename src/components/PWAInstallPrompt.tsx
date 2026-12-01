import { useEffect, useState } from 'react';
import { Download, WifiOff, X, Smartphone } from 'lucide-react';

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
};

function isIosDevice(): boolean {
  return /iphone|ipad|ipod/i.test(window.navigator.userAgent)
    || (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);
}

export function PWAInstallPrompt() {
  const [installEvent, setInstallEvent] = useState<InstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [showIosHelp, setShowIosHelp] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const ios = isIosDevice();

  useEffect(() => {
    const standalone = window.matchMedia('(display-mode: standalone)').matches
      || Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
    setIsInstalled(standalone);

    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setInstallEvent(event as InstallPromptEvent);
    };
    const onInstalled = () => {
      setIsInstalled(true);
      setInstallEvent(null);
      setShowIosHelp(false);
    };
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const install = async () => {
    if (ios) {
      setShowIosHelp(true);
      return;
    }
    if (!installEvent) return;
    await installEvent.prompt();
    const choice = await installEvent.userChoice;
    if (choice.outcome === 'accepted') setIsInstalled(true);
    setInstallEvent(null);
  };

  const canOfferInstall = !isInstalled && (Boolean(installEvent) || ios);

  if (dismissed || (isInstalled && isOnline) || (!canOfferInstall && isOnline)) return null;

  return (
    <div className="fixed bottom-4 left-4 right-4 z-[100] mx-auto flex max-w-xl items-center gap-3 rounded-xl border border-cyan-500/30 bg-slate-950/95 p-3 shadow-2xl shadow-black/50 backdrop-blur-xl"
      role="status" aria-live="polite"
      style={{ bottom: "calc(env(safe-area-inset-bottom, 0px) + 1rem)", left: "calc(env(safe-area-inset-left, 0px) + 1rem)", right: "calc(env(safe-area-inset-right, 0px) + 1rem)" }}>
      {!isOnline ? (
        <WifiOff className="h-5 w-5 shrink-0 text-amber-300" aria-hidden="true" />
      ) : (
        <Smartphone className="h-5 w-5 shrink-0 text-cyan-300" aria-hidden="true" />
      )}
      <div className="min-w-0 flex-1">
        {!isOnline ? (
          <>
            <p className="text-sm font-semibold text-slate-100">Koneksi internet terputus</p>
            <p className="text-xs text-slate-400">Mode offline aktif. Fitur multiplayer membutuhkan koneksi.</p>
          </>
        ) : showIosHelp ? (
          <>
            <p className="text-sm font-semibold text-slate-100">Pasang di iPhone / iPad</p>
            <p className="text-xs text-slate-400">Ketuk Bagikan di Safari, lalu pilih “Tambahkan ke Layar Utama”.</p>
          </>
        ) : (
          <>
            <p className="text-sm font-semibold text-slate-100">Pasang SKYSHIFT ARENA IV</p>
            <p className="text-xs text-slate-400">Buka lebih cepat seperti aplikasi, langsung dari layar utama.</p>
          </>
        )}
      </div>
      {canOfferInstall && (
        <button type="button" onClick={install}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-cyan-400 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-cyan-300"
          aria-label="Install SKYSHIFT ARENA IV">
          <Download className="h-4 w-4" aria-hidden="true" />
          Pasang
        </button>
      )}
      <button type="button" onClick={() => setDismissed(true)}
        className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
        aria-label="Tutup pemberitahuan">
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}
