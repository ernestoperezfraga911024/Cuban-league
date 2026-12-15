# Fichajes y continuidad · 2026/27

Primera versión para el perfil privado de Ernesto. El simulador usa la captura deportiva ya cargada en el Director y el once Equilibrado, sin precios hipotéticos del simulador de capitán. El saldo de prueba empieza en cero. El ingreso de una salida se propone según la cláusula y se puede corregir. Si el ingreso ya está en el saldo, hay que dejarlo en cero. Los datos editables se mantienen en memoria. No se envían ofertas, operaciones ni solicitudes a modelos.

## Regularidad

La probabilidad publicada para la jornada y la proyección de puntos conservan sus pesos. La continuidad es una estimación adicional de la frecuencia de titularidad por partido en los dos encuentros posteriores. Usa 75 % del pronóstico de esta jornada y 25 % de la proporción histórica de titularidades del jugador. Se necesitan cinco registros identificados, al menos dos actuaciones, pronóstico publicado y disponibilidad. No se aplica otra vez al cálculo de puntos.

Se usan las fichas ordenadas por fecha de partido. Una titularidad cuenta en numerador y denominador. Las suplencias y ausencias identificadas cuentan en el denominador. Registros desconocidos se excluyen. La ficha no permite distinguir siempre un descanso, una decisión técnica, una lesión o una incorporación tardía.

Los criterios de presentación son reglas de prudencia. Para considerar a alguien habitual exigimos 8 registros, al menos 60 % de titularidades y 2 de las 4 más recientes. Si la muestra reciente es buena y el historial todavía es corto o irregular, distinguimos el ascenso del puesto consolidado.

Se compara con compañeros del mismo club y posición habitual que figuran lesionados, sancionados, en duda, con pronóstico de 35 % o menos o ausentes de todas las fuentes verificadas. Se avisa de un posible relevo si el jugador compartió como máximo el 45 % de los inicios del compañero (mínimo 4 observaciones), fue titular al menos dos veces sin ese compañero de inicio y la diferencia entre ambas frecuencias es de al menos 35 puntos porcentuales. Solo se cruzan partidos comunes con datos. Si hay varias señales se muestra la mayor diferencia. La asociación no confirma el motivo, la plaza exacta que cubre ni una fecha de regreso.

## Comparación histórica

Se puede ejecutar `node scripts/director-continuity.cjs /ruta/captura.json` con una captura deportiva fuera del repositorio. Debe contener scoring, calendar y past con partidos evaluados, onces oficiales, players, candidates y prediction_published_at del histórico público. Para cada pronóstico anterior al partido se calcula el historial previo y se contrasta con los dos partidos posteriores por orden cronológico. Los adelantados de la J23 se ordenan por fecha. No entran las bajas actuales.

Prueba del 15 de diciembre de 2026. Un Brier menor indica menos error cuadrático al contrastar con la titularidad oficial. Los pesos se compararon retrospectivamente. Los datos son de una muestra corta y algunas observaciones comparten jugadores y encuentros. No se ha hecho una validación prospectiva.

| Comparaciones | Casos | Solo pronóstico | Últimos cuatro | Temporada | 50/50 | 75/25 | 90/10 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| J13 hacia J14 | 425 | 0,16401 | 0,20059 | 0,18664 | 0,16149 | 0,15929 | 0,16129 |
| J14, adelantados y J15 hacia J15 y J16 | 1164 | 0,18390 | 0,23078 | 0,20950 | 0,18277 | 0,17986 | 0,18145 |
| Subgrupo anterior con pronóstico de al menos 70 % | 571 | 0,17673 | 0,24113 | 0,20938 | 0,17987 | 0,17501 | 0,17525 |

## Comparación de operaciones

Se prueban una y dos compras que entren en el once. Se recalculan formación y capitán para cada alternativa. Se exige evidencia de titularidad de al menos 70 %, dos notas y disponibilidad. Se muestran por separado los habituales y el máximo de puntos. Si falta un once tras la salida se comprueba si se puede formar uno al fallar cada fichaje por separado.

El margen descuenta la reserva. Una venta adicional solo se considera para alcanzar una opción que supere la mejor sin venta. Las ofertas editables se inicializan al valor de mercado y los intocables se excluyen. Los precios de libres y las ventas son supuestos. Confirmar subastas, cobro y protección en Mister. Las cláusulas se bloquean 24 horas antes del inicio. No se aceptan precios de 24 horas o más, puntuaciones de siete días o más ni operaciones de una jornada iniciada.
