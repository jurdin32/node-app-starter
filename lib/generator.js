const fs = require("node:fs");
const path = require("node:path");

const FRAMEWORK_VERSION = "0.3.1";
const APP_TEMPLATE = `<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>App {{ appName }} · Node App Starter</title>
    <link rel="stylesheet" href="/static/__APP_NAME__/css/style.css">
  </head>
  <body>
    <main class="app-card">
      <p class="app-kicker">Node App Starter · Aplicación</p>
      <h1>¡Tu app {{ appName }} está lista!</h1>
      <p class="app-description">Esta página es tu punto de partida. Las vistas, modelos y templates de esta app viven juntos.</p>
      <aside class="app-tip">
        <strong>Prueba a personalizarla</strong>
        <p>Edita <code>apps/{{ appName }}/static/css/style.css</code> y guarda para ver el cambio.</p>
      </aside>
      <span class="app-badge">Template + CSS de la app</span>
    </main>
  </body>
</html>
`;
const APP_STYLESHEET = `:root {
  color-scheme: light;
  font-family: Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
  color: #17324b;
  background: #eef4fa;
}

* {
  box-sizing: border-box;
}

body {
  display: grid;
  min-height: 100vh;
  margin: 0;
  padding: clamp(1.25rem, 5vw, 4rem);
  place-items: center;
  background:
    radial-gradient(circle at 15% 10%, rgba(83, 144, 202, 0.18), transparent 34rem),
    linear-gradient(145deg, #f7fbff, #eaf2fa);
}

.app-card {
  width: min(100%, 48rem);
  padding: clamp(2rem, 6vw, 4rem);
  border: 1px solid #d5e3ef;
  border-radius: 1.5rem;
  background: rgba(255, 255, 255, 0.94);
  box-shadow: 0 24px 70px rgba(32, 74, 112, 0.13);
}

.app-kicker {
  margin: 0 0 1.25rem;
  color: #397bb3;
  font-size: 0.8rem;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
}

.app-card h1 {
  max-width: 14ch;
  margin: 0;
  font-size: clamp(2.2rem, 7vw, 4.5rem);
  letter-spacing: -0.055em;
  line-height: 1.04;
}

.app-description {
  max-width: 42rem;
  margin: 1.5rem 0 0;
  color: #526b80;
  font-size: 1.1rem;
  line-height: 1.7;
}

.app-tip {
  margin-top: 2rem;
  padding: 1.25rem 1.5rem;
  border-left: 4px solid #5390ca;
  border-radius: 0 0.75rem 0.75rem 0;
  background: #f0f7fd;
}

.app-tip strong {
  color: #245c8d;
}

.app-tip p {
  margin: 0.35rem 0 0;
  color: #526b80;
  line-height: 1.6;
}

.app-tip code {
  color: #174e7c;
  font-size: 0.9em;
}

.app-badge {
  display: inline-block;
  margin-top: 1.5rem;
  padding: 0.45rem 0.75rem;
  border: 1px solid #d5e3ef;
  border-radius: 999px;
  color: #526b80;
  font-size: 0.8rem;
  font-weight: 600;
}

@media (max-width: 480px) {
  .app-card {
    padding: 1.5rem;
  }
}
`;

function asTemplateLiteral(source) {
  return "`" + source + "`";
}

function validateName(name, kind) {
  if (!/^[a-z][a-z0-9_]*$/.test(name || "")) {
    throw new Error(
      `El nombre de ${kind} debe comenzar con una letra minúscula y contener solo letras minúsculas, números o guiones bajos.`,
    );
  }
}

function writeFile(root, relativePath, contents) {
  const filePath = path.join(root, relativePath);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, contents);
}

