# Mercado automático · metodología v2

Alcance: comunidad649733, temporada2026-27, veinte participantes. Solo lecturas de Mister y publicación de la proyección de mercado. Los puntos, reglas, catálogo editorial y demás automatizaciones no se modifican.

GitHub Actions está configurado para ejecutar `.github/workflows/mister-market-sync.yml` cinco veces al día: **04:00, 09:00, 13:00, 17:00 y 21:00**, en `America/New_York` (hora de Miami), con ajuste automático de horario de verano. Esta ampliación, autorizada el 15/11/2026, conserva las lecturas de 04:00 y 17:00 y añade tres horarios al mismo workflow, sin crear otra tarea. GitHub puede retrasar o descartar una ejecución programada; el arranque recurrente aún no está verificado. No usa modelos ni APIs de IA. Los recursos de GitHub y Supabase conservan sus límites propios.

## Conciliación

El archivo conserva íntegros los538 perfiles iniciales y el portal acumulado, con IDs estables. Una coincidencia jugador/origen/destino/importe no prueba identidad individual. Para cada grupo se publica el máximo de las cantidades observadas en cada fuente, nunca su suma. Las fechas conocidas se conservan; los mínimos adicionales sin fecha se muestran como tales. Las fuentes originales permiten revisar cualquier coincidencia. El resultado es un mínimo documentado, no toda la temporada garantizada.

La lectura inicial de15/11 recuperó443 cláusulas de perfiles y132 del portal.131 son candidatas a coincidencia. Una operación adicional de Frenkie de Jong(Arian→Rivaldo,2.952.000) no está entre sus últimos cinco movimientos. Total mínimo conciliado:444. No se le atribuye fecha inventada.

## Ejecución

1. Un único trabajo por vez. Identidad OIDC firmada por GitHub: repositorio e ID exactos, rama main, archivo exacto, evento schedule/manual y runner alojado por GitHub. Se rechazan PRs/forks/otras ramas, tokens vencidos o modificados.
2. El servidor obtiene el archivo privado y la sesión sellada. La clave privada queda en Vault. La sesión se descifra dentro de la función y viaja por TLS únicamente al trabajo autenticado; permanece en memoria, sin logs ni artefactos públicos.
3. Leer Libres/No libres hasta agotar ambas listas y verificar los filtros; comprobar los20 equipos. Leer todo el portal conservado y contrastar que su cabecera no cambió respecto al mercado.
4. Comparar contra la última captura. Falta de jugadores, cambios de contexto o nombres ambiguos bloquean la publicación. Altas y cambios de dueño/valor/cláusula quedan archivados; no se deduce una venta por desaparición.
5. Conciliar determinísticamente, comprimir y verificar hashes. Guardar un archivo nuevo inmutable. Actualizar mercado, equipos y rankings en una única transacción, con revisión esperada y protección contra trabajos antiguos. Refrescar la sesión sellada.
6. Registrar SHA, metodología, inicio/fin, estado, cantidades, tiempo de lectura, gaps y errores controlados en `mister_market.worker_runs`. Un inicio sin cierre permanece visible. Si se pierde la respuesta al publicar, no se repite la escritura ni se declara fallo: revisar la bitácora.

## Activación, prueba y reversión

La configuración privada nace deshabilitada. Un despacho manual `test` recupera y guarda evidencia real, sin sustituir la página. Tras comprobarlo, el operador habilita la configuración y despacha `sync`. Verificar salida, bitácora y captura pública. La recurrencia no requiere ChatGPT ni mantener Codespaces encendido.

Ante sesión vencida, cambiar de formato, falta de filas o revisión en conflicto se conserva la publicación válida anterior y se registra el fallo. No sortear bloqueos de Mister. Renovar la sesión mediante inicio de sesión del titular y sellarla con la clave pública; nunca incluir cookies, contraseña o claves de Supabase en el repositorio. Para pausar, deshabilitar `mister_market.worker_config.enabled`; no borrar archivos. Las ejecuciones tienen20min de límite y el servidor invalida su lease tras30min, por lo que una ejecución vieja no puede publicar sobre una nueva.

## Validación

Regresiones offline: unión conservadora con multiplicidad, IDs repetidos, fechas desconocidas, firma y claims OIDC, alteración de sesión cifrada, permisos privados, activación, bloqueo concurrente, publicación atómica y conservación ante fallo. La prueba real y sus métricas se registran en la bitácora privada; estas pruebas sintéticas no acreditan funcionamiento recurrente.

## Cuando no aparece una ejecución programada

Separar tres estados: horario configurado en `main`, ejecución iniciada por un evento `schedule` y captura efectivamente publicada. Una ejecución manual correcta no acredita el disparador automático.

1. Comprobar rama predeterminada, estado `active` del workflow, cron y zona IANA. Revisar la hora real de los commits del horario. Conservar los horarios autorizados; no cambiar a horas UTC fijas que desplacen Miami durante el verano.
2. Consultar las ejecuciones del workflow exacto y su evento. Si no existe una ejecución ni un trabajo, todavía no hay un fallo del lector que pueda diagnosticarse por sus logs. No atribuirlo a sesión, Mister, base de datos o sintaxis sin evidencia.
3. GitHub documenta posibles demoras e incluso descartes del evento `schedule`, especialmente al inicio de la hora: [documentación de schedule](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule). Es una posibilidad, no una prueba de la causa de un caso concreto.
4. Para recuperar una lectura autorizada, comprobar primero que no haya trabajo activo o en cola. Solicitar una sola ejecución manual de `main` en modo `sync`; conservar concurrencia, identidad y todos los validadores. No repetir el despacho mientras se espera el resultado.
5. Comprobar `outcome: published`, `visible: true`, revisión y métricas; si la respuesta de publicación es incierta, revisar la bitácora antes de cualquier reintento. Registrar por separado la recuperación manual y el disparador automático aún no comprobado.

