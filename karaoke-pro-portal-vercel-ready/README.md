<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/669a187a-755d-4372-b3e1-5100d10f733f

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

## Portal de presentación

La ruta principal (`/`) muestra el portal público de Karaoke Pro Dual Screen con imágenes, funciones y accesos directos.

- Portal: `/` o `/?mode=portal`
- Consola del DJ: `/?mode=console`
- Pantalla para TV: `/?mode=stage`
- Control remoto de invitados: se entra escaneando el código QR que muestra la consola.

Los enlaces QR y de sesión existentes siguen abriendo directamente la aplicación, sin pasar por el portal.

El portal incluye botón flotante y selector de idiomas con banderas (español, inglés, portugués, francés, italiano, alemán, japonés, coreano, chino, ruso y árabe) y registro/inicio de sesión con correo. La consola del DJ exige cuenta: sin registrarse o iniciar sesión, los accesos a la consola abren el registro y el enlace directo `?mode=console` vuelve al portal. La pantalla TV y los invitados por QR no necesitan cuenta. En el portal aparece abajo una tarjeta opcional y cerrable para registrarse o iniciar sesión con correo. La consola incluye botón **Inicio / Home**, botón visible de **Ajustes / Settings** y los mismos idiomas con banderas dentro de Ajustes. Los textos principales están traducidos; algunos textos largos o dinámicos pueden mostrarse temporalmente en inglés mientras se completa la traducción. Por ahora las cuentas se guardan localmente en el navegador y dispositivo del usuario; para cuentas sincronizadas entre dispositivos y verificación/recuperación por correo se debe conectar un servicio de autenticación como Firebase Auth o Supabase Auth.


## Continuar con Google

El formulario con correo y el botón **Continuar con Google** conviven en la misma ventana. La configuración web del proyecto Firebase **Karaoke Pro** (`karaoke-pro-1f866`) ya está puesta en `src/lib/googleAuth.ts`, con Authentication y el proveedor Google habilitados. Las variables `VITE_FIREBASE_*` pueden sobrescribirla si el proyecto cambia. Si se prueba desde un dominio nuevo, ese dominio debe agregarse en Firebase Console > Authentication > Settings > Authorized domains.
