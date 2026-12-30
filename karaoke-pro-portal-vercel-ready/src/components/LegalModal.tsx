import { useEffect, useRef } from 'react';
import {
  ShieldCheck,
  X,
  HardDrive,
  FolderOpen,
  Youtube,
  Smartphone,
  Headphones,
  Copyright,
} from 'lucide-react';
import { useTranslation } from '../lib/i18n';

export type LegalTab = 'terms' | 'privacy' | 'all';

interface LegalModalProps {
  isOpen: boolean;
  initialTab?: LegalTab;
  onClose: () => void;
}

export function LegalModal({ isOpen, initialTab = 'all', onClose }: LegalModalProps) {
  const { tr } = useTranslation();
  const scrollBodyRef = useRef<HTMLDivElement>(null);
  const termsAnchorRef = useRef<HTMLDivElement>(null);
  const privacyAnchorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    if (initialTab === 'terms' && termsAnchorRef.current) {
      termsAnchorRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else if (initialTab === 'privacy' && privacyAnchorRef.current) {
      privacyAnchorRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else if (scrollBodyRef.current) {
      scrollBodyRef.current.scrollTop = 0;
    }
  }, [isOpen, initialTab]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      id="legal-modal-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
    >
      <div
        id="legal-modal-content"
        role="dialog"
        aria-modal="true"
        aria-label={tr('Política de Privacidad y Términos', 'Privacy Policy & Terms')}
        className="bg-[#12141A] border border-white/15 rounded-2xl max-w-lg w-full shadow-2xl relative text-slate-200 flex flex-col max-h-[88vh] overflow-hidden ring-1 ring-cyan-500/20"
      >
        {/* Fixed Top Modal Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-white/10 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-400/35 flex items-center justify-center text-cyan-400 shrink-0">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <span className="text-[9.5px] uppercase tracking-widest text-slate-400 font-bold block">
                DL MIX-MASTER PRO
              </span>
              <h3 className="text-base font-bold text-white tracking-tight truncate">
                {tr('Política de Privacidad y Términos', 'Privacy Policy & Terms')}
              </h3>
            </div>
          </div>

          <button
            id="btn-close-legal-modal"
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-white/10 transition-colors shrink-0"
            aria-label={tr('Cerrar', 'Close')}
            title={tr('Cerrar', 'Close')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Legal Content */}
        <div
          id="legal-modal-scroll-body"
          ref={scrollBodyRef}
          className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-3 text-xs leading-relaxed text-slate-300"
        >
          {/* 1. Datos locales y cookies */}
          <section
            id="legal-section-local-data"
            ref={privacyAnchorRef}
            className="bg-[#090B0F] border border-white/10 rounded-xl p-3.5 space-y-1.5"
          >
            <div className="flex items-center gap-2 font-bold text-cyan-300">
              <HardDrive className="w-4 h-4 shrink-0" />
              <h4>{tr('1. Datos locales y cookies', '1. Local Data & Cookies')}</h4>
            </div>
            <p className="text-[11.5px] text-slate-300">
              {tr(
                'DL Mix-Master Pro almacena únicamente preferencias de consola, idioma (ES/EN), cola de reproducción, puntos Hot Cue e historial localmente en el navegador del usuario (localStorage y almacenamiento de sesión). No recopilamos, vendemos ni compartimos datos personales con terceros, y puedes eliminar toda la información en cualquier momento desde Ajustes mediante «Limpiar cookies / datos».',
                'DL Mix-Master Pro stores only console preferences, language (ES/EN), playback queue, Hot Cue points, and history locally in your browser (localStorage and session storage). We do not collect, sell, or share personal data with third parties, and you can delete all stored data at any time from Settings using "Clear cookies / data".'
              )}
            </p>
          </section>

          {/* 2. Archivos locales */}
          <section
            id="legal-section-local-files"
            className="bg-[#090B0F] border border-white/10 rounded-xl p-3.5 space-y-1.5"
          >
            <div className="flex items-center gap-2 font-bold text-emerald-300">
              <FolderOpen className="w-4 h-4 shrink-0" />
              <h4>{tr('2. Archivos locales (MP3 / MP4)', '2. Local Media Files (MP3 / MP4)')}</h4>
            </div>
            <p className="text-[11.5px] text-slate-300">
              {tr(
                'Todos los archivos de audio y video locales (MP3, MP4, WebM, CDG y carpetas del equipo) se procesan directamente en la memoria del navegador para su mezcla y reproducción en cabina. Estos archivos nunca se suben, copian ni transmiten a servidores externos.',
                'All local audio and video files (MP3, MP4, WebM, CDG, and device folders) are processed directly inside your browser memory for live mixing and booth playback. These files are never uploaded, copied, or transmitted to external servers.'
              )}
            </p>
          </section>

          {/* 3. Servicios de terceros (YouTube) */}
          <section
            id="legal-section-youtube"
            ref={termsAnchorRef}
            className="bg-[#090B0F] border border-white/10 rounded-xl p-3.5 space-y-1.5"
          >
            <div className="flex items-center gap-2 font-bold text-red-300">
              <Youtube className="w-4 h-4 shrink-0" />
              <h4>{tr('3. Servicios de terceros (YouTube)', '3. Third-Party Services (YouTube)')}</h4>
            </div>
            <p className="text-[11.5px] text-slate-300">
              {tr(
                'Las búsquedas y reproducciones desde YouTube se realizan mediante su reproductor oficial incrustado y están sujetas a los Términos del Servicio y Política de Privacidad de YouTube / Google. DL Mix-Master Pro no aloja, almacena ni descarga videos de plataformas externas.',
                'YouTube searches and playback run strictly through its official embedded player and are subject to the YouTube / Google Terms of Service and Privacy Policy. DL Mix-Master Pro does not host, store, or download videos from external platforms.'
              )}
            </p>
          </section>

          {/* 4. Control remoto QR y segunda pantalla */}
          <section
            id="legal-section-remote-sync"
            className="bg-[#090B0F] border border-white/10 rounded-xl p-3.5 space-y-1.5"
          >
            <div className="flex items-center gap-2 font-bold text-amber-300">
              <Smartphone className="w-4 h-4 shrink-0" />
              <h4>{tr('4. Control remoto QR y segunda pantalla', '4. QR Remote Control & Second Screen')}</h4>
            </div>
            <p className="text-[11.5px] text-slate-300">
              {tr(
                'La vinculación por código QR y la proyección hacia la segunda pantalla (TV) sincronizan únicamente comandos de transporte, mezcla, volumen y cola para operar la sesión activa de cabina. Los códigos de enlace son temporales y solo aplican mientras la consola está abierta.',
                'QR code pairing and Second Screen (TV) projection synchronize only transport, mixing, volume, and queue commands to operate the active booth session. Pairing codes are temporary and remain active only while the console is open.'
              )}
            </p>
          </section>

          {/* 5. Uso en cabina y contacto */}
          <section
            id="legal-section-booth-contact"
            className="bg-[#090B0F] border border-white/10 rounded-xl p-3.5 space-y-1.5"
          >
            <div className="flex items-center gap-2 font-bold text-slate-100">
              <Headphones className="w-4 h-4 shrink-0 text-cyan-400" />
              <h4>{tr('5. Uso en cabina y contacto', '5. Booth Use & Support Contact')}</h4>
            </div>
            <p className="text-[11.5px] text-slate-300">
              {tr(
                'El operador, DJ o establecimiento es responsable de contar con los permisos o licencias aplicables para la reproducción pública en eventos y locales. Para soporte técnico o consultas sobre DL Mix-Master Pro, escribe a soporte@dlmixmasterpro.app.',
                'The operator, DJ, or venue is responsible for holding any applicable public performance rights or licenses for events and commercial venues. For technical support or inquiries regarding DL Mix-Master Pro, contact soporte@dlmixmasterpro.app.'
              )}
            </p>
          </section>
          {/* 6. Propiedad y uso permitido */}
          <section
            id="legal-section-ownership"
            className="bg-[#090B0F] border border-white/10 rounded-xl p-3.5 space-y-1.5"
          >
            <div className="flex items-center gap-2 font-bold text-cyan-300">
              <Copyright className="w-4 h-4 shrink-0" />
              <h4>{tr('6. Propiedad y uso permitido', '6. Ownership and Permitted Use')}</h4>
            </div>
            <p className="text-[11.5px] text-slate-300">
              {tr(
                'Esta aplicación, su código, diseño, nombre y logo son propiedad de López Digital Media / Darwin Lopez. Está prohibido copiarla, reproducirla, reempaquetarla, redistribuirla o publicarla en Google Play u otras tiendas sin autorización escrita. El acceso se concede únicamente para usar el servicio.',
                'This application, its code, design, name, and logo are the property of López Digital Media / Darwin Lopez. Copying, reproducing, repackaging, redistributing, or publishing it on Google Play or other stores without written authorization is prohibited. Access is granted solely to use the service.'
              )}
            </p>
          </section>
        </div>

        {/* Fixed Bottom Modal Footer with Close Button */}
        <div className="px-5 py-3 border-t border-white/10 flex items-center justify-end shrink-0 bg-[#0D0E12]">
          <button
            id="btn-legal-modal-ok"
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold transition-colors"
          >
            {tr('Cerrar', 'Close')}
          </button>
        </div>
      </div>
    </div>
  );
}
