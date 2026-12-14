# WaWay · Guía para conectarlo todo, paso a paso

Esta carpeta ya tiene el código conectado. Tú solo necesitas crear las cuentas, copiar unas claves y subir la página. Calcula **2 a 3 horas** la primera vez.

**Qué queda funcionando de verdad:**
- Registro e inicio de sesión (con Google o con email y contraseña).
- La empresa, el equipo, las invitaciones, el plan de lecciones, el progreso y las respuestas de onboarding, guardados en una base de datos.
- Documentos subidos a un almacenamiento privado (cada persona solo ve los suyos).
- Google Calendar: horarios libres reales, citas con expertos y 1-on-1 con invitación por email.
- Mapa real con **Geoapify** (expertos, oficinas públicas, tu ubicación y botón "Near me" para ordenar por distancia). Google Maps queda como opción.
- Botón "Directions by train" que abre la ruta en Google Maps (sin clave).
- **GitHub + Vercel:** cada vez que cambias algo en `main` en GitHub, la web (waway.vercel.app) se actualiza sola.
- El concierge con Claude (IA real).
- Permisos reales de ubicación, micrófono y notificaciones.

**Lo que sigue siendo de ejemplo:** expertos, candidatos, eventos, visitas y casos. Los videos son tarjetas sin video real todavía.

**Si no configuras nada, la app funciona igual en modo demo.**

---

## Antes de empezar

Necesitas:
- Una cuenta de Google (mejor una para el proyecto, no la personal).
- Una tarjeta de crédito para Anthropic (la API de Claude cobra por uso). Geoapify y Supabase tienen planes gratis para empezar.
- **Node.js** instalado: descárgalo de nodejs.org (versión LTS). Para comprobarlo, abre la Terminal y escribe `node -v`.

Estructura de la carpeta:
```
waway-app/
  index.html            ← la app
  integrations.js       ← conexiones (no tocar)
  config.example.js     ← plantilla de claves (solo para tu computadora)
  vercel.json           ← le dice a Vercel cómo publicar
  scripts/make-config.js ← crea config.js en Vercel con tus claves
  supabase/
    migrations/001_waway_schema.sql   ← base de datos
  api/
    concierge.mjs       ← servidor para Claude (instrucciones, límites)
    holidays.mjs        ← festivos oficiales de Japón
  package.json          ← datos del proyecto
  GUIA.md               ← esta guía
```

---

## Paso 1 · Supabase (base de datos, login y archivos) · 20 min

1. Entra a **supabase.com** → *Start your project* → inicia sesión con GitHub o email.
2. **New project**: nombre `waway`, crea una contraseña de base de datos (guárdala) y elige la región **Northeast Asia (Tokyo)**. Espera unos 2 minutos.
3. Ve a **SQL Editor** → **New query** → pega TODO el contenido de `supabase/migrations/001_waway_schema.sql` → **Run**. Debe decir *Success*.
   Después ejecuta, en orden, `002_launch_product.sql`, `003_grants.sql` (acceso para usuarios con sesión), `004_lesson_order.sql` (lecciones en orden) y `005_company_profile.sql` (misión, valores y videos de la empresa).
4. Ve a **Project Settings → API** y copia dos valores:
   - **Project URL** (algo como `https://abcd.supabase.co`)
   - **anon public** key
5. En la carpeta, **copia `config.example.js` y nombra la copia `config.js`**. Pega los dos valores:
   ```js
   supabaseUrl: "https://abcd.supabase.co",
   supabaseAnonKey: "eyJhbGciOi...",
   ```
6. Para probar más rápido: **Authentication → Sign In / Providers → Email** → desactiva **Confirm email**. Vuelve a activarlo antes de lanzar.

✅ Ya puedes registrarte como manager con email y contraseña.

---

## Paso 2 · Abrir la app en tu computadora · 5 min

