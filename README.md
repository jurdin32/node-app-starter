# Node App Starter

Framework modular para crear aplicaciones Node.js, inspirado en Django. Versión actual: **0.3.0**.

El núcleo usa APIs integradas de Node.js y SQLite (`node:sqlite`), sin paquetes externos. Requiere Node.js 22.13 o superior.

## Crear y arrancar un proyecto

No necesitas clonar ni descargar manualmente este repositorio. Ejecuta el CLI directamente desde GitHub con `npx` (requiere conexión a internet):

```sh
npx --yes github:jurdin32/node-app-starter startproject mi_proyecto
cd mi_proyecto
node manage.js startapp blog
node manage.js migrate
node manage.js createsuperuser admin
node manage.js runserver
```

`npx` obtiene el CLI de GitHub en su caché y crea `mi_proyecto` en el directorio actual. La app incluye una bienvenida en `/`, login en `/login`, y un panel autenticado en `/admin`.

Para comprobar la versión sin clonar el repositorio:

```sh
npx --yes github:jurdin32/node-app-starter --version
```

## Configuración del proyecto

Cada proyecto nuevo incluye un módulo `settings.js` en la raíz. Ahí puedes configurar el puerto, la base de datos, el admin y las opciones de seguridad con JavaScript y variables de entorno. Las apps dentro de `apps/` se detectan automáticamente. La guía incluye un ejemplo completo en [Configuración](./docs/index.html#manager).

## Actualizar un proyecto existente

Desde la raíz de un proyecto generado, ejecuta:

```sh
npx --yes github:jurdin32/node-app-starter upgrade .
```

El comando descarga la versión actual desde GitHub, actualiza los archivos de `framework/` y el campo `framework.version` del `package.json` del proyecto. No modifica `apps/`, `settings.js` (ni el `settings.json` de proyectos antiguos), `manage.js` ni la base de datos. Haz un backup o commit antes de actualizar: los archivos del runtime que tengan el mismo nombre serán reemplazados, por lo que las personalizaciones dentro de `framework/` se perderán.

El actualizador solo cambia el runtime: no reemplaza la bienvenida ni actualiza los scaffolds de `startapp` en proyectos existentes. Las mejoras del generador se aplican al crear proyectos o apps nuevas.

## Funcionalidades

- Apps modulares con URLs, vistas, modelos y templates.
- ORM SQLite nativo con CRUD, campos, claves foráneas y transacciones.
- Templates con `{{ variables }}`, acceso por puntos, loops y escape HTML.
- Sesiones, hash de contraseñas scrypt, protección CSRF y cierre de sesión.
- Roles superuser/staff/normal, grupos y permisos por modelo/acción.
- Admin CRUD para modelos, gestión de usuarios, grupos y permisos.
- Comandos `startapp`, `migrate`, `createsuperuser`, `runserver` y `check`.

SQLite es el único driver incluido. Los clientes npm para otros motores son `pg` (PostgreSQL), `mysql2` (MySQL) y `mongodb` (MongoDB), pero este proyecto no incluye integraciones compatibles: instalarlos no basta para conectar el framework. Consulta la sección de [otros motores en la guía](./docs/index.html#postgresql). Las migraciones crean tablas faltantes, pero todavía no aplican cambios de esquema a tablas existentes.

Antes de producción, configura `security.secureCookies: true` detrás de HTTPS. El límite de intentos de login es en memoria del proceso, por lo que un despliegue con varias instancias necesita almacenamiento compartido.

## Documentación y pruebas

- Abre [docs/index.html](./docs/index.html) para seguir la guía del framework.
- Ejecuta `npm test` para las pruebas del generador, ORM, sesiones, permisos y admin.