En un diagnóstico persistente, comparar otros workflows `schedule` del mismo repositorio con el cron en el SHA real de cada ejecución. Separar hora prevista, `created_at` del run, `started_at` del job y publicación. Revisar ajustes y políticas sin modificarlos para probar. La [auditoría del 15/11](scheduler-audit-2026-11-15.md) encontró demoras de seis a siete horas en otros workflows UTC, mientras sus jobs arrancaron en segundos. Esto apunta al despacho de GitHub; su causa interna y el destino de los turnos de mercado siguen sin confirmar. No cerrar la incidencia ni cambiar horarios basándose solo en esta inferencia.

## Esperas y diagnóstico de la lectura

Cada espera permite hasta cuarenta segundos para obtener datos completos y estables, conservando su ventana de estabilidad y sus comprobaciones de identidad, filtros, crecimiento y prefijos. No repite clicks, navegación ni publicación. Una página que no progresa sigue bloqueando la actualización; la última publicación válida permanece intacta. Los límites de cada fase y del trabajo siguen vigentes.

El worker registra fase y cantidades de avance. Un `page_not_settled` incluye el paso fijo, número de muestras, muestras aceptables, cambios y tiempo transcurrido; nunca registra el DOM, la sesión ni credenciales. Cero muestras aceptables indica que no se cumplió la condición del paso; muestras aceptables cambiantes indican que no llegó a estabilizarse. Este diagnóstico no sustituye la revisión del paso concreto. La ampliación del margen es una contención probada sintéticamente, no prueba de la causa del fallo de 17:18 del 15/11. Tras una corrección, comprobar una nueva ejecución de main y su publicación; no reejecutar el SHA anterior ni repetir escrituras de resultado incierto.

La paginación del portal desplaza el marcador `.loading-more`, situado después de la última tarjeta. Hacer visible la tarjeta no garantiza llegar al final si contiene muchas operaciones. La regresión con navegador reproduce una tarjeta más alta que la pantalla y verifica crecimiento real y desaparición del marcador, conservando prefijos e integridad. El workflow de pruebas instala la misma versión fijada de Playwright del lector y ejecuta solo una página local, sin sesión ni acceso a Mister.

## Recuperación comprobada del 15/11/2026

La ejecución manual [43770209824](https://github.com/ernestoperezfraga911024/Cuban-league/actions/runs/43770209824), con main `7775a1e`, superó la página 15 que había bloqueado la lectura anterior y agotó 20 páginas del portal. Publicó a las **17:38:58 Miami**: 538 jugadores, 20 equipos, dos cambios, 392 movimientos acumulados (uno nuevo), 445 cláusulas documentadas, cero gaps y cero llamadas de IA. Lectura 136.241 ms; ejecución completa 2m51s. Los intentos fallidos conservaron la publicación previa.

La reparación de la paginación queda verificada por regresión con Chromium y una publicación real. El cron sigue activo con los cinco horarios autorizados, pero en la consulta posterior a las 22:00 Miami seguían sin aparecer los eventos de las 17:00 y 21:00. La auditoría localiza la demora observada antes del arranque del lector, con retrasos también en otros workflows; la causa interna sigue sin establecerse. Una recuperación manual no prueba el próximo arranque automático.

## Disparador interno preparado (16/11/2026)

La implementación y su activación por etapas están en [internal-scheduler.md](internal-scheduler.md). Conserva el lector y los cinco horarios, añade un reloj privado en Supabase y deduplica el respaldo nativo. Nace deshabilitado y en modo test; no confundir las regresiones locales con una ejecución real del nuevo reloj.

### Director deportivo privado

La lectura opcional de saldo comparte los turnos de mercado en modo `sync`. Se exige estabilidad en dos lecturas de la liga activa. Tiene prioridad el importe entero en euros. Si el control de saldo solo muestra miles o millones abreviados, se conservan por separado el importe mostrado y su unidad de redondeo. La vista identifica la aproximación y descuenta una unidad del presupuesto. Por ejemplo, con dos decimales en millones deja un margen de 10.000 €. Se descartan discrepancias entre formatos. Se verifica el titular mediante el perfil propio o la coincidencia de al menos nueve jugadores de su plantilla. La consulta solo sigue enlaces personales de la misma web. Una cifra dudosa, el valor del equipo, el saldo de cláusulas y las pujas quedan fuera. No se llama a modelos de IA.

El campo privado se separa del informe, el archivo, las métricas y los mensajes del lector. La migración `mister_market_director` asocia un único registro al administrador existente y exige a la vez esa identidad y el permiso vigente. Un segundo administrador no hereda el acceso. El registro se sustituye solo tras una publicación verificada. Para comprobar el estado sin revelar el importe, consultar únicamente `status`, `observed_at`, `venue_at` y `checks` en `private.director_context`. Los contadores de diagnóstico se descartan al tener éxito. Un fallo no debe interrumpir el mercado. La vista solo admite un saldo de la misma captura y de menos de doce horas. Los cobros previstos, las reservas y las simulaciones son locales.

Los goles a favor y en contra se leen de la [clasificación oficial de LaLiga](https://www.laliga.com/laliga-easports/clasificacion) en un contexto aislado. Se validan temporada, veinte clubes, totales y sumas cruzadas entre locales y visitantes. Los datos caducan a los siete días. Se usan para explicar el contexto de juego sin duplicar el ajuste por rival y campo en los puntos. La comprobación de la primera lectura real requiere una ejecución de main y es independiente de las pruebas con importes ficticios.