1. Abre la Terminal dentro de la carpeta `waway-app`.
2. Escribe: `npx serve .`
3. Abre la dirección que aparece (normalmente **http://localhost:3000**).
4. En Supabase: **Authentication → URL Configuration**:
   - **Site URL:** `http://localhost:3000`
   - **Redirect URLs:** agrega `http://localhost:3000`

**Prueba:** elige *Manager* → *Sign up* → completa los 5 pasos. En Supabase → **Table Editor** debes ver tu empresa en `companies` y las personas en `members`.

> No abras `index.html` con doble clic: el login con Google necesita una dirección `http://`.

---

## Paso 3 · Google Cloud (login con Google y Calendar) · 30 min

### 3a. Crear el proyecto
1. Entra a **console.cloud.google.com** → arriba, **Select a project → New project** → nombre `WaWay` → *Create*.

### 3b. Activar las APIs
**APIs & Services → Library**, busca y presiona **Enable** en:
- **Google Calendar API**
- **Gmail API** (solo para enviar: el permiso `gmail.send` nunca puede leer el correo)
- (Opcional) **Maps JavaScript API**, solo si quieres Google Maps en vez de Geoapify

### 3c. Pantalla de consentimiento (para el login con Google)
1. **APIs & Services → OAuth consent screen** (o *Google Auth Platform*) → *Get started*.
2. Nombre de la app: `WaWay`, tu email de soporte, tipo **External**.
3. En **Data access / Scopes** agrega:
   - `.../auth/calendar.events`
   - `.../auth/calendar.readonly`
   - `.../auth/gmail.send` (enviar emails desde el Gmail del usuario, siempre después de que pulse *Send*)
4. En **Audience → Test users** agrega los emails que vas a usar (el tuyo, el de Arham y los de prueba). **Hasta 100 personas pueden usarla sin que Google revise la app.** Para lanzarla a todo el público, Google tiene que verificarla.

### 3d. Credenciales del login
1. **APIs & Services → Credentials → Create credentials → OAuth client ID**.
2. Tipo **Web application**, nombre `WaWay web`.
3. **Authorized redirect URIs:** `https://TU-PROYECTO.supabase.co/auth/v1/callback` (usa tu Project URL de Supabase).
4. Copia el **Client ID** y el **Client secret**.
5. En Supabase: **Authentication → Sign In / Providers → Google** → actívalo → pega el Client ID y el Client secret → *Save*.

### 3e. Mapas
Ya no necesitas Google Maps: el mapa usa **Geoapify** (Paso 5). Si algún día prefieres Google Maps, activa la *Maps JavaScript API*, crea una API key limitada a tu web y ponla en la variable `GOOGLE_MAPS_KEY`.

✅ **Prueba:** recarga la app → *Continue with Google* → acepta el acceso al calendario. Al reservar una cita, aparece en tu Google Calendar.

> El acceso de Google al calendario dura 1 hora. Si ves "session expired", vuelve a entrar con Google.

---

## Paso 4 · Claude (el concierge con IA) · 10 min

El concierge usa una **función de Vercel** (`api/concierge.mjs`) que guarda tu clave en el servidor. No necesitas Supabase para esto.

1. **console.anthropic.com → API Keys → Create key** → cópiala.
2. **Pon un límite de gasto:** *Settings → Limits* (por ejemplo 20 USD al mes), por si alguien abusa del concierge.
3. Vercel → proyecto **waway** → **Settings → Environment Variables → Add**:
   - Nombre: `ANTHROPIC_API_KEY`
   - Valor: tu clave
   - **Márcala "Sensitive"** (esta sí es secreta; nunca aparece en la página).
4. **Deployments → ⋯ → Redeploy** (o sube cualquier cambio a GitHub).
5. Opcional: la variable `ANTHROPIC_MODEL` cambia el modelo (por defecto `claude-sonnet-5-5`).
6. Opcional: la variable `CONCIERGE_DAILY_LIMIT` fija cuántas preguntas responde el concierge al día en todo el sitio (por defecto 100). Al llegar al límite se pausa hasta el día siguiente (hora de Japón).

**Protecciones que ya trae el concierge** (en `api/concierge.mjs`):
- Las instrucciones de Claude y la lista de herramientas están en el servidor; el navegador no puede cambiarlas.
- Solo acepta preguntas de texto (máx. 2000 caracteres) y las herramientas de WaWay.
- Solo responde a peticiones desde tu propia web (o `localhost`).
- Máximo 20 peticiones por minuto por persona, y el límite diario de arriba.
- Solo responde sobre negocios en Japón, etiqueta empresarial y WaWay.

✅ **Prueba:** *Launch → Concierge* → "Find an English-speaking gyoseishoshi".

---

## Paso 5 · Geoapify (mapas) · 10 min

1. Entra a **myprojects.geoapify.com** → crea una cuenta (gratis, sin tarjeta; el plan gratis alcanza para empezar).
2. **Create project** → nombre `WaWay`.
3. Copia la **API key** del proyecto.
4. Protégela: dentro del proyecto, en la configuración de la API key, busca la opción de restringirla a sitios web (*allowed origins / HTTP referrers*) y agrega tu dirección de Vercel (`https://waway.vercel.app`) y `http://localhost:3000`.
5. Para probar en tu computadora, pégala en `config.js`: `geoapifyKey: "tu-clave",`
6. Para la web publicada, la pondrás en Vercel en el Paso 7 (no en GitHub).

---

## Paso 6 · GitHub (guardar el código) · 10 min

1. Entra a **github.com** → inicia sesión o crea una cuenta.
2. Arriba a la derecha **+ → New repository**:
   - Nombre: `waway-app`
   - Marca **Private**
   - No marques README ni .gitignore (ya vienen en la carpeta) → **Create repository**.
3. En la página del repositorio vacío, haz clic en **uploading an existing file**.
4. Abre la carpeta `waway-app` en tu Mac, selecciona **todo su contenido** (Cmd + A) y arrástralo a la página. **No subas `config.js`** si lo creaste: ahí están tus claves.
5. Abajo escribe "Primera versión" → **Commit changes**.

> Si quieres que GitHub vea también el archivo oculto `.gitignore`: en Finder presiona **Cmd + Shift + .** para ver archivos ocultos antes de arrastrar.

---

## Paso 7 · Conectar Vercel con GitHub · 10 min

La web está en **https://waway.vercel.app** (proyecto `waway` del equipo SDN en Vercel).

1. **vercel.com → Add New → Project →** importa `WaWay-enterprise/waway-app` (rama `main`).
2. La configuración se lee sola de `vercel.json` (build `node scripts/make-config.js`, salida `public/`). Déjala así.
3. **Settings → Environment Variables**, una por una:

   | Key | Valor |
   |---|---|
   | `SUPABASE_URL` | tu Project URL de Supabase |
   | `SUPABASE_ANON_KEY` | tu anon public key |
   | `GEOAPIFY_KEY` | tu API key de Geoapify |
   | `ANTHROPIC_API_KEY` | tu clave de Claude (márcala *Sensitive*) |
   | `SUPABASE_ON_LIVE` | `true` para usar cuentas reales en la web publicada (sin esto, queda en modo demo) |

4. **Deployments → ⋯ → Redeploy**. En el registro debe aparecer `config.js written. All main keys present.`
5. Ejecuta en Supabase la migración `007_concierge_counter.sql` (límite diario del concierge).
6. Agrega la dirección de tu sitio en:
   - Supabase → **Authentication → URL Configuration** (*Site URL* y *Redirect URLs*).
   - Geoapify → restricción de la API key.

A partir de ahora: **cada cambio que subas a GitHub se publica solo en 1–2 minutos.**

---

## Paso 8 · Probarlo tú mismo (sin usuarios externos)

Usa 3 emails de prueba (agrégalos como *Test users* en Google):

1. **Manager:** *Sign up* → crea la empresa e invita a los otros dos emails (uno como *Department lead*).
2. **Líder:** en otra ventana privada → *Department lead* → entra con su email → debe ver solo su departamento en *My team*.
3. **Empleado:** otra ventana privada → *Team member* → responde el onboarding → conecta Google Calendar → termina una lección.
4. Vuelve como manager → *Team*: el progreso del empleado debe aparecer. Prueba *Contact → 1-on-1*: le llega una invitación real por email.
5. Sube un documento, recarga la página y comprueba que sigue ahí.
6. Abre la app en tu celular y repite lo básico.

---

## Si algo falla

| Problema | Solución |
|---|---|
| La app sigue en modo demo | Falta `config.js` o tiene un error. Revisa que se llame exactamente `config.js` y que esté junto a `index.html`. |
| "redirect_uri_mismatch" en Google | La *Authorized redirect URI* debe ser exactamente `https://TU-PROYECTO.supabase.co/auth/v1/callback`. |
| "Access blocked: app not verified" | Agrega ese email como **Test user** en la pantalla de consentimiento. |
| El mapa no carga | Revisa que `GEOAPIFY_KEY` esté en Vercel, que hiciste un nuevo deploy después de agregarla y que tu dirección esté permitida en Geoapify. |
| La web publicada sigue en modo demo | Faltan las *Environment variables* en Vercel o no hiciste *Redeploy* después de agregarlas. |
| El deploy de Vercel falla | Abre el deploy en Vercel → *Build Logs* y mira el primer error. |
| "Check your inbox to confirm your email" | Desactiva *Confirm email* mientras pruebas (Paso 1.6). |
| El concierge no responde | Revisa que `ANTHROPIC_API_KEY` esté en Vercel y haz *Redeploy*. Mira los registros en Vercel → **Logs** (filtra por `/api/concierge`). Si dice que llegó al máximo del día, sube `CONCIERGE_DAILY_LIMIT`. |
| Un empleado no ve su empresa | El manager debe invitarlo con **el mismo email** con el que inicia sesión. |

---

## Seguridad (importante)

- En la web publicada, `config.js` lo crea Vercel con tus *Environment variables*; nunca está en GitHub.
- `config.js` solo tiene claves públicas: Supabase protege los datos con reglas por usuario (*row level security*) y las claves de mapas quedan limitadas a tu web.
- La clave de Claude **solo** vive en Vercel (variable *Sensitive*) y el *Client secret* de Google **solo** en Supabase y en Google; nunca en el código del navegador.
- Los documentos son privados: cada persona solo puede abrir sus propios archivos, con enlaces que caducan en 2 minutos.
- No guarden el **My Number** (número personal japonés) ni datos de tarjetas en la app.
- Si subes el proyecto a GitHub, **no subas `config.js`**: el archivo `.gitignore` ya lo excluye.

---

## Siguientes pasos (cuando esto funcione)

1. Videos reales en Mux o Vimeo, que se vean solo dentro de la app.
2. Mover expertos, eventos y candidatos a la base de datos.
3. LINE para recordatorios.
4. Stripe para cobrar por asiento.
5. Que Google verifique la app para abrirla a todo el público.

## Historia: de Netlify a Vercel (diciembre 2026)

La web estuvo en Netlify hasta el 14 de diciembre de 2026. Netlify pausó los deploys por falta de créditos, así que se movió a **Vercel** y el proyecto de Netlify se borró. Lo que cambió:

- Las funciones pasaron de `netlify/functions/` a `api/` (mismas direcciones: `/api/concierge` y `/api/holidays`).
- El límite diario del concierge ahora se cuenta en Supabase (migración `007_concierge_counter.sql`).
- Supabase y Geoapify solo permiten `waway.vercel.app` (y las vistas previas de Vercel).
