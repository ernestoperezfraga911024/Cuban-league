# Once tipo · temporada 2026/27

Al final de Clubes se lee solo la fila del equipo seleccionado. No hay escrituras del navegador, consumo de IA, ajuste a porcentajes ni cambios en la selección de probables.

## Evidencia y límites

Orden cronológico por saque real, incluidos los adelantos. El once oficial prevalece. Para reconstruir partidos anteriores se usan fichas de Mister con identidad y rival coincidentes y actas cerradas de la liga. Se excluyen registros incompletos con menos de nueve titulares identificados cuando no existe once oficial. Se usa el catálogo vigente. Los traspasos, los minutos incompletos y las alineaciones parciales limitan la muestra.

Se consideran participaciones y convocatorias comprobadas. Bajas explícitas y sanciones salen del denominador. Una ausencia sin causa, un partido aplazado o una duda médica no demuestran una suplencia. Los minutos de una salida por lesión o expulsión se omiten. No se atribuyen intenciones al entrenador por calendario europeo o descanso. Al cambiar el técnico registrado en actas solo se toma su etapa. Las suplencias aisladas conservan el estado consolidado si se mantienen al menos cuatro titularidades en cinco y ocho en diez.

Índice de 0 a 100. Decisiones con el rival de puesto disponible 40 %, trayectoria 20 %, cinco últimas oportunidades 20 %, minutos 10 % y continuidad 10 %. Los datos insuficientes se omiten y se normalizan los pesos. La selección reduce la prioridad de muestras pequeñas. Se elige entre dibujos confirmados, con aproximación por líneas identificada en pantalla si faltan datos suficientes.

Los relevos consideran coberturas de bajas, cambios directos, compatibilidad táctica, alternancia y coincidencia en el once. El peso nominal es 35/25/20/15/5 antes de descontar las coincidencias. Para hablar de titular provisional se exigen indicios posicionales, jefe de puesto con al menos cinco comparecencias, predominio en al menos tres decisiones compartidas y al menos dos coberturas observadas salvo en portería. Tres nuevas decisiones con ambos disponibles terminan la protección. La dependencia es inferida, no una certeza. La confianza tiene en cuenta muestra, minutos, rival y ausencias no explicadas.

## Asignación de puestos

El número de orden del acta de LaLiga permite identificar líneas generales. No se usa como coordenada. Cada campo confirmado de FutbolFantasy se normaliza desde portería hacia ataque y de izquierda a derecha. Se validan el calendario, el club, el estado final, la identidad de cada titular y la correspondencia de las once coordenadas con un esquema reconocido. Se rechazan los campos ambiguos, los porteros fuera de sitio y las inversiones simultáneas entre delanteros y defensas. Solo se guarda la formación con once identificadores ordenados.

La recogida inicial permitió validar 325 dibujos de 344 posibles en 172 encuentros. Quedaron fuera dos dibujos contradictorios de la J11 y 17 casos sin identificación completa. El recuento de la ficha se refiere a ubicaciones de salida observadas en el club durante la temporada. No estima movimientos durante el juego. La composición del once usa la etapa del técnico actual y las posiciones previas conservan peso reducido (18 %). Los cuatro partidos más recientes pesan 2,2, los cinco anteriores 1,4 y el resto 0,8.

Se optimizan los once puestos conjuntamente para cada formación comprobada en los diez últimos campos disponibles de la etapa. Se ponderan los partidos observados, el índice de jerarquía y la proximidad entre funciones. Se distingue el lateral del central, la banda del doble pivote y la mediapunta de los extremos. Una sustitución que cambia la función puede consultarse en la ficha, sin ofrecerla como relevo en el campo.

## Prueba retrospectiva del 24 de diciembre de 2026, hora de Miami

Se ejecutó `node scripts/forecast-regular-backtest.cjs entradas.json actas.json` con los datos deportivos y el archivo táctico. Para cada encuentro se cortó el histórico antes del saque. La selección no conoce el once ni la formación del partido evaluado. Reconstrucción con el catálogo y las correcciones hoy disponibles. No representa una predicción guardada en su fecha.

| Jornada | Onces | Titulares coincidentes | Mismo jugador y puesto |
| --- | ---: | ---: | ---: |
| J13 | 20 | 155 | 122 |
| J14 | 20 | 172 | 136 |
| J23 adelantada | 4 | 32 | 24 |
| J15 | 20 | 163 | 125 |
| J16 | 20 | 149 | 103 |
| J17 | 20 | 168 | 131 |
| Total | 104 | 839 de 1144 | 641 de 1144 |

Media de 8,07 jugadores de 11. De los 839 titulares coincidentes, 641 coincidieron también en el puesto exacto, incluido el lado. En 30 onces de siete clubes con el mismo esquema en la versión anterior, la nueva y el dibujo real se compararon solo los jugadores comunes a los tres. El orden original acertó 89 de esas 239 ubicaciones y el ajuste acertó 206. La muestra parcial controla por formación y selección, no representa a los veinte clubes. En la muestra completa repetir el once anterior dio 851 titulares frente a 839. El once tipo conserva habituales de baja y debe mantenerse independiente de la previsión de la próxima jornada.

## Operación

Empaquetar desde la revisión probada con `node scripts/director-last-package.cjs regular-xi`. Implementar la función con autorización propia por turno de uso único y aplicar la migración regular_xi. El planificador comprueba cada cinco minutos los onces oficiales, el reloj una hora después del final, las bajas, las declaraciones de cierre y las fichas actualizadas. El barrido horario incorpora actas y sanciones externas. Cada cálculo revisa hasta dos partidos terminados pendientes de los últimos 21 días, usando la URL ya validada del once oficial. Si un dibujo no es legible conserva el historial. El archivo conserva las posiciones cuando llegan las actas detalladas y viceversa. Comprobar el primer lote, el recuento de 20 filas, el resumen privado del panel y el consumo público. Los encuentros ya procesados quedan archivados por identidad. Para regenerar después de una corrección deportiva usar `select private.regular_tick(true)` en sesión operativa. Nunca reenviar el ticket.

Si falla la recogida, se mantiene la última publicación íntegra. La pausa de emergencia afecta solo a `cuban-league-regular-xi-2627`. Desactivar ese cron y revertir el cambio de interfaz conserva el histórico y el resto de automatizaciones.