function projectFiles(name) {
  return {
    "package.json": `${JSON.stringify({
      name,
      version: "1.0.0",
      private: true,
      engines: { node: ">=22.13.0" },
      scripts: { start: "node manage.js runserver" },
      framework: { name: "Node App Starter", version: FRAMEWORK_VERSION },
    }, null, 2)}\n`,
    [`${name}/settings.js`]: `const fs = require("node:fs");
const path = require("node:path");

const projectRoot = path.resolve(__dirname, "..");
const appsDirectory = path.join(projectRoot, "apps");
const installedApps = fs.readdirSync(appsDirectory, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && /^[a-z][a-z0-9_]*$/.test(entry.name))
  .map((entry) => entry.name)
  .sort();

module.exports = {
  projectConfigDir: __dirname,
  port: Number(process.env.PORT || 3000),
  installedApps,
  database: {
    driver: "sqlite",
    path: "data/application.sqlite",
  },
  admin: { enabled: true },
  security: {
    secureCookies: process.env.SECURE_COOKIES === "true",
  },
};
`,
    "manage.js": `#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const settings = require("./${name}/settings");
const { createDatabase } = require("./framework/database");
const { loadModels, migrateModels } = require("./framework/orm");
const { AuthService } = require("./framework/auth");

const [command, ...args] = process.argv.slice(2);
const appNamePattern = /^[a-z][a-z0-9_]*$/;

function addCentralRoutes(name) {
  const routesPath = path.join(settings.projectConfigDir, "routes.js");
  if (!fs.existsSync(routesPath)) return false;

  const routesSource = fs.readFileSync(routesPath, "utf8");
  const viewsMarker = "  // APP_VIEWS";
  const routesMarker = "  // APP_ROUTES";
  if (!routesSource.includes(viewsMarker) || !routesSource.includes(routesMarker)) {
    return false;
  }

  const appView = JSON.stringify(name);
  const viewEntry = \`  [\${appView}, require("../apps/\${name}/views")],\\n\`;
  const routeEntry = \`  {
    method: "GET",
    path: "/\${name}",
    name: \${appView},
    app: \${appView},
    handler: appViews.get(\${appView}).index,
  },
  {
    method: "GET",
    path: "/\${name}/private",
    hideFromWelcome: true,
    loginRequired: true,
    app: \${appView},
    handler: appViews.get(\${appView}).private,
  },
  {
    method: "POST",
    path: "/\${name}/private",
    loginRequired: true,
    csrfProtected: true,
    handler: appViews.get(\${appView}).privateAction,
  },
\`;

  fs.writeFileSync(
    routesPath,
    routesSource
      .replace(viewsMarker, \`\${viewEntry}\${viewsMarker}\`)
      .replace(routesMarker, \`\${routeEntry}\${routesMarker}\`),
  );
  return true;
}

function startApp(name) {
  if (!appNamePattern.test(name || "")) {
    throw new Error("El nombre de la app debe comenzar con una letra minúscula y contener solo letras minúsculas, números o guiones bajos.");
  }
  if (settings.installedApps.includes(name)) {
    throw new Error(\`La app "\${name}" ya está instalada.\`);
  }

  const appDirectory = path.join(__dirname, "apps", name);
  if (fs.existsSync(appDirectory)) {
    throw new Error(\`La carpeta de la app "\${name}" ya existe.\`);
  }
  fs.mkdirSync(path.join(appDirectory, "templates"), { recursive: true });
  fs.mkdirSync(path.join(appDirectory, "static", "css"), { recursive: true });
  fs.writeFileSync(path.join(appDirectory, "models.js"), \`const { Model, fields } = require("../../framework/orm");

class Item extends Model {}
Item.configure({
  table: "\${name}_items",
  fields: {
    id: fields.id(),
    name: fields.string(),
  },
});

module.exports = { Item };
\`);
  fs.writeFileSync(path.join(appDirectory, "views.js"), \`const { render, HttpResponse } = require("../../framework/views");

module.exports = {
  index(request) {
    return render(request, "index.html", { appName: "\${name}" });
  },
  private(request) {
    return render(request, "index.html", { appName: request.user.username });
  },
  privateAction() {
    return new HttpResponse("Acción protegida", {
      contentType: "text/plain; charset=utf-8",
    });
  },
};
\`);
  if (!fs.existsSync(path.join(settings.projectConfigDir, "routes.js"))) {
    fs.writeFileSync(path.join(appDirectory, "routes.js"), \`const views = require("./views");

module.exports = [
  {
    method: "GET",
    path: "/\${name}",
    name: "\${name}",
    handler: views.index,
  },
  {
    method: "GET",
    path: "/\${name}/private",
    hideFromWelcome: true,
    loginRequired: true,
    handler: views.private,
  },
  {
    method: "POST",
    path: "/\${name}/private",
    loginRequired: true,
    csrfProtected: true,
    handler: views.privateAction,
  },
];
\`);
  }
  fs.writeFileSync(
    path.join(appDirectory, "templates", "index.html"),
    ${asTemplateLiteral(APP_TEMPLATE.replace("__APP_NAME__", "${name}"))},
  );
  fs.writeFileSync(
    path.join(appDirectory, "static", "css", "style.css"),
    ${asTemplateLiteral(APP_STYLESHEET)},
  );
  const centralRoutesReady = addCentralRoutes(name);
  if (!centralRoutesReady && fs.existsSync(path.join(settings.projectConfigDir, "routes.js"))) {
    console.log(\`App "\${name}" creada. Añade sus vistas y rutas manualmente en el archivo central; el servidor de desarrollo se reiniciará automáticamente al guardar.\`);
  } else {
    console.log(\`App "\${name}" creada. Ejecuta "node manage.js migrate" y "node manage.js runserver". El servidor de desarrollo reinicia automáticamente al detectar cambios.\`);
  }
}

function migrate() {
  const database = createDatabase(settings.database, __dirname);
  try {
    const models = loadModels(__dirname, settings.installedApps, database);
    const auth = new AuthService(database, settings);
    auth.registerModelPermissions(models);
    migrateModels(database, models);
    console.log(\`Migración completada: \${models.length} modelo(s) sincronizado(s).\`);
  } finally {
    database.close();
  }
}

function readHidden(prompt) {
  return new Promise((resolve, reject) => {
    const input = process.stdin;
    if (!input.isTTY || typeof input.setRawMode !== "function") {
      reject(new Error("createsuperuser requiere una terminal interactiva."));
      return;
    }
    process.stdout.write(prompt);
    input.setRawMode(true);
    input.resume();
    let value = "";
    const finish = (error) => {
      input.setRawMode(false);
      input.pause();
      input.removeListener("data", onData);
      process.stdout.write("\\n");
      if (error) reject(error);
      else resolve(value);
    };
    const onData = (chunk) => {
      for (const character of chunk.toString()) {
        if (character === "\\u0003") return finish(new Error("Operación cancelada."));
        if (character === "\\r" || character === "\\n") return finish();
        if (character === "\\u007f" || character === "\\b") value = value.slice(0, -1);
        else if (character >= " ") value += character;
      }
    };
    input.on("data", onData);
  });
}

async function createSuperuser(username, email = "") {
  if (!username) throw new Error("Uso: node manage.js createsuperuser <usuario> [email]");
  const password = await readHidden("Contraseña (mínimo 3 caracteres): ");
  const confirmation = await readHidden("Confirma la contraseña: ");
  if (password !== confirmation) throw new Error("Las contraseñas no coinciden.");
  const database = createDatabase(settings.database, __dirname);
  try {
    const auth = new AuthService(database, settings);
    const user = auth.createSuperuser({ username, email, password });
    console.log(\`Superusuario "\${user.username}" creado. Inicia sesión en /login.\`);
  } finally {
    database.close();
  }
}

function runServer(portArgument, watch = true) {
  const port = portArgument === undefined ? settings.port : Number(portArgument);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("El puerto debe ser un número entre 1 y 65535.");
  }
  if (watch && process.env.NODE_ENV !== "production") {
    const configWatchPath = path.relative(__dirname, settings.projectConfigDir);
    const result = spawnSync(process.execPath, [
      "--watch",
      "--watch-preserve-output",
      "--watch-path=apps",
      \`--watch-path=\${configWatchPath}\`,
      "--watch-path=framework",
      path.join(__dirname, "manage.js"),
      "__runserver",
      String(port),
    ], { cwd: __dirname, stdio: "inherit" });
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
    return;
  }
  const server = require("./framework/server").createServer(settings, __dirname);
  server.listen(port, () => {
    console.log(\`Node App Starter \${require("./package.json").framework.version} escuchando en http://localhost:\${port}\`);
  });
}

try {
  if (command === "startapp") {
    startApp(args[0]);
  } else if (command === "migrate") {
    migrate();
  } else if (command === "createsuperuser") {
    createSuperuser(args[0], args[1]).catch((error) => {
      console.error(\`Error: \${error.message}\`);
      process.exitCode = 1;
    });
  } else if (command === "runserver") {
    runServer(args.find((argument) => argument !== "--no-watch"), !args.includes("--no-watch"));
  } else if (command === "__runserver") {
    runServer(args[0], false);
  } else if (command === "check") {
    const hasCentralRoutes = fs.existsSync(path.join(settings.projectConfigDir, "routes.js"));
    for (const appName of settings.installedApps) {
      if (!hasCentralRoutes && !fs.existsSync(path.join(__dirname, "apps", appName, "routes.js"))) {
        throw new Error(\`La app "\${appName}" no tiene routes.js.\`);
      }
    }
    console.log("Configuración y apps verificadas.");
  } else {
    console.log("Uso: node manage.js startapp <nombre> | migrate | createsuperuser <usuario> [email] | runserver [puerto] [--no-watch] | check");
    process.exitCode = 1;
  }
} catch (error) {
  console.error(\`Error: \${error.message}\`);
  process.exitCode = 1;
}
`,
    "src/server.js": `const path = require("node:path");
const { createServer } = require("../framework/server");
module.exports = {
  createServer(settings) {
    return createServer(settings, path.resolve(__dirname, ".."));
  },
};
`,
    [`${name}/routes.js`]: `const appViews = new Map([
  ["welcome", require("../apps/welcome/views")],
  // APP_VIEWS
]);

module.exports = [
  {
    method: "GET",
    path: "/",
    name: "Inicio",
    hideFromWelcome: true,
    app: "welcome",
    handler: appViews.get("welcome").index,
  },
  // APP_ROUTES
];
`,
    "apps/welcome/views.js": `const { render } = require("../../framework/views");

module.exports = {
  index(request) {
    return render(request, "index.html", {
      frameworkVersion: "${FRAMEWORK_VERSION}",
      projectName: "${name}",
      navigation: request.navigation,
    });
  },
};
`,
    "apps/welcome/models.js": "module.exports = {};\n",
    "apps/welcome/static/css/style.css": `html {
  scroll-behavior: smooth;
}
`,
    "apps/welcome/templates/index.html": `<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <link rel="stylesheet" href="/static/welcome/css/style.css">
    <title>{{ projectName }} · Node App Starter</title>
    <style>
      :root{font-family:Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;color:#17324b;background:#f2f7fc;line-height:1.6;--blue:#5390CA;--blue-dark:#286da9;--blue-soft:#e5f0fa;--blue-pale:#f4f9fe;--ink:#17324b;--muted:#60788d;--line:#cfe0ef}
      *{box-sizing:border-box}body{margin:0}a{color:inherit}
      .topbar{display:flex;width:100%;min-height:72px;padding:14px clamp(20px,5vw,76px);align-items:center;justify-content:space-between;gap:18px;background:white;border-bottom:1px solid var(--line)}
      .brand{display:flex;align-items:center;gap:12px;color:var(--ink);font-weight:850;letter-spacing:-.02em}
      .brand-mark{display:grid;width:38px;height:38px;border-radius:12px;color:white;background:var(--blue);font-size:1.2rem;place-items:center}
      .version{padding:6px 11px;border:1px solid #c3d9ec;border-radius:99px;color:var(--blue-dark);background:var(--blue-pale);font-size:.82rem;font-weight:750}
      .hero{display:grid;width:100%;min-height:420px;padding:clamp(36px,7vw,100px) clamp(20px,8vw,120px);grid-template-columns:minmax(0,1.15fr) minmax(300px,.85fr);align-items:center;gap:clamp(28px,6vw,88px);color:white;background:linear-gradient(120deg,#397eb9 0%,#5390CA 54%,#78a9d6 100%)}
      .eyebrow{margin:0 0 14px;color:#e4f1fc;font-size:.78rem;font-weight:850;letter-spacing:.14em;text-transform:uppercase}
      h1{max-width:760px;margin:0;font-size:clamp(2.6rem,6vw,5.3rem);line-height:1.02;letter-spacing:-.06em}
      .hero-copy{max-width:650px;margin:22px 0 0;color:#edf6fd;font-size:clamp(1rem,1.6vw,1.2rem)}
      .hero-panel{padding:clamp(20px,3vw,34px);border:1px solid #ffffff50;border-radius:20px;background:#1f5f98a8;box-shadow:0 24px 70px #174e7a44;backdrop-filter:blur(8px)}
      .hero-panel h2{margin:0 0 16px;font-size:1.12rem}
      code,pre{font-family:ui-monospace,SFMono-Regular,Consolas,monospace}
      pre{overflow:auto;margin:0;padding:18px;border:1px solid #ffffff30;border-radius:12px;color:#f4f9ff;background:#194f7d;font-size:.86rem;line-height:1.8}
      .panel-note{margin:12px 0 0;color:#dbeafa;font-size:.83rem}
      .actions{display:flex;flex-wrap:wrap;gap:12px;margin-top:26px}
      .button{display:inline-block;padding:11px 16px;border:1px solid white;border-radius:9px;color:var(--blue-dark);background:white;font-weight:800;text-decoration:none}
      .button.alt{color:white;background:#ffffff1a}
      .feature-band{display:grid;width:100%;padding:24px clamp(20px,8vw,120px);grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;background:#dcebf8}
      .feature{padding:17px 19px;border:1px solid #c5dced;border-radius:13px;background:#f5f9fd}
      .feature strong{display:block;color:var(--blue-dark);font-size:.98rem}
      .feature span{color:var(--muted);font-size:.88rem}
      .content{width:100%;padding:clamp(36px,6vw,76px) clamp(20px,8vw,120px);background:var(--blue-pale)}
      .content-grid{display:grid;grid-template-columns:1fr 1fr;gap:clamp(24px,5vw,72px)}
      .section-title{margin:0 0 10px;color:var(--blue-dark);font-size:clamp(1.45rem,2.4vw,2rem);letter-spacing:-.04em}
      .section-copy{margin:0 0 18px;color:var(--muted)}
      .structure{padding:20px;border:1px solid #c9ddec;border-radius:12px;color:#2d5f87;background:#e8f2fa;font-size:.88rem;line-height:1.8}
      .deploy{margin:0;padding-left:22px;color:#405f79}.deploy li{margin:.58em 0}
      .footer{width:100%;padding:20px clamp(20px,8vw,120px);color:#eaf4fc;background:#286da9;font-size:.85rem}
      @media(max-width:760px){.hero{grid-template-columns:1fr;min-height:0}.hero-panel{max-width:none}.feature-band{grid-template-columns:1fr}.content-grid{grid-template-columns:1fr}.topbar{min-height:62px}}
      @media(prefers-reduced-motion:reduce){*{scroll-behavior:auto!important}}
    </style>
  </head>
  <body>
    <header class="topbar">
      <div class="brand"><span class="brand-mark" aria-hidden="true">N</span>Node App Starter</div>
      <span class="version">Framework v{{ frameworkVersion }}</span>
    </header>
    <main>
      <section class="hero">
        <div>
          <p class="eyebrow">Proyecto listo para construir</p>
          <h1>Bienvenido a {{ projectName }}</h1>
          <p class="hero-copy">Una base modular para crear aplicaciones con Node.js nativo: organiza apps, define modelos y rutas, y conecta datos con tus plantillas.</p>
          <div class="actions">
            <a class="button" href="#primeros-pasos">Empezar ahora</a>
            <a class="button alt" href="/admin">Explorar modelos</a>
          </div>
        </div>
        <aside class="hero-panel" id="primeros-pasos">
          <h2>Primeros pasos</h2>
          <pre><code>node manage.js check
node manage.js startapp blog
node manage.js migrate
node manage.js createsuperuser admin
node manage.js runserver</code></pre>
          <p class="panel-note">Después inicia sesión en /login para gestionar datos y permisos.</p>
        </aside>
      </section>
      <section class="feature-band" aria-label="Características del framework">
        <div class="feature"><strong>Apps modulares</strong><span>Rutas, modelos y templates organizados por aplicación.</span></div>
        <div class="feature"><strong>ORM con SQLite</strong><span>Define modelos y prepara el esquema con migrate.</span></div>
        <div class="feature"><strong>Render de templates</strong><span>Transfiere datos de la vista al HTML con escape seguro.</span></div>
      </section>
      <section class="content" id="app-routes">
        <h2 class="section-title">Explora las apps</h2>
        <p class="section-copy">Las rutas GET que declares en las apps aparecen aquí enlazadas a sus vistas.</p>
        <div class="actions">
          {% for route in navigation %}
            <a class="button" href="{{ route.path }}">{{ route.name }}</a>
          {% endfor %}
        </div>
      </section>
      <section class="content">
        <div class="content-grid">
          <article>
            <h2 class="section-title">Estructura del proyecto</h2>
            <p class="section-copy">Cada componente tiene su lugar y puede crecer con nuevas aplicaciones.</p>
            <pre class="structure"><code>apps/       Aplicaciones del proyecto
framework/  Runtime, ORM y templates
data/       Base SQLite local
${name}/    Settings y rutas centrales
manage.js</code></pre>
            <p class="section-copy" style="margin-top:14px">Abre <a href="/blog">/blog</a> para ver una app o <a href="/admin">/admin</a> para inspeccionar los modelos.</p>
          </article>
          <article>
            <h2 class="section-title">Pasos para desplegar</h2>
            <p class="section-copy">Prepara la configuración y una ubicación persistente para la base de datos.</p>
            <ol class="deploy">
              <li>Usa Node.js 22.13 o superior.</li>
              <li>Configura <code>${name}/settings.js</code> y el almacenamiento SQLite.</li>
              <li>Ejecuta <code>node manage.js migrate</code>.</li>
              <li>Crea el usuario inicial con <code>node manage.js createsuperuser admin</code>.</li>
              <li>Inicia con <code>node manage.js runserver 8080</code> o <code>npm start</code>.</li>
              <li>Activa cookies Secure y revisa los permisos antes de exponer la app.</li>
            </ol>
          </article>
        </div>
      </section>
    </main>
    <footer class="footer">Node App Starter · {{ projectName }} · Framework v{{ frameworkVersion }}</footer>
  </body>
</html>
`,
    ".gitignore": "data/\\n",
    "README.md": `# ${name}

Proyecto Node App Starter ${FRAMEWORK_VERSION}, un framework modular nativo para Node.js.

## Requisitos

- Node.js 22.13 o superior (incluye \`node:sqlite\`).
- No se necesitan paquetes externos para el núcleo.

## Comandos

\`\`\`sh
node manage.js check
node manage.js startapp blog
node manage.js migrate
node manage.js createsuperuser admin
node manage.js runserver
\`\`\`

Visita \`http://localhost:3000/\`, crea un superusuario, inicia sesión en \`/login\` y gestiona datos desde \`/admin\`.

En desarrollo, el servidor se reinicia automáticamente al cambiar archivos de apps, configuración o runtime. Usa \`node manage.js runserver --no-watch\` o \`NODE_ENV=production node manage.js runserver\` para desactivarlo.

## Configuración

Edita \`${name}/settings.js\` para cambiar el puerto, la base de datos y las opciones de admin/seguridad. Las rutas centrales están en \`${name}/routes.js\`; cambia allí la ruta \`/\` si quieres mostrar otra vista en la página principal. Puedes leer variables de entorno como \`PORT\` y \`SECURE_COOKIES\`. Las apps dentro de \`apps/\` se detectan automáticamente.

Para actualizar el runtime desde GitHub, ejecuta desde la raíz del proyecto:

\`\`\`sh
npx --yes github:jurdin32/node-app-starter upgrade .
\`\`\`

Actualiza \`framework/\` y \`framework.version\` en este archivo. Migra la configuración global a la carpeta \`${name}/\` y conserva una ruta de compatibilidad para proyectos anteriores. No reemplaza tus apps ni \`manage.js\`; ajusta líneas de configuración/reinicio en gestores generados antiguos y crea las carpetas CSS faltantes, sin sobrescribir archivos propios. No modifica la base de datos. Haz backup o commit antes; los archivos del framework pueden ser reemplazados.

## Estructura

- \`apps/<nombre>/views.js\`: funciones que procesan la solicitud y devuelven respuestas.
- \`apps/<nombre>/models.js\`: modelos ORM.
- \`apps/<nombre>/templates/\`: plantillas HTML con variables \`{{ nombre }}\).
- \`${name}/routes.js\`: rutas centrales del proyecto, enlazadas con vistas de las apps.
- \`${name}/settings.js\`: puerto, base de datos, admin y seguridad.
- \`apps/<nombre>/static/css/style.css\`: hoja de estilos estática de la app.
- \`framework/\`: servidor, renderer, ORM y drivers.

El panel incluye login, sesiones, usuarios superuser/staff/normal, grupos, permisos y CRUD de modelos. Usa \`node manage.js createsuperuser <usuario>\` para crear la cuenta inicial.

El único driver listo para usar es SQLite. Los clientes para PostgreSQL, MySQL y MongoDB son \`pg\`, \`mysql2\` y \`mongodb\`, respectivamente; este proyecto no incluye integraciones compatibles y solo instalar el paquete no basta. MongoDB requiere una capa de persistencia documental, ya que el ORM actual usa SQL. Consulta la documentación del framework antes de configurar otro motor. \`migrate\` crea tablas faltantes; todavía no genera alteraciones para cambios de esquema. Configura \`security.secureCookies: true\` al servir detrás de HTTPS.
`,
  };
}

