import { FormEvent, useEffect, useState } from 'react';
import { Eye, EyeOff, LoaderCircle, LockKeyhole, Mail, Mic2, UserRound, X } from 'lucide-react';
import { useTranslation } from '../lib/i18n';
import {
  AuthError,
  LocalAccount,
  loginAccount,
  registerAccount,
  saveGoogleAccount,
} from '../lib/localAuth';
import {
  isGoogleAuthConfigured,
  loginWithEmail,
  registerWithEmail,
  signInWithGoogle,
} from '../lib/googleAuth';

export type AuthMode = 'register' | 'login';

interface AuthDialogProps {
  open: boolean;
  initialMode: AuthMode;
  onClose: () => void;
  onAuthenticated: (account: LocalAccount) => void;
  notice?: string;
}

export default function AuthDialog({
  open,
  initialMode,
  onClose,
  onAuthenticated,
  notice,
}: AuthDialogProps) {
  const { tr } = useTranslation();
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleSubmitting, setIsGoogleSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setMode(initialMode);
    setError('');
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
  }, [initialMode, open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose, open]);

  if (!open) return null;

  const errorMessage = (caught: unknown) => {
    if (!(caught instanceof AuthError)) {
      return tr('No se pudo completar el acceso. Inténtalo otra vez.', 'Access could not be completed. Please try again.');
    }

    switch (caught.code) {
      case 'invalid_name':
        return tr('Escribe tu nombre.', 'Enter your name.');
      case 'invalid_email':
        return tr('Escribe un correo electrónico válido.', 'Enter a valid email address.');
      case 'weak_password':
        return tr('La contraseña debe tener al menos 8 caracteres.', 'Password must be at least 8 characters.');
      case 'password_mismatch':
        return tr('Las contraseñas no coinciden.', 'Passwords do not match.');
      case 'email_exists':
        return tr('Ese correo ya está registrado. Inicia sesión.', 'That email is already registered. Sign in instead.');
      case 'invalid_credentials':
        return tr('Correo o contraseña incorrectos.', 'Incorrect email or password.');
      case 'storage_unavailable':
        return tr('Este navegador no permitió guardar la cuenta.', 'This browser did not allow the account to be saved.');
      default:
        return tr('No se pudo completar el acceso. Inténtalo otra vez.', 'Access could not be completed. Please try again.');
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setIsSubmitting(true);

    try {
      if (mode === 'register') {
        if (!name.trim()) throw new AuthError('invalid_name');
        if (password.length < 8) throw new AuthError('weak_password');
        if (password !== confirmPassword) throw new AuthError('password_mismatch');
      }
      let account;
      try {
        const profile =
          mode === 'register'
            ? await registerWithEmail(name, email, password)
            : await loginWithEmail(email, password);
        account = saveGoogleAccount(profile);
      } catch (firebaseError) {
        const code = (firebaseError as { code?: string })?.code || '';
        if (code === 'auth/email-already-in-use') throw new AuthError('email_exists');
        if (code === 'auth/weak-password') throw new AuthError('weak_password');
        if (code === 'auth/invalid-email') throw new AuthError('invalid_email');
        // Local fallback: accounts created locally before Firebase email
        // was enabled, or Firebase unreachable. If the local attempt also
        // fails, surface its message with the Firebase code for support.
        try {
          account =
            mode === 'register'
              ? await registerAccount(name, email, password, confirmPassword)
              : await loginAccount(email, password);
        } catch (localError) {
          const base = errorMessage(localError);
          setError(code ? `${base} (${code})` : base);
          return;
        }
      }
      onAuthenticated(account);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError('');
    if (!isGoogleAuthConfigured()) {
      setError(
        tr(
          'Falta conectar Google en Firebase para Karaoke Pro. El formulario con correo sí funciona.',
          'Google still needs to be connected in Firebase for Karaoke Pro. The email form still works.'
        )
      );
      return;
    }

    setIsGoogleSubmitting(true);
    try {
      const profile = await signInWithGoogle();
      onAuthenticated(saveGoogleAccount(profile));
    } catch (caught) {
      const code =
        (caught as { code?: string })?.code || (caught instanceof Error ? caught.message : '');
      if (code.includes('google_redirect_started')) {
        setError(
          tr(
            'Abriendo Karaoke Pro en una pestaña nueva para entrar con Google…',
            'Opening Karaoke Pro in a new tab to sign in with Google…'
          )
        );
      } else {
        setError(
          tr(
            `No se pudo entrar con Google (${code || 'sin código'}). Inténtalo otra vez.`,
            `Could not sign in with Google (${code || 'no code'}). Please try again.`
          )
        );
      }
    } finally {
      setIsGoogleSubmitting(false);
    }
  };

  const inputClass =
    'w-full rounded-2xl border border-white/10 bg-black/35 py-3 pl-11 pr-11 text-sm text-white outline-none transition placeholder:text-slate-500 focus:border-cyan-300/70 focus:ring-2 focus:ring-cyan-300/20';

  return (
    <div
      className="fixed inset-0 z-[80] grid place-items-center overflow-y-auto bg-black/75 px-4 py-8 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-dialog-title"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="relative w-full max-w-md overflow-hidden rounded-[2rem] border border-white/10 bg-[#0d0f16] shadow-2xl shadow-fuchsia-950/50">
        <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-fuchsia-500 via-purple-500 to-cyan-400" />
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 grid h-9 w-9 place-items-center rounded-full border border-white/10 bg-white/5 text-slate-300 transition hover:bg-white/10 hover:text-white"
          aria-label={tr('Cerrar', 'Close')}
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>

        <div className="p-6 sm:p-8">
          <div className="mb-6 flex items-center gap-3 pr-10">
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-fuchsia-500 via-purple-500 to-cyan-400 shadow-lg shadow-fuchsia-500/30">
              <Mic2 className="h-6 w-6 text-white" aria-hidden="true" />
            </span>
            <div>
              <h2 id="auth-dialog-title" className="text-2xl font-black tracking-tight text-white">
                {mode === 'register'
                  ? tr('Crea tu cuenta', 'Create your account')
                  : tr('Bienvenido otra vez', 'Welcome back')}
              </h2>
              <p className="mt-1 text-sm text-slate-400">
                {mode === 'register'
                  ? tr('Regístrate con tu correo para entrar a Karaoke Pro.', 'Register with your email to access Karaoke Pro.')
                  : tr('Inicia sesión con tu correo y contraseña.', 'Sign in with your email and password.')}
              </p>
            </div>
          </div>

          {notice && (
            <p className="mb-5 rounded-2xl border border-amber-300/30 bg-amber-300/10 px-4 py-3 text-sm font-bold leading-6 text-amber-100">
              {notice}
            </p>
          )}

          <div className="mb-6 grid grid-cols-2 rounded-full border border-white/10 bg-black/30 p-1" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'register'}
              onClick={() => {
                setMode('register');
                setError('');
              }}
              className={`rounded-full px-4 py-2.5 text-sm font-extrabold transition ${
                mode === 'register' ? 'bg-white text-slate-950' : 'text-slate-400 hover:text-white'
              }`}
            >
              {tr('Registrarse', 'Register')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              onClick={() => {
                setMode('login');
                setError('');
              }}
              className={`rounded-full px-4 py-2.5 text-sm font-extrabold transition ${
                mode === 'login' ? 'bg-white text-slate-950' : 'text-slate-400 hover:text-white'
              }`}
            >
              {tr('Iniciar sesión', 'Sign in')}
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <label className="block">
                <span className="mb-2 block text-sm font-bold text-slate-200">{tr('Nombre', 'Name')}</span>
                <span className="relative block">
                  <UserRound className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
                  <input
                    className={inputClass}
                    type="text"
                    autoComplete="name"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    placeholder={tr('Tu nombre', 'Your name')}
                    required
                  />
                </span>
              </label>
            )}

            <label className="block">
              <span className="mb-2 block text-sm font-bold text-slate-200">
                {tr('Correo electrónico', 'Email address')}
              </span>
              <span className="relative block">
                <Mail className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
                <input
                  className={inputClass}
                  type="email"
                  autoComplete="email"
                  inputMode="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="nombre@correo.com"
                  required
                />
              </span>
            </label>

            <label className="block">
              <span className="mb-2 block text-sm font-bold text-slate-200">{tr('Contraseña', 'Password')}</span>
              <span className="relative block">
                <LockKeyhole className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
                <input
                  className={inputClass}
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder={mode === 'register' ? tr('Mínimo 8 caracteres', 'At least 8 characters') : '••••••••'}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((current) => !current)}
                  className="absolute right-3 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full text-slate-400 transition hover:bg-white/10 hover:text-white"
                  aria-label={showPassword ? tr('Ocultar contraseña', 'Hide password') : tr('Mostrar contraseña', 'Show password')}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                </button>
              </span>
            </label>

            {mode === 'register' && (
              <label className="block">
                <span className="mb-2 block text-sm font-bold text-slate-200">
                  {tr('Confirmar contraseña', 'Confirm password')}
                </span>
                <span className="relative block">
                  <LockKeyhole className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
                  <input
                    className={inputClass}
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                    placeholder={tr('Repite tu contraseña', 'Repeat your password')}
                    required
                  />
                </span>
              </label>
            )}

            {error && (
              <p className="rounded-2xl border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm font-semibold text-red-200" role="alert">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="flex w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-fuchsia-500 to-cyan-400 px-6 py-3.5 text-base font-extrabold text-white shadow-xl shadow-fuchsia-500/20 transition hover:brightness-110 disabled:cursor-wait disabled:opacity-70"
            >
              {isSubmitting && <LoaderCircle className="h-5 w-5 animate-spin" aria-hidden="true" />}
              {mode === 'register'
                ? tr('Crear cuenta y entrar', 'Create account and enter')
                : tr('Iniciar sesión y entrar', 'Sign in and enter')}
            </button>
          </form>

          <div className="my-5 flex items-center gap-3" aria-hidden="true">
            <span className="h-px flex-1 bg-white/10" />
            <span className="text-xs font-semibold text-slate-500">{tr('o continúa con', 'or continue with')}</span>
            <span className="h-px flex-1 bg-white/10" />
          </div>

          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={isGoogleSubmitting}
            className="flex w-full items-center justify-center gap-3 rounded-full border border-slate-300 bg-white px-6 py-3.5 text-base font-extrabold text-slate-800 shadow-lg transition hover:bg-slate-100 disabled:cursor-wait disabled:opacity-70"
          >
            {isGoogleSubmitting ? (
              <LoaderCircle className="h-5 w-5 animate-spin" aria-hidden="true" />
            ) : (
              <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
                <path fill="#4285F4" d="M23.5 12.3c0-.9-.1-1.5-.3-2.2H12v4.3h6.5c-.1 1.1-.8 2.7-2.4 3.8l3.7 2.9c2.3-2.1 3.7-5.1 3.7-8.8z" />
                <path fill="#34A853" d="M12 24c3.2 0 5.9-1.1 7.9-2.9l-3.7-2.9c-1 .7-2.4 1.2-4.2 1.2-3.2 0-5.9-2.1-6.8-5l-3.9 3C3.2 21.3 7.3 24 12 24z" />
                <path fill="#FBBC05" d="M5.2 14.4c-.2-.7-.4-1.5-.4-2.4s.1-1.7.4-2.4l-3.9-3C.5 8.2 0 10 0 12s.5 3.8 1.3 5.4l3.9-3z" />
                <path fill="#EA4335" d="M12 4.7c1.8 0 3 .8 3.7 1.4l3.3-3.2C17.9 1.1 15.2 0 12 0 7.3 0 3.2 2.7 1.3 6.6l3.9 3c.9-2.9 3.6-4.9 6.8-4.9z" />
              </svg>
            )}
            {tr('Continuar con Google', 'Continue with Google')}
          </button>

          <p className="mt-5 text-center text-xs leading-5 text-slate-500">
            {tr(
              'Tu cuenta queda guardada de forma segura y puedes entrar desde cualquier dispositivo.',
              'Your account is saved securely and you can sign in from any device.'
            )}
          </p>
        </div>
      </div>
    </div>
  );
}
