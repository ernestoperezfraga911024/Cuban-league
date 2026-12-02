# Celebración del jugador del mes

Se muestra el último cierre mensual oficial después de cargar los puntos publicados y consultar los cierres del mes. Reutiliza `latestOfficialPlayerMonthGroup`: no calcula un ganador distinto ni escribe datos deportivos. Si hay empate, aparecen todos los ganadores.

El diálogo muestra escudo, nombre, mes y puntos. La tarjeta translúcida mantiene visible la página detrás. El confeti cubre toda la pantalla y se retira a los 6,2 segundos. Se omite con movimiento reducido. Se puede cerrar con el botón, Continuar o Escape. Espera a que terminen la instalación, la selección de perfil y otros modales; no marca la celebración como vista en una pestaña oculta.

La recepción se guarda en `cuban-month-award-seen-v1` por perfil seleccionado, temporada y mes. Solo se confirma después de abrir el diálogo. Se conserva por navegador/dispositivo, como la selección de perfil existente; no es una cuenta ni se sincroniza entre dispositivos. Los invitados tienen su propio registro local. Sin almacenamiento disponible, se evita la repetición durante la visita. Corregir puntos del mismo premio no repite la celebración; un nuevo mes o temporada sí la activa. La primera entrada después de esta publicación celebra el último premio oficial disponible.

Pruebas: `node --test tests/month-award.test.cjs tests/achievement-rules.test.cjs tests/viewer-profile.test.cjs tests/install-welcome.test.cjs tests/service-worker.test.cjs` (42 pruebas) y 50 comprobaciones adicionales de navegación, carga pública, ficha de futbolista, puntos, once ideal y gráfica de perfil: 92 aprobadas. Se actualizan las expectativas de versión de la caché en las pruebas existentes. La comprobación visual en navegador quedó pendiente por un fallo de conexión a la vista previa local. No se modifican datos, SQL, puntuaciones, históricos, catálogo ni conexiones.

En Clasificación → Jugador del mes, «Volver a ver la celebración» abre el último premio oficial. El enlace público con `?celebracion=mes` hace lo mismo una vez por carga. Un premio visto conserva su registro al repetirlo.

La caché pública V261 incluye el JavaScript y la hoja de estilos de la celebración.
