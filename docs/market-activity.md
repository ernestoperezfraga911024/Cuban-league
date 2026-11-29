# Actividad histórica de clausulazos

Mercado → Clausulazos → Actividad ofrece barras semanales (vista inicial) y
calendario mensual. Ambos alternan operaciones/dinero y comparten filtros de
participante: dados, recibidos o ambos. Tocar un día muestra las operaciones,
quién pagó/cobró, sus escudos y los importes exactos. Los detalles se muestran
de diez en diez. El récord registrado permite saltar a su fecha; en un empate
se indica cuántos días lo comparten y se abre el más reciente.

## Fuente y conservación

Se utiliza exclusivamente `payload.history.events`, ya validado y reconciliado
por la publicación existente. No se altera el historial, los rankings, los XI,
el catálogo, las automatizaciones ni las conexiones. Cada referencia se cuenta
una vez; las recompras legítimas del mismo futbolista siguen siendo operaciones
distintas. `to` es quien paga y `from` quien recibe el importe. En el total de
la liga el importe se suma una sola vez, no como cobro más gasto.

No hay nuevas peticiones a Supabase, servicios de IA ni dependencias de gráficos.
La agregación se guarda por objeto de captura y combinación de filtros en un
`WeakMap`. Actualizar el mercado produce una captura nueva y recalcula los datos;
los filtros y la vista elegida permanecen. Las fechas y las cantidades de origen
no se escriben ni corrigen desde esta función.

## Fechas, ceros y cobertura

- La fecha de la operación se interpreta como fecha civil `YYYY-MM-DD`, con
  comprobación estricta de validez. La aritmética de días utiliza UTC para evitar
  cambios de fecha por zona horaria o horario de verano.
- `history.observedAt` fija el último día visible, convertido a Miami. No se
  atribuyen operaciones a la fecha de descarga o publicación. Una captura
  antigua no genera ceros hasta el día actual.
- Las fechas nulas, imposibles o posteriores al día de observación se conservan
  en «Sin fecha utilizable». Se excluyen de gráficos, récords y promedios.
- El período común comienza en la primera fecha utilizable de toda la captura,
  incluso al filtrar un participante. Se deshabilitan los días anteriores a ese
  límite y posteriores a la observación.
- Dentro del período, cero significa **cero operaciones registradas**. La
  cobertura sigue siendo parcial; no certifica que no hubiera operaciones.
- Los promedios por día de la semana incluyen esos ceros y dividen cada subtotal
  por el número de lunes, martes, etc. del período. Se excluye el día de la
  observación porque todavía está incompleto. Sin días completos la media es
  desconocida, no cero. Todos los filtros usan el mismo período.

Los detalles mantienen botones nativos, texto accesible con fecha y cantidades,
selección visible y foco al cambiar filtros o vistas. El CSS utiliza siete
columnas flexibles y controles adaptables al ancho de la pantalla.

## Validación

`node --test tests/market-activity.test.cjs tests/market-public.test.cjs tests/market-performance.test.cjs tests/market-profile-refresh.test.cjs tests/service-worker.test.cjs`

La suite de actividad está incluida en el flujo de GitHub del mercado. Cubre
conservación de importes y referencias, recompras, filtros y dirección,
fechas ausentes/imposibles/futuras, ceros, denominadores, día incompleto,
récords empatados, años bisiestos, zonas horarias, navegación, escape HTML,
importes exactos, paginación, caché compartida y actualización de captura.

Se actualizan juntas las versiones de los tres recursos de mercado en
`index.html` y la caché PWA para evitar mezclar código nuevo y antiguo.
