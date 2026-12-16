# Director Deportivo · Último once

Cada participante, incluido el perfil privado, usa las formaciones que al menos un participante activo utilizó en un once válido de una jornada publicada anterior. Se excluyen vacantes, duplicados, saldos negativos sin puntuación y jornadas con aplazados.

El reloj de la base de datos comprueba cada minuto el primer partido confirmado en ambos calendarios. Solo pide una captura a 15, 5, 2 y 1 minutos del inicio. Cada intento calcula los 19 equipos con los datos publicados disponibles, el estilo equilibrado y las decisiones que siguen vigentes. No consulta Mister ni activa otra revisión de IA. Una novedad posterior al último intento válido puede quedar fuera.

Los 19 registros se guardan juntos antes del inicio. Si cambian los datos durante el cálculo, el resultado se descarta. El último lote válido prevalece. El historial evalúa una sola predicción por jornada y muestra el informe diario por separado. Si falta el cierre, evalúa el informe diario y lo indica. El Desafío y el control del 70 % mantienen sus referencias originales.

## Despliegue y comprobación

1. Desplegar `director-last-xi` con la lista de archivos JSON que genera `node scripts/director-last-package.cjs` desde la raíz del repositorio. Repetir al modificar las dependencias compartidas del cálculo. La entrada es `index.ts` y la autenticación es un ticket aleatorio de un solo uso, con `verify_jwt=false`. Solo el servidor puede reclamarlo y cerrar el lote.
2. Aplicar una vez `docs/automation/director-last-xi.sql` tras las migraciones de historial y decisiones. A continuación aplicar una vez `docs/automation/director-shared.sql` para excluir los informes privados del perfil y del cierre. El trabajo programado utiliza pg_cron y pg_net.
3. Como administrador de la base, `select private.director_queue_last(true)` valida la próxima jornada con datos vigentes sin escribir predicciones. Comprobar `day, requested_at, started_at, finished_at, dry, saved` en `private.director_lock_jobs`. La respuesta HTTP debe confirmar 19 y la columna `saved` debe ser 0 en la prueba y 19 en un cierre real. Nunca publicar tickets ni respuestas privadas.
4. Para detener nuevas capturas, usar `select cron.unschedule('cuban-league-director-last-xi')`. Conservar ambas tablas históricas y los informes diarios.
