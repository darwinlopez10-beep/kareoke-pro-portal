import { MouseEvent, useEffect, useState } from 'react';
import {
  ArrowRight,
  Check,
  Disc3,
  History,
  ListMusic,
  LogIn,
  LogOut,
  Mic2,
  MonitorPlay,
  QrCode,
  Search,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Tv,
  UserPlus,
  Users,
} from 'lucide-react';
import AuthDialog, { AuthMode } from './AuthDialog';
import { LegalModal } from './LegalModal';
import LanguageMenu from './LanguageMenu';
import { useTranslation } from '../lib/i18n';
import { LocalAccount, getCurrentAccount, logoutAccount } from '../lib/localAuth';

function appUrl(mode: 'console' | 'stage') {
  if (typeof window === 'undefined') return `/?mode=${mode}`;
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('mode', mode);
  return url.toString();
}

export default function PortalPage() {
  const { tr } = useTranslation();
  const [account, setAccount] = useState<LocalAccount | null>(() => getCurrentAccount());
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState<AuthMode>('register');
  const [authNotice, setAuthNotice] = useState('');
  const [legalOpen, setLegalOpen] = useState(false);
  const consoleUrl = appUrl('console');
  const stageUrl = appUrl('stage');


  useEffect(() => {
    const syncAccount = () => setAccount(getCurrentAccount());
    window.addEventListener('storage', syncAccount);
    return () => window.removeEventListener('storage', syncAccount);
  }, []);

  const openAuth = (mode: AuthMode, notice = '') => {
    setAuthMode(mode);
    setAuthNotice(notice);
    setAuthOpen(true);
  };

  const requireAccountForConsole = (event: MouseEvent<HTMLAnchorElement>) => {
    if (account) return;
    event.preventDefault();
    openAuth(
      'register',
      tr(
        'Para entrar a la consola primero tienes que registrarte con tu correo. Si ya tienes cuenta, inicia sesión.',
        'To enter the console, first register with your email. If you already have an account, sign in.'
      )
    );
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('auth') === 'google' && !getCurrentAccount()) {
      // Arrived from the AI Studio preview iframe: do not auto-start
      // Google (popups need a user gesture); open the dialog and let the
      // user tap Continuar con Google here on the published page.
      const url = new URL(window.location.href);
      url.searchParams.delete('auth');
      window.history.replaceState({}, '', url.toString());
      openAuth(
        'login',
        tr(
          'Toca Continuar con Google y escoge tu cuenta para entrar.',
          'Tap Continue with Google and choose your account to sign in.'
        )
      );
      return;
    }
    if (params.get('mode') === 'console' && !getCurrentAccount()) {
      const url = new URL(window.location.href);
      url.search = '';
      url.hash = '';
      url.searchParams.set('mode', 'portal');
      window.history.replaceState({}, '', url.toString());
      openAuth(
        'register',
        tr(
          'Para entrar a la consola primero tienes que registrarte con tu correo. Si ya tienes cuenta, inicia sesión.',
          'To enter the console, first register with your email. If you already have an account, sign in.'
        )
      );
    }
    // Run once on arrival; tr is stable for the selected language at load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleAuthenticated = (nextAccount: LocalAccount) => {
    setAccount(nextAccount);
    setAuthOpen(false);
    window.location.href = consoleUrl;
  };

  const handleLogout = () => {
    logoutAccount();
    setAccount(null);
  };

  const features = [
    {
      icon: MonitorPlay,
      title: tr('Doble pantalla', 'Dual screen'),
      text: tr(
        'Controla la música desde la consola mientras el público sigue la letra en una pantalla separada para TV.',
        'Control the music from the console while the audience follows the lyrics on a separate TV screen.'
      ),
    },
    {
      icon: Search,
      title: tr('Buscador unificado', 'Unified search'),
      text: tr(
        'Encuentra canciones en YouTube y en tu biblioteca local desde un solo lugar, sin detener la fiesta.',
        'Find songs on YouTube and in your local library from one place, without stopping the party.'
      ),
    },
    {
      icon: Disc3,
      title: tr('Decks profesionales', 'Professional decks'),
      text: tr(
        'Prepara la siguiente canción en otro deck y mantén el ambiente con transiciones suaves.',
        'Prepare the next song on another deck and keep the energy going with smooth transitions.'
      ),
    },
    {
      icon: SlidersHorizontal,
      title: tr('Mezclador completo', 'Full mixer'),
      text: tr(
        'Crossfader, volúmenes independientes y controles de audio para manejar cada momento como un DJ.',
        'Crossfader, independent volumes, and audio controls to handle every moment like a DJ.'
      ),
    },
    {
      icon: QrCode,
      title: tr('Peticiones por QR', 'QR song requests'),
      text: tr(
        'Tus invitados escanean un código desde el teléfono y piden canciones sin acercarse a la consola.',
        'Your guests scan a code from their phone and request songs without coming up to the console.'
      ),
    },
    {
      icon: History,
      title: tr('Cola e historial', 'Queue and history'),
      text: tr(
        'Organiza los turnos, revisa lo que ya sonó y recupera favoritos en segundos.',
        'Organize turns, review what already played, and bring back favorites in seconds.'
      ),
    },
  ];

  const steps = [
    {
      number: '01',
      title: tr('Regístrate y abre la consola', 'Register and open the console'),
      text: tr(
        'Crea tu cuenta con correo, entra al panel principal y busca la primera canción en YouTube o en tus archivos locales.',
        'Create your account with email, enter the main panel, and search for the first song on YouTube or in your local files.'
      ),
    },
    {
      number: '02',
      title: tr('Conecta la TV', 'Connect the TV'),
      text: tr(
        'Abre la pantalla de escenario en el televisor o proyector para que todos sigan la letra.',
        'Open the stage screen on the TV or projector so everyone can follow the lyrics.'
      ),
    },
    {
      number: '03',
      title: tr('Comparte el QR', 'Share the QR code'),
      text: tr(
        'Muestra el código de la consola y deja que tus invitados pidan canciones desde su teléfono.',
        'Show the console code and let your guests request songs from their phones.'
      ),
    },
  ];

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#07080d] font-sans text-slate-100 selection:bg-fuchsia-500/40">
      <header className="fixed inset-x-0 top-0 z-50 border-b border-white/10 bg-[#07080d]/85 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-2 px-3 sm:gap-4 sm:px-6 lg:px-8">
          <a href="#inicio" className="flex shrink-0 items-center gap-2.5" aria-label="Karaoke Pro Dual Screen">
            <span className="grid h-10 w-10 place-items-center rounded-2xl bg-gradient-to-br from-fuchsia-500 via-purple-500 to-cyan-400 shadow-lg shadow-fuchsia-500/30">
              <Mic2 className="h-5 w-5 text-white" aria-hidden="true" />
            </span>
            <span className="hidden leading-tight min-[430px]:block">
              <span className="block text-base font-extrabold tracking-tight text-white">Karaoke Pro</span>
              <span className="block text-[11px] font-semibold uppercase tracking-[0.22em] text-cyan-300">Dual Screen</span>
            </span>
          </a>

          <nav className="hidden items-center gap-7 text-sm font-medium text-slate-300 xl:flex" aria-label={tr('Navegación principal', 'Main navigation')}>
            <a className="transition hover:text-white" href="#funciones">{tr('Funciones', 'Features')}</a>
            <a className="transition hover:text-white" href="#experiencia">{tr('Experiencia', 'Experience')}</a>
            <a className="transition hover:text-white" href="#como-funciona">{tr('Cómo funciona', 'How it works')}</a>
            <a className="transition hover:text-white" href="#acceso">{tr('Acceso', 'Access')}</a>
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <LanguageMenu />

            {account ? (
              <>
                <span className="hidden max-w-36 truncate rounded-full border border-emerald-400/25 bg-emerald-400/10 px-3 py-2 text-xs font-bold text-emerald-200 lg:block" title={account.email}>
                  {account.name}
                </span>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3 py-2 text-sm font-bold text-slate-200 transition hover:bg-white/10 hover:text-white"
                  title={tr('Cerrar sesión', 'Sign out')}
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  <span className="hidden md:inline">{tr('Salir', 'Sign out')}</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => openAuth('login')}
                  className="hidden items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3 py-2 text-sm font-bold text-slate-200 transition hover:bg-white/10 hover:text-white sm:inline-flex"
                >
                  <LogIn className="h-4 w-4" aria-hidden="true" />
                  {tr('Iniciar sesión', 'Sign in')}
                </button>
                <button
                  type="button"
                  onClick={() => openAuth('register')}
                  className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-fuchsia-500 to-cyan-400 px-3 py-2 text-sm font-extrabold text-white shadow-lg shadow-fuchsia-500/20 transition hover:brightness-110 sm:px-4"
                >
                  <UserPlus className="h-4 w-4" aria-hidden="true" />
                  <span className="hidden min-[430px]:inline">{tr('Registrarse', 'Register')}</span>
                </button>
              </>
            )}

            <a
              href={consoleUrl} onClick={requireAccountForConsole}
              className="hidden items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-bold text-slate-950 shadow-lg shadow-white/10 transition hover:bg-cyan-100 focus:outline-none focus:ring-2 focus:ring-cyan-300 focus:ring-offset-2 focus:ring-offset-[#07080d] md:inline-flex"
            >
              {tr('Abrir consola', 'Open console')}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </a>
          </div>
        </div>
      </header>

      <main id="inicio">
        <section className="relative isolate flex min-h-[100svh] items-center pt-16">
          <img
            src="/assets/portal/karaoke-hero.webp"
            alt={tr(
              'Cantante disfrutando karaoke frente a una pantalla grande y una consola profesional',
              'Singer enjoying karaoke in front of a large screen and a professional console'
            )}
            className="absolute inset-0 -z-20 h-full w-full object-cover object-center"
          />
          <div className="absolute inset-0 -z-10 bg-gradient-to-r from-[#07080d] via-[#07080d]/78 to-[#07080d]/15" />
          <div className="absolute inset-x-0 bottom-0 -z-10 h-48 bg-gradient-to-t from-[#07080d] to-transparent" />

          <div className="mx-auto w-full max-w-7xl px-4 py-20 sm:px-6 lg:px-8 lg:py-28">
            <div className="max-w-3xl">
              <p className="mb-5 inline-flex items-center gap-2 rounded-full border border-cyan-300/30 bg-cyan-300/10 px-4 py-2 text-xs font-bold uppercase tracking-[0.18em] text-cyan-200 backdrop-blur">
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                {tr('Karaoke profesional en tu navegador', 'Professional karaoke in your browser')}
              </p>
              <h1 className="text-5xl font-black leading-[0.98] tracking-tight text-white sm:text-6xl lg:text-7xl">
                {tr('Tu fiesta.', 'Your party.')}
                <span className="block bg-gradient-to-r from-fuchsia-300 via-purple-300 to-cyan-300 bg-clip-text text-transparent">
                  {tr('Tu escenario.', 'Your stage.')}
                </span>
                {tr('Tu Karaoke Pro.', 'Your Karaoke Pro.')}
              </h1>
              <p className="mt-6 max-w-2xl text-lg leading-8 text-slate-200 sm:text-xl">
                {tr(
                  'Consola de DJ, pantalla para TV, buscador de YouTube y archivos locales, cola de canciones y peticiones por código QR. Todo conectado para que la música nunca se detenga.',
                  'DJ console, TV screen, YouTube and local-file search, song queue, and QR requests. Everything connected so the music never stops.'
                )}
              </p>

              <div className="mt-9 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
                <a
                  href={consoleUrl} onClick={requireAccountForConsole}
                  className="inline-flex items-center justify-center gap-2 rounded-full bg-gradient-to-r from-fuchsia-500 to-cyan-400 px-7 py-3.5 text-base font-extrabold text-white shadow-xl shadow-fuchsia-500/25 transition hover:brightness-110 focus:outline-none focus:ring-2 focus:ring-cyan-300 focus:ring-offset-2 focus:ring-offset-[#07080d]"
                >
                  <Disc3 className="h-5 w-5" aria-hidden="true" />
                  {tr('Entrar a la consola', 'Enter the console')}
                </a>
                {!account && (
                  <button
                    type="button"
                    onClick={() => openAuth('register')}
                    className="inline-flex items-center justify-center gap-2 rounded-full border border-fuchsia-300/40 bg-fuchsia-500/15 px-7 py-3.5 text-base font-extrabold text-white backdrop-blur transition hover:bg-fuchsia-500/25 focus:outline-none focus:ring-2 focus:ring-fuchsia-300 focus:ring-offset-2 focus:ring-offset-[#07080d]"
                  >
                    <UserPlus className="h-5 w-5" aria-hidden="true" />
                    {tr('Crear cuenta con correo', 'Create account with email')}
                  </button>
                )}
                <a
                  href={stageUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center justify-center gap-2 rounded-full border border-white/25 bg-white/10 px-7 py-3.5 text-base font-bold text-white backdrop-blur transition hover:bg-white/20 focus:outline-none focus:ring-2 focus:ring-white/70 focus:ring-offset-2 focus:ring-offset-[#07080d]"
                >
                  <Tv className="h-5 w-5" aria-hidden="true" />
                  {tr('Abrir pantalla TV', 'Open TV screen')}
                </a>
              </div>

              <ul className="mt-9 flex flex-wrap gap-x-6 gap-y-3 text-sm font-semibold text-slate-200">
                {[
                  tr('Doble pantalla', 'Dual screen'),
                  tr('Decks y crossfader', 'Decks and crossfader'),
                  tr('Control por QR', 'QR control'),
                  tr('YouTube + archivos locales', 'YouTube + local files'),
                ].map((item) => (
                  <li key={item} className="flex items-center gap-2">
                    <Check className="h-4 w-4 text-cyan-300" aria-hidden="true" />
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        <section id="funciones" className="relative py-20 sm:py-24">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="max-w-3xl">
              <p className="text-sm font-extrabold uppercase tracking-[0.22em] text-fuchsia-300">
                {tr('Todo en un solo sistema', 'Everything in one system')}
              </p>
              <h2 className="mt-3 text-3xl font-black tracking-tight text-white sm:text-5xl">
                {tr(
                  'Pensado para animar, mezclar y cantar sin interrupciones',
                  'Built to host, mix, and sing without interruptions'
                )}
              </h2>
              <p className="mt-5 text-lg leading-8 text-slate-400">
                {tr(
                  'Karaoke Pro Dual Screen reúne las herramientas que necesitas para una casa, un negocio, una fiesta privada o un evento completo.',
                  'Karaoke Pro Dual Screen brings together the tools you need for a home, a business, a private party, or a full event.'
                )}
              </p>
            </div>

            <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {features.map(({ icon: Icon, title, text }) => (
                <article
                  key={title}
                  className="group rounded-3xl border border-white/10 bg-white/[0.04] p-6 shadow-2xl shadow-black/20 transition duration-300 hover:-translate-y-1 hover:border-fuchsia-400/40 hover:bg-white/[0.07]"
                >
                  <div className="mb-5 grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br from-fuchsia-500/25 to-cyan-400/25 text-cyan-200 ring-1 ring-white/10">
                    <Icon className="h-6 w-6" aria-hidden="true" />
                  </div>
                  <h3 className="text-xl font-extrabold text-white">{title}</h3>
                  <p className="mt-3 leading-7 text-slate-400">{text}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="experiencia" className="border-y border-white/10 bg-white/[0.025] py-20 sm:py-24">
          <div className="mx-auto max-w-7xl space-y-20 px-4 sm:px-6 lg:px-8">
            <div className="grid items-center gap-10 lg:grid-cols-2 lg:gap-16">
              <div className="overflow-hidden rounded-[2rem] border border-white/10 shadow-2xl shadow-fuchsia-950/40">
                <img
                  src="/assets/portal/karaoke-remote.webp"
                  alt={tr(
                    'Invitado pidiendo una canción desde su teléfono durante una fiesta de karaoke',
                    'Guest requesting a song from their phone during a karaoke party'
                  )}
                  className="aspect-[4/3] h-full w-full object-cover"
                  loading="lazy"
                />
              </div>
              <div>
                <p className="inline-flex items-center gap-2 text-sm font-extrabold uppercase tracking-[0.22em] text-cyan-300">
                  <Smartphone className="h-4 w-4" aria-hidden="true" />
                  {tr('Tus invitados participan', 'Your guests join in')}
                </p>
                <h2 className="mt-3 text-3xl font-black tracking-tight text-white sm:text-5xl">
                  {tr('Que pidan su canción desde el teléfono', 'Let them request songs from their phone')}
                </h2>
                <p className="mt-5 text-lg leading-8 text-slate-400">
                  {tr(
                    'Comparte el código QR de la consola y cada invitado podrá buscar, pedir y seguir su turno desde el móvil. Menos interrupciones para ti y más participación para todos.',
                    'Share the console QR code and every guest can search, request, and follow their turn from their phone. Fewer interruptions for you and more participation for everyone.'
                  )}
                </p>
                <ul className="mt-7 space-y-3 text-slate-300">
                  {[
                    tr('Acceso rápido escaneando el QR', 'Fast access by scanning the QR code'),
                    tr('Peticiones conectadas con la cola principal', 'Requests connected to the main queue'),
                    tr('Experiencia pensada para teléfonos', 'Experience designed for phones'),
                  ].map((item) => (
                    <li key={item} className="flex gap-3">
                      <span className="mt-1 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-cyan-400/15 text-cyan-300">
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="grid items-center gap-10 lg:grid-cols-2 lg:gap-16">
              <div className="order-2 lg:order-1">
                <p className="inline-flex items-center gap-2 text-sm font-extrabold uppercase tracking-[0.22em] text-fuchsia-300">
                  <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
                  {tr('Control total del sonido', 'Total sound control')}
                </p>
                <h2 className="mt-3 text-3xl font-black tracking-tight text-white sm:text-5xl">
                  {tr('Una consola lista para el próximo tema', 'A console ready for the next song')}
                </h2>
                <p className="mt-5 text-lg leading-8 text-slate-400">
                  {tr(
                    'Prepara canciones en decks separados, ajusta volúmenes, usa el crossfader y mantén la energía entre cantante y cantante. La pantalla del público sigue su propio ritmo mientras tú controlas el espectáculo.',
                    'Prepare songs on separate decks, adjust volumes, use the crossfader, and keep the energy going between singers. The audience screen follows its own pace while you control the show.'
                  )}
                </p>
                <div className="mt-8 grid grid-cols-3 gap-3 text-center">
                  {[
                    ['2', tr('pantallas', 'screens')],
                    ['QR', tr('peticiones', 'requests')],
                    ['DJ', tr('mezclador', 'mixer')],
                  ].map(([value, label]) => (
                    <div key={label} className="rounded-2xl border border-white/10 bg-black/25 px-3 py-4">
                      <div className="text-2xl font-black text-white">{value}</div>
                      <div className="mt-1 text-xs font-semibold uppercase tracking-wider text-slate-500">{label}</div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="order-1 overflow-hidden rounded-[2rem] border border-white/10 shadow-2xl shadow-cyan-950/40 lg:order-2">
                <img
                  src="/assets/portal/karaoke-mixer.webp"
                  alt={tr(
                    'Consola profesional de karaoke con dos decks, mezclador y micrófono',
                    'Professional karaoke console with two decks, mixer, and microphone'
                  )}
                  className="aspect-[4/3] h-full w-full object-cover"
                  loading="lazy"
                />
              </div>
            </div>
          </div>
        </section>

        <section id="como-funciona" className="py-20 sm:py-24">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-3xl text-center">
              <p className="text-sm font-extrabold uppercase tracking-[0.22em] text-cyan-300">
                {tr('En tres pasos', 'In three steps')}
              </p>
              <h2 className="mt-3 text-3xl font-black tracking-tight text-white sm:text-5xl">
                {tr('La fiesta empieza en minutos', 'The party starts in minutes')}
              </h2>
            </div>

            <div className="mt-12 grid gap-5 md:grid-cols-3">
              {steps.map((step) => (
                <article key={step.number} className="relative overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-b from-white/[0.07] to-white/[0.025] p-7">
                  <span className="text-6xl font-black text-white/[0.07]">{step.number}</span>
                  <h3 className="mt-2 text-2xl font-extrabold text-white">{step.title}</h3>
                  <p className="mt-3 leading-7 text-slate-400">{step.text}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="acceso" className="relative overflow-hidden py-20 sm:py-24">
          <div className="absolute left-1/2 top-0 -z-10 h-96 w-96 -translate-x-1/2 rounded-full bg-fuchsia-600/20 blur-3xl" />
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-3xl text-center">
              <p className="text-sm font-extrabold uppercase tracking-[0.22em] text-fuchsia-300">
                {tr('Elige tu pantalla', 'Choose your screen')}
              </p>
              <h2 className="mt-3 text-3xl font-black tracking-tight text-white sm:text-5xl">
                {tr('Entra a Karaoke Pro', 'Enter Karaoke Pro')}
              </h2>
              <p className="mt-5 text-lg leading-8 text-slate-400">
                {tr(
                  'Abre la consola en la computadora principal y la pantalla de escenario en tu TV. Los invitados entran escaneando el QR que muestra la consola.',
                  'Open the console on the main computer and the stage screen on your TV. Guests enter by scanning the QR code shown by the console.'
                )}
              </p>
            </div>

            <div className="mt-12 grid gap-5 md:grid-cols-3">
              <a
                href={consoleUrl} onClick={requireAccountForConsole}
                className="group rounded-3xl border border-fuchsia-400/30 bg-gradient-to-b from-fuchsia-500/15 to-white/[0.04] p-7 transition hover:-translate-y-1 hover:border-fuchsia-300/60 focus:outline-none focus:ring-2 focus:ring-fuchsia-300"
              >
                <Disc3 className="h-9 w-9 text-fuchsia-300" aria-hidden="true" />
                <h3 className="mt-5 text-2xl font-extrabold text-white">{tr('Consola del DJ', 'DJ console')}</h3>
                <p className="mt-3 leading-7 text-slate-400">
                  {tr(
                    'Busca canciones, controla los decks, la cola, el micrófono y el código QR.',
                    'Search songs and control the decks, queue, microphone, and QR code.'
                  )}
                </p>
                <span className="mt-6 inline-flex items-center gap-2 font-bold text-fuchsia-200">
                  {tr('Abrir consola', 'Open console')} <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" aria-hidden="true" />
                </span>
              </a>

              <a
                href={stageUrl}
                target="_blank"
                rel="noreferrer"
                className="group rounded-3xl border border-cyan-400/30 bg-gradient-to-b from-cyan-400/15 to-white/[0.04] p-7 transition hover:-translate-y-1 hover:border-cyan-300/60 focus:outline-none focus:ring-2 focus:ring-cyan-300"
              >
                <Tv className="h-9 w-9 text-cyan-300" aria-hidden="true" />
                <h3 className="mt-5 text-2xl font-extrabold text-white">{tr('Pantalla para TV', 'TV screen')}</h3>
                <p className="mt-3 leading-7 text-slate-400">
                  {tr(
                    'Muestra el escenario y la letra en una segunda pantalla para todo el público.',
                    'Show the stage and lyrics on a second screen for the whole audience.'
                  )}
                </p>
                <span className="mt-6 inline-flex items-center gap-2 font-bold text-cyan-200">
                  {tr('Abrir escenario', 'Open stage')} <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" aria-hidden="true" />
                </span>
              </a>

              <a
                href={consoleUrl} onClick={requireAccountForConsole}
                className="group rounded-3xl border border-white/10 bg-white/[0.04] p-7 transition hover:-translate-y-1 hover:border-white/30 focus:outline-none focus:ring-2 focus:ring-white/60"
              >
                <Users className="h-9 w-9 text-purple-300" aria-hidden="true" />
                <h3 className="mt-5 text-2xl font-extrabold text-white">{tr('Invitados por QR', 'Guests by QR')}</h3>
                <p className="mt-3 leading-7 text-slate-400">
                  {tr(
                    'Abre la consola y muestra su código QR para que pidan canciones desde el teléfono.',
                    'Open the console and show its QR code so guests can request songs from their phones.'
                  )}
                </p>
                <span className="mt-6 inline-flex items-center gap-2 font-bold text-purple-200">
                  {tr('Mostrar el QR', 'Show the QR code')} <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" aria-hidden="true" />
                </span>
              </a>
            </div>

            <div className="mt-10 flex items-start gap-3 rounded-3xl border border-white/10 bg-black/25 p-5 text-sm leading-6 text-slate-400">
              <ListMusic className="mt-0.5 h-5 w-5 shrink-0 text-cyan-300" aria-hidden="true" />
              <p>
                {tr(
                  'Consejo: deja la consola abierta en la computadora principal. Así la TV y los teléfonos de tus invitados se mantienen sincronizados durante toda la fiesta.',
                  'Tip: keep the console open on the main computer. That keeps the TV and your guests’ phones synchronized throughout the party.'
                )}
              </p>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-white/10 bg-black/30">
        <div className="mx-auto flex max-w-7xl flex-col gap-5 px-4 py-10 text-sm text-slate-500 sm:px-6 md:flex-row md:items-center md:justify-between lg:px-8">
          <div>
            <p className="font-extrabold text-slate-200">Karaoke Pro Dual Screen</p>
            <p className="mt-1">
              {tr('DL Mix-Master Pro · Consola, TV y peticiones por QR', 'DL Mix-Master Pro · Console, TV, and QR requests')}
            </p>
            <p className="mt-1">© 2026 López Digital Media. {tr('Todos los derechos reservados.', 'All rights reserved.')}</p>
          </div>
          <nav className="flex flex-wrap gap-x-6 gap-y-2" aria-label={tr('Accesos del pie de página', 'Footer links')}>
            <a className="transition hover:text-white" href="#funciones">{tr('Funciones', 'Features')}</a>
            <a className="transition hover:text-white" href={consoleUrl} onClick={requireAccountForConsole}>{tr('Consola', 'Console')}</a>
            <a className="transition hover:text-white" href={stageUrl} target="_blank" rel="noreferrer">{tr('Pantalla TV', 'TV screen')}</a>
            {!account && (
              <button type="button" className="transition hover:text-white" onClick={() => openAuth('register')}>
                {tr('Registrarse', 'Register')}
              </button>
            )}
            <button type="button" className="transition hover:text-white" onClick={() => setLegalOpen(true)}>
              {tr('Términos y condiciones', 'Terms and Conditions')}
            </button>
          </nav>
        </div>
      </footer>


      <LegalModal isOpen={legalOpen} initialTab="terms" onClose={() => setLegalOpen(false)} />

      <AuthDialog
        open={authOpen}
        initialMode={authMode}
        onClose={() => setAuthOpen(false)}
        onAuthenticated={handleAuthenticated}
        notice={authNotice}
      />
    </div>
  );
}
