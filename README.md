# Node App Starter

Framework modular para crear aplicaciones Node.js, inspirado en Django. Versión actual: **0.3.3**.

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

Cada proyecto nuevo guarda `settings.js` y `routes.js` en una carpeta interna con el nombre del proyecto (por ejemplo, `mi_proyecto/settings.js`). Así se agrupan la configuración y las rutas globales, mientras que los modelos, vistas y templates permanecen dentro de sus apps.

## Actualizar un proyecto existente

Desde la raíz de un proyecto generado, ejecuta:

```sh
npx --yes github:jurdin32/node-app-starter upgrade .
```

El comando descarga la versión actual desde GitHub, actualiza los archivos de `framework/` y el campo `framework.version` del `package.json`. También migra `settings.js`/`settings.json` y las rutas existentes a la carpeta interna del proyecto, conservando las apps y manteniendo un `settings.js` de compatibilidad. En gestores generados antiguos, actualiza las líneas necesarias de `manage.js` para la migración, el reinicio automático y el scaffold de `startapp`; no reemplaza el archivo completo ni tus vistas/templates/CSS existentes. Crea `static/css/style.css` cuando falte, sin sobrescribir CSS existente. No modifica la base de datos. Haz un backup o commit antes de actualizar; los archivos del runtime con el mismo nombre serán reemplazados.

El actualizador no reemplaza la bienvenida ni los archivos de vistas existentes. En gestores generados compatibles, actualiza el scaffold de `startapp` para que las apps nuevas usen la API simplificada de vistas.

## Funcionalidades

- Apps modulares con template inicial estilizada y CSS de ejemplo en `apps/<nombre>/static/css/`.
- Vistas nuevas estilo Django: una función recibe `request` y devuelve `render(request, plantilla, contexto)`; las firmas antiguas siguen funcionando.
- Modelo de autenticación consultable con `request.User.all()` y permiso `auth.user.view`; `username` es obligatorio y `first_name`, `last_name` y `email` son opcionales.
- Servidor de desarrollo con reinicio automático al cambiar apps, configuración o runtime.
- ORM SQLite nativo con CRUD, campos, claves foráneas y transacciones.
- Templates con `{{ variables }}`, acceso por puntos, loops y escape HTML.
- Sesiones, hash de contraseñas scrypt, protección CSRF y cierre de sesión.
- Roles superuser/staff/normal, grupos y permisos por modelo/acción.
- Admin CRUD para modelos, gestión de usuarios, grupos y permisos.
- Comandos `startapp`, `migrate`, `createsuperuser`, `runserver` y `check`.

SQLite es el único driver incluido. Los clientes npm para otros motores son `pg` (PostgreSQL), `mysql2` (MySQL) y `mongodb` (MongoDB), pero este proyecto no incluye integraciones compatibles: instalarlos no basta para conectar el framework. Consulta la sección de [otros motores en la guía](./docs/index.html#postgresql). Las migraciones crean tablas faltantes, pero todavía no aplican cambios de esquema a tablas existentes.

En desarrollo, `node manage.js runserver` reinicia automáticamente cuando cambian los archivos vigilados. En producción desactiva el watcher con `NODE_ENV=production node manage.js runserver` o `node manage.js runserver --no-watch`. Antes de producción, configura `security.secureCookies: true` detrás de HTTPS. El límite de intentos de login es en memoria del proceso, por lo que un despliegue con varias instancias necesita almacenamiento compartido.

## Documentación y pruebas

- Abre [docs/index.html](./docs/index.html) para seguir la guía del framework.
- Ejecuta `npm test` para las pruebas del generador, ORM, sesiones, permisos y admin.
