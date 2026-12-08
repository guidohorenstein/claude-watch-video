# 🎬 watch-video: que Claude vea videos

[English](README.md) · **Español**

Una skill y plugin para [Claude Code](https://claude.com/claude-code) que le da a Claude **comprensión real de video** usando Google Gemini.

Claude razona muy bien, pero no puede mirar un video: como mucho lee la transcripción o algunos fotogramas sueltos. Gemini procesa el video completo, imagen y audio. **watch-video** los conecta:

- Gemini mira el video.
- Claude recibe un informe detallado con marcas de tiempo.
- Claude puede sacar fotogramas de los momentos clave para mirarlos él mismo.

```
Vos:     Revisá esta grabación del checkout y decime qué está frenando las ventas.
         C:\Videos\checkout-test.mp4

Claude:  (se la pasa a Gemini con el preset "ux", saca fotogramas de los momentos problemáticos, los mira)
         Encontré 6 problemas. El más grave está en 00:42: en el celular el botón "Pagar" queda
         fuera de la pantalla y el usuario pasa 8 segundos subiendo y bajando para encontrarlo...
```

## ✨ Qué hace

- **Cualquier video**:
  - archivos locales (mp4, mov, webm, avi, mkv…)
  - links públicos de **YouTube**, que Gemini mira directo sin descargarlos
  - **Instagram, TikTok, X, Vimeo, Loom** y más de mil sitios, con [yt-dlp](https://github.com/yt-dlp/yt-dlp)
- **10 presets de análisis**: informe completo, resumen, transcripción literal, capítulos de YouTube, tutorial → pasos, **revisión UX**, **reporte de bug**, **minuta de reunión**, kit para redes y descripción para accesibilidad.
- **Fotogramas para que Claude vea**: `--frames auto` guarda un JPG en cada momento que menciona Gemini. Así Claude verifica los detalles visuales en vez de confiar en una descripción de segunda mano.
- **Comparar videos**: hasta 10 en un mismo pedido, por ejemplo "¿qué cambió entre la v1 y la v2?"
- **Videos largos más baratos**: con `--agentic`, Gemini recorre el video por su cuenta en vez de leer cada fotograma. Según Google, usa hasta un **88% menos de tokens** en videos largos. En clips cortos el modo normal sale más barato, y el script te avisa cuando conviene cambiar.
- **Caché inteligente**: cada video subido se reutiliza durante 48 h, así que las preguntas siguientes no lo vuelven a subir.
- **Recortes y foco**: `--start/--end` para un tramo, `--fps` para acción rápida, y `--layers transcript` o `--layers frames` para pagar solo lo que necesitás.
- **Sin cortes por tiempo**: el pedido corre en segundo plano en Gemini y el script va consultando hasta que termina, así que funciona incluso con videos de una hora.
- **Cero dependencias**: solo Node 18+. Tiene tests contra una API de Gemini simulada, que corren sin conexión.
- **Tu key es tuya**: se guarda fuera del repo, nunca se imprime y nunca pasa por el chat.

## 🚀 Instalación

Necesitás [Claude Code](https://claude.com/claude-code), [Node.js 18+](https://nodejs.org) y una API key gratuita de Gemini: **<https://aistudio.google.com/apikey>**.

### Opción A: como plugin de Claude Code (recomendada)

Dentro de Claude Code:

```
/plugin marketplace add guidohorenstein/claude-watch-video
/plugin install watch-video@watch-video
```

Después guardá tu API key una sola vez, en una terminal común:

```bash
npx github:guidohorenstein/claude-watch-video --setup
```

### Opción B: clonar y correr el instalador

```powershell
# Windows
git clone https://github.com/guidohorenstein/claude-watch-video.git
cd claude-watch-video
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

```bash
# Mac / Linux
git clone https://github.com/guidohorenstein/claude-watch-video.git
cd claude-watch-video
./install.sh
```

### Extras opcionales

| Herramienta | Habilita | Instalación |
|---|---|---|
| [ffmpeg](https://ffmpeg.org) | `--frames` (fotogramas para Claude) y detectar la duración | `winget install Gyan.FFmpeg` · `brew install ffmpeg` |
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | Links de Instagram, TikTok, X, Vimeo, Loom… | `winget install yt-dlp.yt-dlp` · `brew install yt-dlp` |

Con `--doctor` revisás que todo esté bien: la key, el modelo, las herramientas y la caché.

## 💬 Uso

Hablale a Claude normalmente y él carga la skill solo:

> Mirá `C:\Users\yo\Videos\demo.mp4` y decime de qué trata

> Armá los capítulos de YouTube para https://www.youtube.com/watch?v=XXXX

> Pasá este Loom a una guía paso a paso: https://www.loom.com/share/XXXX

> Hacé la minuta de `reunion.mp4`: decisiones y tareas

> Compará `landing-v1.mp4` y `landing-v2.mp4`. ¿Qué hero funciona mejor?

### Desde la terminal

```bash
watch-video demo.mp4                                    # informe completo
watch-video demo.mp4 -p "¿En qué minuto aparece el precio?"
watch-video https://youtu.be/XXXX -P chapters
watch-video grabacion.mp4 -P ux --frames auto
watch-video clase.mp4 --agentic -P summary              # video largo, menos tokens
watch-video a.mp4 b.mp4 -p "¿Qué cambió?"
```

`watch-video` es lo mismo que `node skills/watch-video/scripts/watch-video.mjs`. Para ver los presets corré `--list-presets`, y para ver todas las opciones, `--help`.

## ⚙️ Configuración

El archivo `~/.gemini-video/config.json` se crea con `--setup` o con el instalador:

```json
{ "api_key": "…", "lang": "es", "model": "gemini-4-hydrogen" }
```

Estas variables de entorno tienen prioridad sobre el archivo: `GEMINI_API_KEY` (o `GOOGLE_API_KEY`), `GEMINI_VIDEO_MODEL` y `GEMINI_VIDEO_LANG`.

## 💸 Costos y privacidad

- El uso se descuenta de **tu** cuota de Gemini, y el nivel gratuito alcanza para probar. Cada corrida muestra cuántos tokens usó. Como referencia, una grabación de pantalla de 2 minutos usa unos 13.000 tokens de entrada, y un clip de YouTube de 19 segundos, unos 2.000.
- Los videos locales se suben a la Files API de Google y se borran solos a las 48 h. Con `--no-cache` se borran apenas termina el análisis, y con `--purge` borrás todo lo que subiste.
- Los videos de YouTube tienen que ser públicos.

## 🛠️ Desarrollo

```bash
npm test   # tests unitarios + end-to-end contra una API de Gemini simulada (no necesita key)
```

Las contribuciones son bienvenidas, sobre todo presets nuevos: cada uno es solo un prompt en [`presets.mjs`](skills/watch-video/scripts/lib/presets.mjs).

## Licencia

[MIT](LICENSE)
