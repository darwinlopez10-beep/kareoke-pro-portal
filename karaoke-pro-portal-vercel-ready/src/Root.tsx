import { Suspense, lazy } from 'react';
import PortalPage from './components/PortalPage';
import { getCurrentAccount } from './lib/localAuth';

const KaraokeApp = lazy(() => import('./App'));

function shouldOpenKaraokeApp() {
  if (typeof window === 'undefined') return false;

  const params = new URLSearchParams(window.location.search);
  const mode = params.get('mode');
  const hasPairingParam = Boolean(
    params.get('peer') || params.get('session') || params.get('room') || params.get('code')
  );

  // The DJ console requires an account. Guests using QR/remote and the TV stage do not.
  if (mode === 'console') return Boolean(getCurrentAccount());
  // QR and shared-session links must always go straight to the app.
  if (hasPairingParam || params.get('device') === 'mobile') return true;
  if (mode === 'stage' || mode === 'remote') return true;
  if (mode === 'portal' || window.location.pathname.replace(/\/$/, '').endsWith('/portal')) {
    return false;
  }

  try {
    if (sessionStorage.getItem('karaoke_pro_tab_view') === 'remote') return true;

    const isMobileUa =
      typeof navigator !== 'undefined' &&
      /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i.test(
        navigator.userAgent
      );
    const hasActiveMobileSession =
      localStorage.getItem('dlmix_mobile_session_active') === '1' ||
      Boolean(localStorage.getItem('dlmix_active_session_id'));

    if (isMobileUa && hasActiveMobileSession) return true;
  } catch {
    // If storage is unavailable, the public portal is the safe landing page.
  }

  return false;
}

export default function Root() {
  if (!shouldOpenKaraokeApp()) return <PortalPage />;

  return (
    <Suspense
      fallback={
        <div className="grid min-h-screen place-items-center bg-[#07080d] px-6 text-center text-slate-200">
          <div>
            <div className="mx-auto mb-5 h-12 w-12 animate-pulse rounded-2xl bg-gradient-to-br from-fuchsia-500 to-cyan-400" />
            <p className="text-lg font-bold text-white">Abriendo Karaoke Pro…</p>
            <p className="mt-2 text-sm text-slate-400">Preparando tu consola y tus pantallas.</p>
          </div>
        </div>
      }
    >
      <KaraokeApp />
    </Suspense>
  );
}
