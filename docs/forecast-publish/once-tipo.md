# Once tipo · temporada 2026/27

Al final de Clubes se lee solo la fila del equipo seleccionado. No hay escrituras del navegador, consumo de IA, ajuste a porcentajes ni cambios en la selección de probables.

## Evidencia y límites

Orden cronológico por saque real, incluidos los adelantos. El once oficial prevalece. Para reconstruir partidos anteriores se usan fichas de Mister con identidad y rival coincidentes y actas cerradas de la liga. Se excluyen registros incompletos con menos de nueve titulares identificados cuando no existe once oficial. Se usa el catálogo vigente. Los traspasos, los minutos incompletos y las alineaciones parciales limitan la muestra.

Se consideran participaciones y convocatorias comprobadas. Bajas explícitas y sanciones salen del denominador. Una ausencia sin causa, un partido aplazado o una duda médica no demuestran una suplencia. Los minutos de una salida por lesión o expulsión se omiten. No se atribuyen intenciones al entrenador por calendario europeo o descanso. Al cambiar el técnico registrado en actas solo se toma su etapa. Las suplencias aisladas conservan el estado consolidado si se mantienen al menos cuatro titularidades en cinco y ocho en diez.

Índice de 0 a 100. Decisiones con el rival de puesto disponible 40 %, trayectoria 20 %, cinco últimas oportunidades 20 %, minutos 10 % y continuidad 10 %. Los datos insuficientes se omiten y se normalizan los pesos. La selección reduce la prioridad de muestras pequeñas. Se elige entre dibujos observados, con aproximación por líneas si faltan posiciones. La polivalencia puede afectar a la ubicación exacta.

Los relevos consideran coberturas de bajas, cambios directos, compatibilidad táctica, alternancia y coincidencia en el once. El peso nominal es 35/25/20/15/5 antes de descontar las coincidencias. Para hablar de titular provisional se exigen indicios posicionales, jefe de puesto con al menos cinco comparecencias, predominio en al menos tres decisiones compartidas y al menos dos coberturas observadas salvo en portería. Tres nuevas decisiones con ambos disponibles terminan la protección. La dependencia es inferida, no una certeza. La confianza tiene en cuenta muestra, minutos, rival y ausencias no explicadas.

## Prueba retrospectiva del 23 de diciembre de 2026, hora de Miami

Se ejecutó `node scripts/forecast-regular-backtest.cjs entradas.json actas.json` con la lectura deportiva de `private.regular_inputs()` y actas validadas por el lector del Director fuera del repositorio. Se cortó el histórico antes de cada encuentro. No se usaron en la selección ni el resultado del partido evaluado ni los pronósticos actuales. Reconstrucción con catálogo y correcciones hoy disponibles, sin simular que cada dato ya estuviera publicado entonces.

| Jornada | Onces oficiales | Coincidencias |
| --- | ---: | ---: |
| J13 | 20 | 158 de 220 |
| J14 | 20 | 166 de 220 |
| J23 adelantada | 4 | 31 de 44 |
| J15 | 20 | 161 de 220 |
| J16 | 20 | 150 de 220 |
| J17 | 20 | 167 de 220 |
| Total | 104 | 833 de 1144 |

Media de 8,01 jugadores de 11. En 103 casos con once anterior completo, repetirlo dio 845 coincidencias frente a 826. La jerarquía conserva titulares lesionados. No se recomienda sustituir la previsión de la próxima jornada por el once tipo.

## Operación

Empaquetar desde la revisión probada con `node scripts/director-last-package.cjs regular-xi`. Implementar la función con autorización propia por turno de uso único y aplicar la migración regular_xi. El planificador comprueba cada cinco minutos los onces oficiales, el reloj una hora después del final, las bajas, las declaraciones de cierre y las fichas actualizadas. El barrido horario incorpora actas y sanciones externas. Comprobar el primer lote, el recuento de 20 filas, el resumen privado del panel y el consumo público. Los encuentros ya procesados quedan archivados por identidad. Para regenerar después de una corrección deportiva usar `select private.regular_tick(true)` en sesión operativa. Nunca reenviar el ticket.

Si falla la recogida, se mantiene la última publicación íntegra. La pausa de emergencia afecta solo a `cuban-league-regular-xi-2627`. Desactivar ese cron y revertir el cambio de interfaz conserva el histórico y el resto de automatizaciones.
