# Mercado inteligente · Director Deportivo

Desde el perfil de Primera, abre Director deportivo y elige Mercado. Cada participante utiliza su propia plantilla. Los saldos escritos, las ofertas y los descartes viven en la sesión. El botón Guardar plan descarga los onces y capitanes en un archivo personal, sin el saldo ni las pujas. Revisar un plan guardado lee el archivo en el mismo perfil y compara los puntos cuando haya resultados cerrados suficientes. No se envían operaciones a Mister ni se publican pronósticos personales.

## Reconstruir una operación

1. Pulsa Reconstruir o entra en Recuperar bajas. Comprueba las salidas y las incorporaciones relacionadas. El historial propone movimientos de los últimos 31 días compatibles con el propietario actual. Puede estar incompleto. Añade o quita jugadores si hay otras operaciones.
2. Introduce tu saldo **actual** en millones. Los movimientos ya cobrados o pagados se consideran incluidos. Si prefieres empezar antes de los movimientos, marca la casilla de saldo anterior. El cálculo aplicará una sola vez los cobros y compras seleccionados. Las salidas simuladas y las ventas previstas sí suman ingresos futuros. No los repitas en Por cobrar.
3. Para estudiar qué habrías comprado en vez de tus incorporaciones, activa Probar otras compras. Solo en ese escenario se devuelven al presupuesto los costes indicados y se quitan esos futbolistas del equipo de partida. El resto de las oportunidades utiliza los precios de la captura actual.
4. Elige plazo, fuentes, intocables y reserva. Puedes fijar hasta tres compras o pedir un plan abierto. Comprueba las protecciones, la hora de la subasta, el saldo real y los precios antes de actuar.
5. Abre Antes y después para ver la estimación por jornada. Cuando el plan ya está calculado, el formulario lo actualiza al cambiar un importe o quitar una opción no disponible.

## Cómo se mide

La referencia original repone las bajas y quita las compras asociadas. Tras las bajas muestra ese equipo antes de reinvertir. Actual es la plantilla de la captura. Cada plan recompone formación y capitán por jornada, incluida la próxima. Se mantienen los multiplicadores según valor de mercado y los mismos datos deportivos en todos los escenarios. Una referencia incompleta no se puntúa como cero.

El modelo utiliza el calendario y la continuidad de Director Deportivo. Los candidatos requieren al menos dos notas y un pronóstico publicado de titularidad del 70 % o superior, sin lesión, duda ni sanción. Los días posteriores usan una combinación de previsión actual y frecuencia histórica, con ajuste por posición, rival y localía. La confianza disminuye a plazos largos. No se predice una futura alta médica o un nuevo precio.

Se consideran hasta tres altas, sin compra si conviene, y opcionalmente una venta extra para financiar el plan. En mercados grandes se preseleccionan hasta 180 candidatos para parejas y 40 para ternas combinando coste, rendimiento y posición. Se prueban hasta 6.000 variantes con financiación y se estudia el potencial de hasta 100 planes con rotación. La interfaz indica cuando se acota la búsqueda. El recomendado prioriza la seguridad y el ahorro dentro de un punto del máximo acumulado evaluado. No se garantiza un óptimo global.

Cada tope de puja se compara con un cambio de un solo jugador, manteniendo las otras compras y la venta. Si solo hay un límite de caja se identifica como tal. Los límites individuales no son ofertas simultáneas. El impacto rival presupone que no reinvierte el importe. La frecuencia de victoria se calcula con 4.096 simulaciones emparejadas, usando el mismo resultado para los jugadores comunes, y se omite si faltan muestras. Es un análisis exploratorio sin calibrar y no se usa para ordenar planes.

## Verificación

Las pruebas se ejecutan con `node --test tests/director*.test.cjs`. Cubren aislamiento por perfil, bajas y altas simultáneas, cobros, plazos, intocables, comparaciones, pujas y validación de los archivos personales. Para las pruebas visuales se usaron una captura de J17 y saldos de prueba en escritorio y en pantallas estrechas. Las capturas deportivas y los archivos personales quedan fuera del repositorio.
