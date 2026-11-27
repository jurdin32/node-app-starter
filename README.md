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

## Funcionalidades

- Apps modulares con rutas, modelos y templates.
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
