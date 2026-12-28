import { useEffect, useState } from 'preact/hooks';

interface InstallEvent extends Event {
  prompt: () => Promise<void>;
}

const KEY = 'trails.install.dismissed';

/**
 * How to put the app on the home screen: a button where the browser offers
 * one (Android, desktop Chrome and Edge), the steps where it does not
 * (iPhone and iPad). Says nothing once installed or dismissed.
 */
export function InstallHint() {
  const [offer, setOffer] = useState<InstallEvent | null>(null);
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(KEY) === '1';
    } catch {
      return false;
    }
  });
  useEffect(() => {
    const on = (e: Event) => {
      e.preventDefault();
      setOffer(e as InstallEvent);
    };
    const done = () => setHidden(true);
    window.addEventListener('beforeinstallprompt', on);
    window.addEventListener('appinstalled', done);
    return () => {
      window.removeEventListener('beforeinstallprompt', on);
      window.removeEventListener('appinstalled', done);
    };
  }, []);

  const installed = window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  if (installed || hidden || (!offer && !apple)) return null;

  const dismiss = () => {
    setHidden(true);
    try {
      localStorage.setItem(KEY, '1');
    } catch {
      /* it will simply be shown again */
    }
  };
  return (
    <div class="install-hint">
      <div>
        <b>Keep it on your home screen</b>
        <div class="muted small">
          {offer ? 'Opens full screen like any other app, and saved walks and runs work without signal.' : 'In Safari, tap the Share button, then "Add to Home Screen".'}
        </div>
      </div>
      {offer && (
        <button
          class="btn"
          onClick={() => {
            void offer.prompt();
            setOffer(null);
          }}
        >
          Install
        </button>
      )}
      <button class="btn btn-quiet" onClick={dismiss} aria-label="Dismiss">
        ✕
      </button>
    </div>
  );
}
