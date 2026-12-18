# Turnos Ortopedia Neo (versión web)

## Cómo usarlo en la PC
1. Requiere Node.js 22 o superior (https://nodejs.org).
2. Doble clic en `iniciar.bat` (o `node server.js` en esta carpeta). Se abre el panel del personal: http://localhost:3000/personal.
3. La primera vez se crea el usuario `admin`; su contraseña queda en `data/PRIMER_USUARIO.txt`. Cambiala en **Mi clave** y borrá ese archivo.
4. Portal de pacientes (pagina principal): http://localhost:3000 (desde otra PC/celular de la red: `http://IP-DE-ESTA-PC:3000`). El personal entra por `/personal`.

## Datos del sistema viejo (Visual FoxPro)
`node import-legacy.js` copia pacientes, turnos, fichas ortopodológicas, podologías, horarios y feriados a la base nueva
(`data/turnos.db`). **Solo lee** los .DBF, no los modifica. Ya se ejecutó una vez; para repetirlo borrar `data/turnos.db*`.
Revisar en **Profesionales**: tipo, días de atención y horarios (el sistema viejo los guardaba por día de otra forma).

## Avisos
- Sin configurar nada, los avisos quedan en **Recordatorios → Historial** como "manual", con botón para abrir WhatsApp/correo con el mensaje listo.
- Email automático: completar SMTP en **Configuración**. WhatsApp automático: API Cloud de Meta (Phone number ID + token).
  Meta exige plantillas aprobadas para escribir primero a un paciente; con mensajes libres solo llegan dentro de las 24 h de una conversación.
- Envíos automáticos (recordatorio del día anterior y renovación de plantillas) están **apagados** por defecto; se activan en Configuración.

## Copias de seguridad
Copiar la carpeta `data` (base `turnos.db` + PDFs en `data/estudios`).

## Demo en Render (datos inventados)
1. Subir esta carpeta (web) a un repositorio de GitHub. El archivo .gitignore deja afuera data/ (datos reales) y node_modules/.
2. En Render: New + > Blueprint (usa render.yaml) o Web Service con Build 
pm install y Start 
ode server.js.
3. Variables: NODE_VERSION=24, NODE_ENV=production, DEMO_SEED=1, ADMIN_PASSWORD=<clave fuerte>, DEMO_PASS=<clave de la demo>.
4. Correo (opcional): SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM. WhatsApp: WA_TOKEN, WA_PHONE_ID.
5. Plan gratuito: se duerme por inactividad y el disco se borra al reiniciar (la demo se recarga sola con datos de ejemplo).
