# Jornadas automáticas de Primera 2026/27

La jornada conserva el mes de la fecha nominal de LaLiga. Cada jornada se sigue por separado. Los adelantados de la J23 califican para febrero. El corte de invierno es la J17. Los 19 equipos se identifican por sus ID de Mister.

## Horario de Miami

- El reloj privado de Supabase comprueba cada cinco minutos si hay trabajo pendiente. El turno ordinario del calendario empieza a las 18:30. No se visita Mister en cada comprobación. El día de activación se hace un inventario inicial.
- Se exige un calendario válido con diez cruces y veinte clubes. Un resultado final requiere FullTime y ambos marcadores. Si quedan partidos del día o hay estados dudosos se vuelve a consultar. El lector de jornadas usa la sesión vigente de mercado, un trabajo por vez y una clasificación independiente de las plantillas actuales.
- El primer avance se publica al terminar un día de partidos. Se reemplazan las 19 filas en una transacción y queda guardada la versión anterior. Las fases visibles son en juego, adelantada, aplazada y en verificación. El indicador de provisionalidad también protege a versiones antiguas de la web. Copa sigue la excepción por saldo negativo.
- Incluso con diez resultados finales, la jornada sigue provisional esa noche. Desde las 06:30 del día siguiente se hace una lectura nueva con once ideal oficial. Una segunda lectura separada por al menos 30 minutos debe coincidir en todo el detalle. Un cambio reinicia la espera. La hora real depende del arranque del trabajo y la duración de la captura. Una interrupción larga puede retrasar el cierre.
- Las consultas pendientes se reintentan cada 30 minutos, con espera de tres horas tras fallos repetidos. Se rechazan cambios de versión, restauraciones y borradores manuales. Revisar las incidencias privadas si la publicación no progresa.

## Puesta en marcha y comprobación

Aplicar en orden las migraciones de comparación, publicación, worker, programador y aislamiento. El primer despliegue admite instalar comparación y worker de forma anticipada con publicación apagada. Los permisos de transporte siguen restringidos al workflow de Mister de main y a los trabajos emitidos por el reloj. El archivo de mercado, sus horarios y el lector de puntos de Director son independientes de estas publicaciones.

En la base privada del proyecto, el propietario puede solicitar un ensayo mediante `select private.request_matchday(16)` y otro, al terminar el anterior, mediante `select private.request_matchday(23)`. No hay cambios deportivos en estos ensayos. Los dos resultados más recientes de sus respectivas jornadas deben coincidir con lo publicado antes de poder ejecutar `select private.activate_matchdays()`.

Consultar `private.matchday_jobs` para revisar la ejecución, el SHA, la duración, los errores y los contadores de diferencias. En `private.matchday_watch` quedan la próxima comprobación, el estado, las fechas y el último resultado de cada jornada. Comprobar siempre el resultado en la base. Que GitHub acepte la solicitud no garantiza la publicación.

## Pausa y recuperación

Para pausar, el propietario puede ejecutar `update private.matchday_settings set enabled=false where singleton`. Las publicaciones ya hechas conservan el historial y se pueden deshacer en el panel. Una modificación manual o una restauración detiene la escritura automática de la jornada afectada hasta que se revise su versión. No borrar el historial para reintentar. Nunca incluir cookies, URLs de sesión ni capturas privadas en incidencias, artefactos o registros públicos.

El cierre automático cubre la temporada 2026/27 y las jornadas J17 a J38. Revisar el acceso del programador de mercado antes de su vencimiento documentado y renovar la sesión de Mister si el proveedor lo solicita. Para otra temporada, comprobar el calendario, la comunidad, los equipos y el reglamento antes de programarla.

Las pruebas locales se ejecutan con `node --test tests/matchday-*.test.cjs tests/mister-*.test.cjs tests/competition-calendar.test.cjs tests/cup-mister-order.test.cjs tests/achievement-rules.test.cjs tests/month-award.test.cjs`.