function migrateProjectConfiguration(projectPath, projectName) {
  const projectDirectoryName = path.basename(projectPath);
  const candidateNames = [...new Set([projectName, projectDirectoryName])]
    .filter((name) => typeof name === "string" && name && path.basename(name) === name);
  const existingConfigName = candidateNames.find((name) =>
    fs.existsSync(path.join(projectPath, name, "settings.js")),
  ) || candidateNames.find((name) =>
    fs.existsSync(path.join(projectPath, name, "routes.js")),
  );
  const configDirectoryName = existingConfigName || projectDirectoryName;
  if (!configDirectoryName || configDirectoryName === "." || configDirectoryName === "..") {
    throw new Error("No se pudo determinar el nombre de la carpeta de configuración del proyecto.");
  }
  const projectConfigDir = path.join(projectPath, configDirectoryName);
  const projectSettingsPath = path.join(projectConfigDir, "settings.js");
  const rootSettingsPath = path.join(projectPath, "settings.js");
  const rootSettingsJsonPath = path.join(projectPath, "settings.json");
  fs.mkdirSync(projectConfigDir, { recursive: true });

  if (!fs.existsSync(projectSettingsPath)) {
    if (fs.existsSync(rootSettingsPath)) {
      let settingsSource = fs.readFileSync(rootSettingsPath, "utf8");
      settingsSource = settingsSource.replace(
        /path\.join\(__dirname,\s*(["'])apps\1\)/g,
        'path.join(path.resolve(__dirname, ".."), "apps")',
      );
      if (!/\bprojectConfigDir\s*:/.test(settingsSource)) {
        settingsSource += `
module.exports = (() => {
  const settings = module.exports;
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) {
    throw new TypeError("settings.js debe exportar un objeto para migrarse.");
  }
  return { ...settings, projectConfigDir: __dirname };
})();
`;
      }
      fs.writeFileSync(projectSettingsPath, settingsSource);
    } else if (fs.existsSync(rootSettingsJsonPath)) {
      const settings = JSON.parse(fs.readFileSync(rootSettingsJsonPath, "utf8"));
      if (!settings || typeof settings !== "object" || Array.isArray(settings)) {
        throw new Error("settings.json debe contener un objeto para migrarse.");
      }
      fs.writeFileSync(
        projectSettingsPath,
        `const fs = require("node:fs");
const path = require("node:path");
const projectRoot = path.resolve(__dirname, "..");
const appsDirectory = path.join(projectRoot, "apps");
const installedApps = fs.readdirSync(appsDirectory, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && /^[a-z][a-z0-9_]*$/.test(entry.name))
  .map((entry) => entry.name)
  .sort();
const settings = ${JSON.stringify(settings, null, 2)};

module.exports = {
  ...settings,
  installedApps,
  projectConfigDir: __dirname,
};
`,
      );
    } else {
      throw new Error("No se encontró settings.js ni settings.json para migrar.");
    }
  }

  if (fs.existsSync(rootSettingsPath)) {
    fs.writeFileSync(
      rootSettingsPath,
      `module.exports = require(${JSON.stringify(`./${configDirectoryName}/settings`)});\n`,
    );
  } else if (fs.existsSync(rootSettingsJsonPath)) {
    fs.writeFileSync(
      rootSettingsPath,
      `module.exports = require(${JSON.stringify(`./${configDirectoryName}/settings`)});\n`,
    );
  }

  if (fs.existsSync(rootSettingsJsonPath)) {
    const archivedSettingsPath = path.join(projectConfigDir, "settings.legacy.json");
    if (!fs.existsSync(archivedSettingsPath)) {
      fs.renameSync(rootSettingsJsonPath, archivedSettingsPath);
    }
  }

  const managePath = path.join(projectPath, "manage.js");
  if (fs.existsSync(managePath)) {
    const originalManageSource = fs.readFileSync(managePath, "utf8");
    let manageSource = originalManageSource;
    manageSource = manageSource.replace(
      /const settings = require\((["'])\.\/settings\.json\1\);/,
      `const settings = require(${JSON.stringify(`./${configDirectoryName}/settings`)});`,
    );
    manageSource = manageSource
      .replace(/^\s*settings\.installedApps\.push\(name\);\s*$/m, "")
      .replace(/^\s*fs\.writeFileSync\(path\.join\(__dirname,\s*["']settings\.json["']\),.*\);\s*$/m, "");
    if (manageSource !== originalManageSource) {
      fs.writeFileSync(managePath, manageSource);
    }
  }

  const projectRoutesPath = path.join(projectConfigDir, "routes.js");
  if (!fs.existsSync(projectRoutesPath)) {
    const appsDirectory = path.join(projectPath, "apps");
    const appNames = fs.existsSync(appsDirectory)
      ? fs.readdirSync(appsDirectory, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && /^[a-z][a-z0-9_]*$/.test(entry.name))
        .map((entry) => entry.name)
        .sort()
      : [];
    const viewEntries = appNames
      .filter((appName) => fs.existsSync(path.join(appsDirectory, appName, "views.js")))
      .map((appName) =>
        `  [${JSON.stringify(appName)}, require("../apps/${appName}/views")],`,
      );
    const routeSets = appNames
      .filter((appName) => fs.existsSync(path.join(appsDirectory, appName, "routes.js")))
      .map((appName) =>
        `  { app: ${JSON.stringify(appName)}, routes: require("../apps/${appName}/routes") },`,
      );
    const source = `const appViews = new Map([
${viewEntries.join("\n")}
  // APP_VIEWS
]);

const legacyRouteSets = [
${routeSets.join("\n")}
  // APP_ROUTE_SETS
];
const legacyRoutes = legacyRouteSets.flatMap(({ app, routes }) =>
  routes.map((route) => ({ ...route, app: route.app || app })),
);

module.exports = [
  // APP_ROUTES
  ...legacyRoutes,
];
`;
    fs.writeFileSync(projectRoutesPath, source);
  }

  const projectRoutesSource = fs.readFileSync(projectRoutesPath, "utf8");
  if (
    projectRoutesSource.includes("  // APP_ROUTE_SETS") &&
    fs.existsSync(managePath)
  ) {
    let manageSource = fs.readFileSync(managePath, "utf8");
    const appCreatedLog = /^([ \t]*)console\.log\(`App "\$\{name\}" creada\.[^\n]*\);\s*$/m;
    if (
      !manageSource.includes("function registerCentralRouteSet(name)") &&
      !manageSource.includes("function addCentralRoutes(name)") &&
      manageSource.includes("function startApp(name) {") &&
      appCreatedLog.test(manageSource)
    ) {
      const registerFunction = `function registerCentralRouteSet(name) {
  const routesPath = path.join(settings.projectConfigDir, "routes.js");
  const marker = "  // APP_ROUTE_SETS";
  const routesSource = fs.readFileSync(routesPath, "utf8");
  if (!routesSource.includes(marker)) return;
  const entry = \`  { app: \${JSON.stringify(name)}, routes: require("../apps/\${name}/routes") },\\n\`;
  fs.writeFileSync(routesPath, routesSource.replace(marker, \`\${entry}\${marker}\`));
}

`;
      manageSource = manageSource.replace(
        "function startApp(name) {",
        `${registerFunction}function startApp(name) {`,
      );
      manageSource = manageSource.replace(
        appCreatedLog,
        "$1registerCentralRouteSet(name);\n$&",
      );
      fs.writeFileSync(managePath, manageSource);
    }
  }

  if (fs.existsSync(managePath)) {
    let manageSource = fs.readFileSync(managePath, "utf8");
    const oldRunServer = /function runServer\(portArgument\) \{[\s\S]*?\n\}\n\ntry \{/;
    if (
      oldRunServer.test(manageSource) &&
      !manageSource.includes("--watch-path=apps") &&
      manageSource.includes('} else if (command === "runserver") {\n    runServer(args[0]);')
    ) {
      if (!manageSource.includes('require("node:child_process")')) {
        manageSource = manageSource.replace(
          'const fs = require("node:fs");',
          'const fs = require("node:fs");\nconst { spawnSync } = require("node:child_process");',
        );
      }
      const watchedRunServer = `function runServer(portArgument, watch = true) {
  const port = portArgument === undefined ? settings.port : Number(portArgument);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("El puerto debe ser un número entre 1 y 65535.");
  }
  if (watch && process.env.NODE_ENV !== "production") {
    const configWatchPath = path.relative(__dirname, settings.projectConfigDir);
    const result = spawnSync(process.execPath, [
      "--watch",
      "--watch-preserve-output",
      "--watch-path=apps",
      \`--watch-path=\${configWatchPath}\`,
      "--watch-path=framework",
      path.join(__dirname, "manage.js"),
      "__runserver",
      String(port),
    ], { cwd: __dirname, stdio: "inherit" });
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
    return;
  }
  const server = require("./framework/server").createServer(settings, __dirname);
  server.listen(port, () => {
    console.log(\`Node App Starter \${require("./package.json").framework.version} escuchando en http://localhost:\${port}\`);
  });
}

try {`;
      manageSource = manageSource.replace(oldRunServer, watchedRunServer);
      manageSource = manageSource.replace(
        '} else if (command === "runserver") {\n    runServer(args[0]);',
        '} else if (command === "runserver") {\n    runServer(args.find((argument) => argument !== "--no-watch"), !args.includes("--no-watch"));\n  } else if (command === "__runserver") {\n    runServer(args[0], false);',
      );
      fs.writeFileSync(managePath, manageSource);
    }
  }

  if (fs.existsSync(managePath)) {
    let manageSource = fs.readFileSync(managePath, "utf8");
    const oldViewsScaffold =
      /fs\.writeFileSync\(path\.join\(appDirectory, "views\.js"\), `module\.exports = \{\n[\s\S]*?\n\};\n`\);/;
    if (
      oldViewsScaffold.test(manageSource) &&
      !manageSource.includes('require("../../framework/views")')
    ) {
      const generatedViews = [
        'const { render, HttpResponse } = require("../../framework/views");',
        "",
        "module.exports = {",
        "  index(request) {",
        '    return render(request, "index.html", { appName: "${name}" });',
        "  },",
        "  private(request) {",
        '    return render(request, "index.html", { appName: request.user.username });',
        "  },",
        "  privateAction() {",
        '    return new HttpResponse("Acción protegida", {',
        '      contentType: "text/plain; charset=utf-8",',
        "    });",
        "  },",
        "};",
        "",
      ].join("\n");
      const updatedScaffold =
        `fs.writeFileSync(path.join(appDirectory, "views.js"), \`${generatedViews}\`);`;
      manageSource = manageSource.replace(oldViewsScaffold, () => updatedScaffold);
      fs.writeFileSync(managePath, manageSource);
    }
  }

  if (fs.existsSync(managePath)) {
    const originalManageSource = fs.readFileSync(managePath, "utf8");
    let manageSource = originalManageSource;
    const oldTemplateScaffold =
      /fs\.writeFileSync\(path\.join\(appDirectory, "templates", "index\.html"\), `<!doctype html>\n[\s\S]*?\n`\);/;
    const updatedTemplateWriter = `fs.writeFileSync(
    path.join(appDirectory, "templates", "index.html"),
    ${asTemplateLiteral(APP_TEMPLATE.replace("__APP_NAME__", "${name}"))},
  );`;
    const templateWasUpdated =
      oldTemplateScaffold.test(manageSource) && !manageSource.includes("app-card");
    if (templateWasUpdated) {
      manageSource = manageSource.replace(oldTemplateScaffold, () => updatedTemplateWriter);
    }

    const oldStylesheetScaffold =
      /fs\.writeFileSync\(path\.join\(appDirectory, "static", "css", "style\.css"\), `[\s\S]*?`\);/;
    const updatedStylesheetWriter = `fs.writeFileSync(
    path.join(appDirectory, "static", "css", "style.css"),
    ${asTemplateLiteral(APP_STYLESHEET)},
  );`;
    if (
      oldStylesheetScaffold.test(manageSource) &&
      !manageSource.includes(".app-card")
    ) {
      manageSource = manageSource.replace(
        oldStylesheetScaffold,
        () => updatedStylesheetWriter,
      );
    } else if (
      templateWasUpdated &&
      !manageSource.includes('path.join(appDirectory, "static", "css", "style.css")')
    ) {
      manageSource = manageSource.replace(
        updatedTemplateWriter,
        `${updatedTemplateWriter}\n  ${updatedStylesheetWriter}`,
      );
    }

    if (
      templateWasUpdated &&
      !manageSource.includes('fs.mkdirSync(path.join(appDirectory, "static", "css")')
    ) {
      manageSource = manageSource.replace(
        '  fs.mkdirSync(path.join(appDirectory, "templates"), { recursive: true });',
        '  fs.mkdirSync(path.join(appDirectory, "templates"), { recursive: true });\n  fs.mkdirSync(path.join(appDirectory, "static", "css"), { recursive: true });',
      );
    }
    if (manageSource !== originalManageSource) {
      fs.writeFileSync(managePath, manageSource);
    }
  }

  const appsDirectory = path.join(projectPath, "apps");
  if (fs.existsSync(appsDirectory)) {
    for (const entry of fs.readdirSync(appsDirectory, { withFileTypes: true })) {
      if (!entry.isDirectory() || !/^[a-z][a-z0-9_]*$/.test(entry.name)) continue;
      const cssDirectory = path.join(appsDirectory, entry.name, "static", "css");
      fs.mkdirSync(cssDirectory, { recursive: true });
      const stylesheetPath = path.join(cssDirectory, "style.css");
      if (!fs.existsSync(stylesheetPath)) {
        fs.writeFileSync(stylesheetPath, "/* Estilos propios de la aplicación. */\n");
      }
    }
  }

  return projectConfigDir;
}

function upgradeProject(projectDirectory = process.cwd()) {
  const projectPath = path.resolve(projectDirectory);
  const packagePath = path.join(projectPath, "package.json");
  const managePath = path.join(projectPath, "manage.js");
  const frameworkPath = path.join(projectPath, "framework");

  if (!fs.existsSync(managePath) || !fs.existsSync(packagePath)) {
    throw new Error(`"${projectPath}" no parece ser un proyecto Node App Starter.`);
  }
  const projectPackage = JSON.parse(fs.readFileSync(packagePath, "utf8"));
  if (projectPackage.framework?.name !== "Node App Starter") {
    throw new Error(`"${projectPath}" no parece ser un proyecto Node App Starter.`);
  }
  const frameworkInfo = fs.lstatSync(frameworkPath, { throwIfNoEntry: false });
  if (!frameworkInfo?.isDirectory() || frameworkInfo.isSymbolicLink()) {
    throw new Error(`No se encontró el directorio framework/ en "${projectPath}".`);
  }

  const projectConfigDir = migrateProjectConfiguration(projectPath, projectPackage.name);
  fs.cpSync(path.join(__dirname, "runtime"), frameworkPath, {
    recursive: true,
    force: true,
  });
  projectPackage.framework.version = FRAMEWORK_VERSION;
  fs.writeFileSync(packagePath, `${JSON.stringify(projectPackage, null, 2)}\n`);
  return {
    projectPath,
    projectConfigDir,
    version: FRAMEWORK_VERSION,
  };
}

function startProject(name, directory = process.cwd()) {
  validateName(name, "proyecto");
  const projectPath = path.resolve(directory, name);
  if (fs.existsSync(projectPath)) {
    throw new Error(`La ruta "${projectPath}" ya existe.`);
  }
  fs.mkdirSync(projectPath, { recursive: true });
  for (const [filePath, contents] of Object.entries(projectFiles(name))) {
    writeFile(projectPath, filePath, contents);
  }
  fs.cpSync(path.join(__dirname, "runtime"), path.join(projectPath, "framework"), {
    recursive: true,
  });
  return projectPath;
}

module.exports = { FRAMEWORK_VERSION, startProject, upgradeProject, validateName };
