import { useEffect, useState } from 'react';
import { Download, X } from 'lucide-react';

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
      setDismissed(true);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  useEffect(() => {
    if ((!installEvent && !ios) || isInstalled || dismissed) return;
    const hide = window.setTimeout(() => setDismissed(true), 7000);
    return () => window.clearTimeout(hide);
  }, [installEvent, ios, isInstalled, dismissed]);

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
    setDismissed(true);
  };

  // Never show a persistent banner over gameplay. Only offer installation
  // briefly in a normal browser, and never inside an installed standalone PWA.
  const canOfferInstall = !isInstalled && !dismissed && (Boolean(installEvent) || ios);
  if (!canOfferInstall) return null;

  return (
    <div className="fixed bottom-2 left-2 right-2 z-[100] mx-auto flex max-w-sm items-center gap-2 rounded-lg border border-cyan-500/30 bg-slate-950/95 p-2 shadow-xl shadow-black/40 backdrop-blur-xl sm:bottom-4 sm:left-4 sm:right-4 sm:gap-3 sm:p-3"
      role="status" aria-live="polite"
      style={{ bottom: "calc(env(safe-area-inset-bottom, 0px) + 0.5rem)" }}>
      <div className="min-w-0 flex-1">
        {showIosHelp ? (
          <>
            <p className="text-xs font-semibold text-slate-100">Pasang di iPhone / iPad</p>
            <p className="text-[10px] leading-tight text-slate-400">Ketuk Bagikan di Safari, lalu pilih “Tambahkan ke Layar Utama”.</p>
          </>
        ) : (
          <>
            <p className="text-xs font-semibold text-slate-100">Pasang SKYSHIFT ARENA IV</p>
            <p className="text-[10px] leading-tight text-slate-400">Tambahkan game ke layar utama HP.</p>
          </>
        )}
      </div>
      {canOfferInstall && !showIosHelp && (
        <button type="button" onClick={install}
          className="inline-flex shrink-0 items-center gap-1 rounded-md bg-cyan-400 px-2.5 py-1.5 text-[10px] font-bold text-slate-950 hover:bg-cyan-300"
          aria-label="Install SKYSHIFT ARENA IV">
          <Download className="h-3 w-3" aria-hidden="true" /> Pasang
        </button>
      )}
      <button type="button" onClick={() => setDismissed(true)}
        className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
        aria-label="Tutup pemberitahuan">
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
