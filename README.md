# Kaishu

Notas, proyectos y correo en un solo panel, sincronizado entre la PC y el celu.

- **Notas:** pendientes que vas tachando. Las de días anteriores se marcan como *arrastradas*, las vencidas en rojo, y las hechas quedan tachadas hasta el día siguiente (quedan guardadas como historial).
- **Fecha límite y aviso:** el botón del reloj al anotar, o tocando la nota. Con fecha aparece **Agendar en Calendar** (te avisa Google Calendar a la hora exacta) y, si elegís un aviso, te llega una **notificación push aunque la app esté cerrada**.
- **Proyectos:** ideas con descripción y estado (Idea, En marcha, En pausa, Hecho).
- **Correo:** cuántos mails sin leer tenés en cada Gmail conectado, agrupados por remitente (ej. Mercado Pago 5, Galicia 2). Solo lee el remitente de los sin leer, nunca el contenido.
- **Notas programadas y que se repiten:** en la fila del reloj (o al editar) elegís *Repetir* (todos los días, cada semana, cada 2 semanas, cada mes, cada año) y *Aparece desde*. Al tacharla vuelve sola en la próxima fecha; las que todavía no tocan quedan en *Programadas*.
- **Compartir a KNotas (Android):** desde cualquier app, *Compartir → KNotas* guarda el texto o link como nota o proyecto. Si ya tenías la app instalada, desinstalala y volvé a instalarla para que aparezca en el menú.
- **Dictado por voz:** el micrófono de la barra escribe lo que decís (el ojo se pone a escuchar).
- **Google Calendar (cuenta personal):** en *Ajustes → Conectar Calendar*. Muestra tu agenda de hoy arriba de las notas y el botón *Agendar en mi Calendar* crea el evento directo.
- **Clima y dólar:** clima de CABA (o tu ubicación, desde Ajustes) con Open-Meteo, y dólar blue/oficial con DolarAPI.
- **Eliminar** pide confirmación 3 veces. **Fondo** e intensidad de los paneles en Ajustes.

Mientras no completes `firebase-config.js`, la app funciona en **modo local** (solo en ese dispositivo).

---

## Configurar (una sola vez, ~30 minutos)

### 1. Subir al repo
Usá **el mismo repo de la versión anterior** (`kaishu-notas`): así, la primera vez que la abras en el celu, la app nueva importa sola tus notas viejas.
Reemplazá todos los archivos por los de esta carpeta, incluida `.github/` (es una carpeta oculta: arrastrala igual).
Borrá los archivos viejos que ya no están. La app queda en `https://<tu-usuario>.github.io/kaishu-notas/`.

### 2. Crear el proyecto de Firebase
1. Entrá a <https://console.firebase.google.com> → **Agregar proyecto** → nombre `kaishu` → podés desactivar Google Analytics.
2. En la página del proyecto, tocá el ícono **Web `</>`** → apodo `kaishu` → **Registrar app** (sin Hosting).
3. Te muestra un bloque `firebaseConfig = { apiKey: ..., ... }`. Copiá esos 6 valores en `firebase-config.js`, dentro de `firebase: { ... }`.

### 3. Activar el login y la base de datos
1. **Compilación → Authentication → Comenzar → Google → Habilitar** → elegí tu mail como correo de asistencia → Guardar.
2. En **Authentication → Configuración → Dominios autorizados → Agregar dominio**: `<tu-usuario>.github.io`.
3. **Compilación → Firestore Database → Crear base de datos** → ubicación `southamerica-east1` (San Pablo) → **modo de producción**.
4. En Firestore, pestaña **Reglas**: borrá todo, pegá el contenido de `firestore.rules` y tocá **Publicar**. Esto hace que solo vos puedas leer tus datos.

