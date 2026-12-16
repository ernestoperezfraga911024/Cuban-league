# Fichajes y continuidad · 2026/27

Los 19 participantes activos pueden abrir Fichajes desde el Director de su propio perfil. El simulador usa la plantilla seleccionada, la captura deportiva ya cargada y el once Equilibrado, sin precios hipotéticos del simulador de capitán. El saldo de prueba es manual, empieza en cero y es independiente de Cláusulas y Libres. El ingreso de una salida se propone según la cláusula y se puede corregir. Si el ingreso ya está en el saldo, hay que dejarlo en cero.

Los datos editables se mantienen en memoria. En los perfiles de liga se borran al cerrar el Director. El acceso privado de Ernesto se conserva y su simulación se borra al cerrar el perfil. La comparación no envía importes, ofertas, operaciones ni solicitudes a modelos.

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

Se prueban una y dos compras que entren en el once actual o en el posterior. Se recalculan formación y capitán para cada alternativa. Se exige evidencia de titularidad de al menos 70 %, dos notas y disponibilidad. Se muestran por separado los habituales y el máximo de puntos. Si falta un once tras la salida se comprueba si se puede formar uno al fallar cada fichaje por separado.

El margen descuenta la reserva. Una venta adicional solo se considera para alcanzar una opción que supere a la mejor sin venta en el pronóstico inmediato o acumulado. Las ofertas editables se inicializan al valor de mercado y los intocables se excluyen. Los precios de libres y las ventas son supuestos. Confirmar subastas, cobro y protección en Mister. Las cláusulas se bloquean 24 horas antes del inicio. No se aceptan precios de 24 horas o más, puntuaciones de siete días o más ni operaciones de una jornada iniciada.

## Proyección de la plantilla

La J actual conserva íntegramente su estimación y el bonus de un solo capitán. El horizonte inicial son tres jornadas incluida la actual. La vista de cinco extrapola el mismo rendimiento típico a cuatro partidos posteriores. Se recorta al final de la temporada. No hay una predicción publicada para cada fecha, ajuste por rivales futuros o hipótesis de altas médicas. Las diferencias pequeñas deben interpretarse como aproximaciones.

Para cada jugador se calculan dos medias con sus fichas y tres observaciones equivalentes a la media de su posición en la misma situación. La primera usa sus actuaciones puntuadas como titular o suplente. La segunda usa suplencias y ausencias identificadas, estas últimas a cero. Se conservan negativos y ceros explícitos. Se excluyen los registros de rol desconocido. Si faltan las dos notas, la continuidad o la referencia para suplencias, el jugador queda fuera del cálculo posterior. Si esto afecta a un fichaje o impide formar once, la tarjeta se limita a la jornada actual.

- Puntos típicos = continuidad × media al jugar + (1 − continuidad) × media sin salir de inicio.
- El extra se calcula con la misma mezcla aplicada a cada resultado individual tras redondear su puntuación multiplicada y restar la nota original. Se usa el valor de mercado y se exige una continuidad del 60 % para optar al brazalete.
- Total = puntos del once actual + número de jornadas posteriores × puntos del once típico. Se optimizan ambos onces por separado con sus esquemas y capitanes. No se multiplica de nuevo la nota actual por la titularidad.
- Si el compañero vuelve de inicio, se recalcula el once típico aplicando al fichaje el menor valor entre su continuidad y (titularidades conjuntas + 3 × continuidad) / (partidos con el compañero de inicio + 3). Este supuesto no cambia el pronóstico central.

## Riesgo y elección

Se quita a cada titular por separado y se comprueba si queda algún esquema completo. Se distingue el recambio posible del fiable, que exige al sustituto el mismo filtro de disponibilidad y titularidad del 70 % que a las compras. Cuando falta uno de los fichajes titulares se muestra el nuevo once resumido, priorizando suplentes fiables y recalculando el capitán. El indicador cuenta bajas individuales cubiertas, no bajas simultáneas.

Se marca rotación si hay posible relevo, continuidad inferior al 70 %, menos del 60 % de titularidades o menos de dos inicios en los cuatro últimos registros. El riesgo es alto si hay posible relevo, continuidad inferior al 70 %, varias rotaciones, varios fichajes insustituibles, rotación combinada con algún fichaje insustituible o ningún recambio fiable. El riesgo bajo requiere cobertura fiable para cada puesto y fichajes habituales. El resto queda en riesgo medio o sin datos. Es una clasificación de prudencia, sin probabilidades de pérdida calibradas.

Entre los planes sin venta y la mejor venta por total se muestra como apuesta el de riesgo alto con mayor acumulado favorable al consolidarse los fichajes en rotación, siempre que eso mejore su proyección. También se prueba su ausencia en las jornadas posteriores. El escenario al consolidarse lleva la continuidad a uno y mantiene la media al jugar. Se trata de supuestos de rol, no de extremos estadísticos.

La recomendación considera los planes a un punto del máximo acumulado, incluida la opción de no comprar cuando hay un once y presupuesto suficientes. En ese margen prioriza evitar una venta adicional, cubrir bajas, disponer de recambios fiables, reducir rotaciones y ahorrar. Las ventas empatadas en puntos se desempatan por cobertura y rotación antes de minimizar el ingreso que hay que obtener. El máximo inmediato sigue disponible. Las opciones idénticas se muestran una vez.

La rentabilidad divide la ganancia acumulada del equipo por el incremento de gasto neto (compras menos la venta adicional) frente a seguir sin comprar. Si falta el once o no hay proyección completa de referencia, se toma la alternativa comparable sin venta de menor coste. Solo se divide con gasto incremental positivo. Un plan barato puede ganar en eficiencia sin tener el mejor total.

El descarte compara con una opción sin venta adicional de igual o menor gasto neto, igual o mejor total, sin más puestos desprotegidos ni más señales de rotación, que ahorre dinero o sume más puntos. Se muestra el coste inmediato si existe. La consulta por jugador evalúa la compra individual sin venta adicional y, si no completa el once, busca una combinación con otro fichaje.
