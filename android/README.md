# Android — Sticker Pro

Proyecto Kotlin (API 24+, target 35) con un `ContentProvider` completo de
sticker packs (`com.stickerpro.provider`) y instalación vía `StickerManager`
(API 30+).

## Compilar el APK (pendiente — hacerlo en Antigravity / Android Studio)

El wrapper no incluye `gradle/wrapper/gradle-wrapper.jar` (binario no
regenerable desde este entorno sin Gradle instalado). Pasos exactos:

1. Instale Android Studio (incluye el SDK y Gradle) o use Antigravity.
2. Abra esta carpeta `android/` como proyecto.
3. Espere el *Sync Project* — genera el wrapper y descarga dependencias.
   Si prefiere hacerlo por línea de comandos, primero instale Gradle 8.7 y ejecute:
   `gradle wrapper --gradle-version 8.7`
4. Sustituya los placeholders de `app/src/main/assets/stickers/` por
   stickers reales de **512×512 px** (PNG/WebP) y ajuste `sticker_packs.json`.
5. `Build > Build Bundle(s) / APK(s) > Build APK(s)` o, por CLI:
   `./gradlew assembleDebug` (y `assembleRelease` para la versión firmada).
6. Para pruebas unitarias: `./gradlew testDebugUnitTest`.

**No se incluye APK** en este ZIP: su compilación queda pendiente de
Antigravity, como se indica en `INFORME_FINAL.md`.