### 4. Gmail (varias cuentas)
1. Entrá a <https://console.cloud.google.com> y arriba elegí el proyecto **kaishu** (es el mismo que creó Firebase).
2. **APIs y servicios → Biblioteca** → buscá **Gmail API** → **Habilitar**.
3. **APIs y servicios → Pantalla de consentimiento de OAuth** (o "Google Auth Platform"): tipo **Externo**, nombre `Kaishu`, tu mail de soporte y de contacto.
   - En **Acceso a los datos / Permisos**, agregá `.../auth/gmail.metadata` (deja ver remitentes, asuntos y etiquetas, pero no el contenido de los mails; la app solo usa el remitente).
   - En **Público / Usuarios de prueba**, agregá **cada cuenta de Gmail** que quieras ver.
4. **Credenciales → Crear credenciales → ID de cliente de OAuth** → tipo **Aplicación web** → en **Orígenes de JavaScript autorizados** agregá `https://<tu-usuario>.github.io` → Crear.
5. Copiá el **ID de cliente** (termina en `.apps.googleusercontent.com`) en `googleClientId` de `firebase-config.js`.

Al conectar cada cuenta, Google va a decir que la app "no está verificada": es normal porque es una app tuya. Tocá **Configuración avanzada → Ir a Kaishu**.
La conexión dura una hora; después tocá **↻** en la cuenta y se renueva (a veces abre una ventanita de Google un segundo).
Mientras la app esté en modo "prueba" en Google, cada tanto (aprox. una vez por semana) te va a pedir aceptar de nuevo.

### 4 bis. Google Calendar
En Google Cloud → *APIs y servicios → Biblioteca* → **Google Calendar API → Habilitar** (mismo proyecto). No hace falta otro ID de cliente.

### 5. Notificaciones push
1. En Firebase: ⚙️ **Configuración del proyecto → Cloud Messaging → Certificados push web → Generar par de claves**. Copiá la clave en `vapidKey` de `firebase-config.js`.
2. ⚙️ **Configuración del proyecto → Cuentas de servicio → Generar nueva clave privada**. Se descarga un `.json`. **No lo subas al repo.**
3. En GitHub, en el repo: **Settings → Secrets and variables → Actions**:
   - Pestaña **Secrets → New repository secret**: nombre `FIREBASE_SERVICE_ACCOUNT`, valor: pegá **todo el contenido** del `.json`.
   - Pestaña **Variables → New repository variable**: nombre `APP_URL`, valor `https://<tu-usuario>.github.io/kaishu-notas/`.
4. Después borrá el `.json` de tu PC (ya quedó guardado en GitHub como secreto).
5. Pestaña **Actions** del repo: si pide habilitar los workflows, habilitalos. Podés probarlo con **Recordatorios de Kaishu → Run workflow**.
6. En cada dispositivo: abrí Kaishu → **Ajustes → Activar notificaciones** → **Enviar una de prueba**.

La tarea revisa cada 15 minutos, así que el aviso puede llegar hasta unos 15–20 minutos tarde. Para algo al minuto, usá **Agendar en Calendar**.
Ojo: si el repo pasa 60 días sin cambios, GitHub pausa la tarea y te manda un mail; se reactiva con un clic en la pestaña Actions.

### 6. Instalar
- **Celu (Android):** abrí la URL en Chrome → menú ⋮ → **Instalar app**. Entrá con Google una vez y queda.
- **PC:** abrí la URL en Chrome o Edge → ícono de instalar en la barra de direcciones (o **Ajustes → Instalar app** dentro de Kaishu). Queda como programa con su propia ventana.

---

## Archivos
| Archivo | Para qué |
|---|---|
| `index.html`, `styles.css`, `app.js` | La app |
| `firebase-config.js` | Tus claves de Firebase y Google (públicas por diseño) |
| `firestore.rules` | Reglas de seguridad para pegar en Firebase |
| `sw.js` | Funciona sin conexión y recibe las notificaciones |
| `.github/workflows/recordatorios.yml`, `scripts/recordatorios.mjs` | La tarea que manda los avisos cada 15 min |
