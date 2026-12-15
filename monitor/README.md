# Operación de status.bislamic.com

La página usa **dos fuentes**. El panel superior lee un monitor externo al cron de GitHub, ejecutado por Cloudflare Workers cada cinco minutos y guardado en un único registro KV. El historial y los incidentes siguen en GitHub Pages/Upptime; no se han regenerado, borrado ni reinterpretado históricos. Los retrasos de GitHub no se presentan como una confirmación reciente.

## Qué se comprueba

| Servicio | Prueba independiente | No implica |
| --- | --- | --- |
| Bislamic tienda | Inicio público, HTTP 200 y título de la tienda | Cobro, carrito o checkout |
| Bislamic Deen | Inicio público o pantalla privada de Ghost (marcada «Acceso restringido») | Que el contenido privado sea legible por el público |
| islamic.app web | HTML y título del inicio | Que toda función o todos los dispositivos estén bien |
| islamic.app API | JSON y estados de D1, KV y R2 de /health | Que se entreguen las notificaciones |
| islamic.app CDN | Contrato y dominio en el JSON de /health | Acceso a todos los objetos del CDN |
| deen.social web y API | /health más identidad de /api/v2/instance | Que la federación procese todos los trabajos |
| deen.social archivos | Objeto de muestra; tipo PNG y firma binaria | Que se puedan subir archivos o leer todos los objetos |
| deen.social streaming | /api/v1/streaming/health: HTTP 200, texto plano y cuerpo OK | Entrega extremo a extremo de cada canal WebSocket |

El [estado oficial de mastodon.social](https://status.mastodon.social/) separa web/API, colas, archivos y streaming. Usamos sus [comprobaciones web](https://docs.joinmastodon.org/methods/health/) y [de streaming](https://docs.joinmastodon.org/methods/streaming/). No conocemos las sondeos internos de mastodon.social.

Las colas **Sidekiq/federación no se declaran operativas** con un ping: el siguiente monitor debe salir desde el servidor hacia un destino privado por heartbeat, comprobar proceso vivo, retraso de trabajo y evolución de colas, sin publicar consola, recuentos, usuarios, credenciales ni un endpoint administrativo. Calibrar umbrales sobre tráfico real antes de usarlo como indicador público. No simular pedidos, publicar toots ni disparar notificaciones reales desde este monitor.

Una muestra fallida es «En comprobación», dos consecutivas dan «Interrupción» y un éxito recupera. Sin muestra de los últimos 15 minutos, o sin acceso al feed, se muestra «Sin datos recientes», nunca verde por defecto. Un dato restringido no se cuenta como caída ni como acceso público.

## Validación y reversión

Upptime inserta el panel desde `customHeadHtml` en `.upptimerc.yml`. Los archivos en `assets/` son su fuente editable; al cambiar uno, sincronizar el bloque insertado. No usar `status-website.links` para esos archivos: Sapper los registra antes de que Upptime copie `assets/` y provoca EISDIR durante el export.

- `node --test monitor/worker.test.mjs`; validar también el sitio final con y sin una muestra fresca.
- El Worker `bislamic-status-monitor` usa binding `STATUS`, sólo publica GET /v1/status y no recibe URLs de usuarios. Cron: `*/5 * * * *`. No contiene tokens ni claves.
- Para revertir la integración, revertir el cambio en master y volver a generar Pages; los incidentes e históricos se conservan. Si se retira definitivamente el monitor, deshabilitar su cron antes de retirar el Worker o KV. Gestionar recursos separados, no modificar los de producción existentes.
