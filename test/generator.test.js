const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");
const net = require("node:net");
const test = require("node:test");
const { FRAMEWORK_VERSION, startProject, upgradeProject } = require("../lib/generator");
const { AuthService } = require("../lib/runtime/auth");
const { createDatabase } = require("../lib/runtime/database");
const { loadModels } = require("../lib/runtime/orm");

function cookiesFrom(response) {
  const entries = response.headers.getSetCookie?.() || [response.headers.get("set-cookie")];
  return entries.filter(Boolean).map((cookie) => cookie.split(";")[0]).join("; ");
}

function cookieValue(cookieHeader, name) {
  const cookie = cookieHeader.split("; ").find((entry) => entry.startsWith(`${name}=`));
  return cookie?.slice(name.length + 1);
}

function sleep(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function unusedPort() {
  const listener = net.createServer();
  await new Promise((resolve) => listener.listen(0, "127.0.0.1", resolve));
  const { port } = listener.address();
  await new Promise((resolve) => listener.close(resolve));
  return port;
}

test("CLI help documents the GitHub invocation", () => {
  const result = spawnSync(
    process.execPath,
    [path.join(__dirname, "../index.js"), "--help"],
    { encoding: "utf8" },
  );
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /npx --yes github:jurdin32\/node-app-starter startproject <nombre>/);
  assert.match(result.stdout, /npx --yes github:jurdin32\/node-app-starter upgrade \[ruta-proyecto\]/);
});

test("upgrade actualiza el runtime y conserva archivos de la aplicación", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "node-app-starter-upgrade-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const projectPath = startProject("sitio", directory);
  const customRoutePath = path.join(projectPath, "apps/welcome/routes.js");
  const managePath = path.join(projectPath, "manage.js");
  const packagePath = path.join(projectPath, "package.json");
  const runtimeTemplatePath = path.join(projectPath, "framework/templates.js");
  const expectedTemplate = fs.readFileSync(
    path.join(__dirname, "../lib/runtime/templates.js"),
    "utf8",
  );
  const customRoute = "module.exports = []; // custom route\n";
  fs.writeFileSync(runtimeTemplatePath, "stale runtime");
  fs.writeFileSync(customRoutePath, customRoute);
  const manageBeforeUpgrade = fs.readFileSync(managePath, "utf8");

  const result = spawnSync(
    process.execPath,
    [path.join(__dirname, "../index.js"), "upgrade", projectPath],
    { encoding: "utf8" },
  );

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Framework actualizado a/);
  assert.equal(fs.readFileSync(runtimeTemplatePath, "utf8"), expectedTemplate);
  assert.equal(fs.readFileSync(customRoutePath, "utf8"), customRoute);
  assert.equal(fs.readFileSync(managePath, "utf8"), manageBeforeUpgrade);
  assert.equal(
    JSON.parse(fs.readFileSync(packagePath, "utf8")).framework.version,
    FRAMEWORK_VERSION,
  );
});

test("upgrade simplifica el scaffold de vistas antiguo sin modificar vistas existentes", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "node-app-starter-views-upgrade-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const projectPath = startProject("legacyviews", directory);
  const managePath = path.join(projectPath, "manage.js");
  let manageSource = fs.readFileSync(managePath, "utf8");
  const currentScaffold =
    /  fs\.writeFileSync\(path\.join\(appDirectory, "views\.js"\), `const \{ render, HttpResponse \}[\s\S]*?\n`\);/;
  assert.match(manageSource, currentScaffold);

  const oldScaffold = [
    '  fs.writeFileSync(path.join(appDirectory, "views.js"), `module.exports = {',
    "  index(_request, response, { render }) {",
    '    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });',
    '    response.end(render("index.html", { appName: "${name}" }));',
    "  },",
    "  private(_request, response, { currentUser, render }) {",
    '    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });',
    '    response.end(render("index.html", { appName: currentUser.username }));',
    "  },",
    "  privateAction(_request, response) {",
    '    response.writeHead(200, { "content-type": "text/plain; charset=utf-8" });',
    '    response.end("Acción protegida");',
    "  },",
    "};",
    "`);",
  ].join("\n");
  manageSource = manageSource.replace(currentScaffold, oldScaffold);

  const currentTemplateWriter =
    /  fs\.writeFileSync\(\n    path\.join\(appDirectory, "templates", "index\.html"\),\n    `<!doctype html>\n[\s\S]*?\n`,\n  \);/;
  assert.match(manageSource, currentTemplateWriter);
  const oldTemplateScaffold = [
    '  fs.writeFileSync(path.join(appDirectory, "templates", "index.html"), `<!doctype html>',
    '<html lang="es">',
    '  <meta charset="utf-8">',
    '  <title>{{ appName }}</title>',
    '  <link rel="stylesheet" href="/static/${name}/css/style.css">',
    '  <h1>App {{ appName }}</h1>',
    '  <p>Define las URLs globales en la carpeta del proyecto; aquí viven las vistas, modelos y templates de esta app.</p>',
    "</html>",
    "`);",
  ].join("\n");
  manageSource = manageSource.replace(currentTemplateWriter, () => oldTemplateScaffold);

  const currentStylesheetWriter =
    /  fs\.writeFileSync\(\n    path\.join\(appDirectory, "static", "css", "style\.css"\),\n    `:root \{\n[\s\S]*?\n`,\n  \);/;
  assert.match(manageSource, currentStylesheetWriter);
  const oldStylesheetScaffold = [
    '  fs.writeFileSync(path.join(appDirectory, "static", "css", "style.css"), `body {',
    "  font-family: system-ui, sans-serif;",
    "}",
    "`);",
  ].join("\n");
  manageSource = manageSource.replace(
    currentStylesheetWriter,
    () => oldStylesheetScaffold,
  );
  fs.writeFileSync(managePath, manageSource);
  const existingViewPath = path.join(projectPath, "apps/welcome/views.js");
  const existingTemplatePath = path.join(projectPath, "apps/welcome/templates/index.html");
  const existingStylesheetPath = path.join(projectPath, "apps/welcome/static/css/style.css");
  fs.writeFileSync(existingViewPath, "module.exports = { custom: true };\n");
  fs.writeFileSync(existingTemplatePath, "<h1>Mi template</h1>\n");
  fs.writeFileSync(existingStylesheetPath, "body { color: rebeccapurple; }\n");

  upgradeProject(projectPath);

  const upgradedManager = fs.readFileSync(managePath, "utf8");
  assert.ok(upgradedManager.includes('require("../../framework/views")'));
  assert.equal(fs.readFileSync(existingViewPath, "utf8"), "module.exports = { custom: true };\n");
  assert.equal(fs.readFileSync(existingTemplatePath, "utf8"), "<h1>Mi template</h1>\n");
  assert.equal(
    fs.readFileSync(existingStylesheetPath, "utf8"),
    "body { color: rebeccapurple; }\n",
  );
  const createApp = spawnSync(process.execPath, ["manage.js", "startapp", "nueva"], {
    cwd: projectPath,
    encoding: "utf8",
  });
  assert.equal(createApp.status, 0, createApp.stderr);
  const newViews = fs.readFileSync(path.join(projectPath, "apps/nueva/views.js"), "utf8");
  assert.match(newViews, /index\(request\)/);
  assert.match(newViews, /render\(request, "index\.html"/);
  assert.doesNotMatch(newViews, /response\.writeHead/);
  const newTemplate = fs.readFileSync(
    path.join(projectPath, "apps/nueva/templates/index.html"),
    "utf8",
  );
  const newStylesheet = fs.readFileSync(
    path.join(projectPath, "apps/nueva/static/css/style.css"),
    "utf8",
  );
  assert.match(newTemplate, /class="app-card"/);
  assert.match(newTemplate, /\/static\/nueva\/css\/style\.css/);
  assert.match(newStylesheet, /\.app-card\s*\{/);
  assert.match(newStylesheet, /\.app-tip\s*\{/);
});

test("upgrade migra la configuración y conserva rutas existentes", async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "node-app-starter-migrate-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const projectPath = startProject("legacy", directory);
  const projectConfigDir = path.join(projectPath, "legacy");
  fs.rmSync(projectConfigDir, { recursive: true, force: true });

  const settingsPath = path.join(projectPath, "settings.js");
  const legacySettings = `const fs = require("node:fs");
const path = require("node:path");
const appsDirectory = path.join(__dirname, "apps");
const installedApps = fs.readdirSync(appsDirectory, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);
module.exports = {
  port: 3000,
  installedApps,
  database: { driver: "sqlite", path: "data/application.sqlite" },
  admin: { enabled: true },
  security: { secureCookies: false },
};
`;
  fs.writeFileSync(settingsPath, legacySettings);
  fs.writeFileSync(
    path.join(projectPath, "manage.js"),
    fs.readFileSync(path.join(projectPath, "manage.js"), "utf8")
      .replace('require("./legacy/settings")', 'require("./settings")'),
  );
  fs.mkdirSync(path.join(projectPath, "apps/welcome"), { recursive: true });
  fs.writeFileSync(
    path.join(projectPath, "apps/welcome/routes.js"),
    `module.exports = [{
  method: "GET",
  path: "/",
  handler(_request, response) {
    response.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
    response.end("Legacy welcome");
  },
}];\n`,
  );
  fs.mkdirSync(path.join(projectPath, "apps/blog/templates"), { recursive: true });
  fs.writeFileSync(
    path.join(projectPath, "apps/blog/views.js"),
    `module.exports = {
  index(_request, response, { render }) {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(render("index.html", { title: "Blog home" }));
  },
};\n`,
  );
  fs.writeFileSync(
    path.join(projectPath, "apps/blog/templates/index.html"),
    "<h1>{{ title }}</h1>\n",
  );
  fs.mkdirSync(path.join(projectPath, "apps/blog/static/css"), { recursive: true });
  fs.writeFileSync(
    path.join(projectPath, "apps/blog/static/css/custom.css"),
    "h1 { color: rebeccapurple; }\n",
  );
  fs.writeFileSync(
    path.join(projectPath, "apps/blog/routes.js"),
    `const views = require("./views");
module.exports = [{
  method: "GET",
  path: "/blog",
  handler: views.index,
}];\n`,
  );
  fs.writeFileSync(path.join(projectPath, "data-marker"), "keep");

  upgradeProject(projectPath);

  const migratedSettingsPath = path.join(projectConfigDir, "settings.js");
  const migratedRoutesPath = path.join(projectConfigDir, "routes.js");
  assert.ok(fs.existsSync(migratedSettingsPath));
  assert.ok(fs.existsSync(migratedRoutesPath));
  assert.equal(
    fs.readFileSync(settingsPath, "utf8"),
    'module.exports = require("./legacy/settings");\n',
  );
  assert.equal(fs.readFileSync(path.join(projectPath, "data-marker"), "utf8"), "keep");
  assert.match(fs.readFileSync(migratedRoutesPath, "utf8"), /apps\/blog\/routes/);
  assert.equal(
    fs.readFileSync(path.join(projectPath, "apps/blog/routes.js"), "utf8").includes("path: \"/blog\""),
    true,
  );
  assert.ok(fs.existsSync(path.join(projectPath, "apps/blog/static/css/style.css")));
  assert.equal(
    fs.readFileSync(path.join(projectPath, "apps/blog/static/css/custom.css"), "utf8"),
    "h1 { color: rebeccapurple; }\n",
  );

  const managedCheck = spawnSync(process.execPath, ["manage.js", "check"], {
    cwd: projectPath,
    encoding: "utf8",
  });
  assert.equal(managedCheck.status, 0, managedCheck.stderr);

  let routesSource = fs.readFileSync(migratedRoutesPath, "utf8");
  routesSource = routesSource.replace(
    "  // APP_ROUTES",
    `  {
    method: "GET",
    path: "/",
    app: "blog",
    handler: appViews.get("blog").index,
  },
  // APP_ROUTES`,
  );
  fs.writeFileSync(migratedRoutesPath, routesSource);
  const settings = require(migratedSettingsPath);
  const { createServer } = require("../lib/runtime/server");
  const server = createServer(settings, projectPath);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const response = await fetch(`http://127.0.0.1:${server.address().port}/`);
  assert.equal(response.status, 200);
  assert.match(await response.text(), /Blog home/);
});

test("upgrade convierte settings.json y conserva una copia histórica", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "node-app-starter-settings-json-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const projectPath = startProject("legacyjson", directory);
  const projectConfigDir = path.join(projectPath, "legacyjson");
  fs.rmSync(projectConfigDir, { recursive: true, force: true });
  const oldSettings = {
    port: 4321,
    installedApps: ["welcome"],
    database: { driver: "sqlite", path: "data/legacy.sqlite" },
    admin: { enabled: true },
    security: { secureCookies: false },
  };
  fs.writeFileSync(
    path.join(projectPath, "settings.json"),
    `${JSON.stringify(oldSettings, null, 2)}\n`,
  );
  fs.writeFileSync(
    path.join(projectPath, "manage.js"),
    `const fs = require("node:fs");
const path = require("node:path");
const settings = require("./settings.json");
    const [command, ...args] = process.argv.slice(2);
    const name = args[0];
function startApp(name) {
  const appDirectory = path.join(__dirname, "apps", name);
  fs.mkdirSync(appDirectory, { recursive: true });
  fs.writeFileSync(path.join(appDirectory, "routes.js"), "module.exports = [];");
  settings.installedApps.push(name);
  fs.writeFileSync(path.join(__dirname, "settings.json"), JSON.stringify(settings));
  console.log(\`App "\${name}" creada. Ejecuta los comandos habituales.\`);
}
if (command === "startapp") startApp(name);
function runServer(portArgument) {
  const port = portArgument === undefined ? settings.port : Number(portArgument);
  const server = require("./framework/server").createServer(settings, __dirname);
  server.listen(port, () => console.log("escuchando"));
}

try {
  if (command === "startapp") {
    startApp(name);
  } else if (command === "runserver") {
    runServer(args[0]);
  }
} catch (error) {
  process.exitCode = 1;
}
`,
  );

  upgradeProject(projectPath);

  const migratedSettingsPath = path.join(projectConfigDir, "settings.js");
  const settings = require(migratedSettingsPath);
  assert.equal(settings.port, 4321);
  assert.deepEqual(settings.installedApps, ["welcome"]);
  assert.equal(settings.projectConfigDir, fs.realpathSync(projectConfigDir));
  assert.deepEqual(
    JSON.parse(fs.readFileSync(path.join(projectConfigDir, "settings.legacy.json"), "utf8")),
    oldSettings,
  );
  assert.equal(fs.existsSync(path.join(projectPath, "settings.json")), false);
  const migratedManager = fs.readFileSync(path.join(projectPath, "manage.js"), "utf8");
  assert.match(migratedManager, /legacyjson\/settings/);
  assert.doesNotMatch(migratedManager, /settings\.installedApps\.push/);
  assert.doesNotMatch(migratedManager, /settings\.json/);
  assert.match(migratedManager, /--watch-path=apps/);
  assert.match(migratedManager, /__runserver/);
  assert.equal(
    fs.readFileSync(path.join(projectPath, "settings.js"), "utf8"),
    'module.exports = require("./legacyjson/settings");\n',
  );
  const createApp = spawnSync(process.execPath, ["manage.js", "startapp", "nueva"], {
    cwd: projectPath,
    encoding: "utf8",
  });
  assert.equal(createApp.status, 0, createApp.stderr);
  assert.ok(fs.existsSync(path.join(projectPath, "apps/nueva/routes.js")));
  assert.match(fs.readFileSync(migratedSettingsPath.replace("settings.js", "routes.js"), "utf8"), /apps\/nueva\/routes/);
  delete require.cache[require.resolve(migratedSettingsPath)];
  const settingsAfterStartapp = require(path.join(projectConfigDir, "settings.js"));
  assert.ok(settingsAfterStartapp.installedApps.includes("nueva"));
});

test("runserver reinicia el proceso cuando cambia el código de una app", async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "node-app-starter-watch-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const projectPath = startProject("watched", directory);
  const migrate = spawnSync(process.execPath, ["manage.js", "migrate"], {
    cwd: projectPath,
    encoding: "utf8",
  });
  assert.equal(migrate.status, 0, migrate.stderr);

  const port = await unusedPort();
  const serverProcess = spawn(
    process.execPath,
    ["manage.js", "runserver", String(port)],
    {
      cwd: projectPath,
      detached: process.platform !== "win32",
      env: { ...process.env, NODE_ENV: "development" },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let output = "";
  serverProcess.stdout.setEncoding("utf8").on("data", (chunk) => {
    output += chunk;
  });
  serverProcess.stderr.setEncoding("utf8").on("data", (chunk) => {
    output += chunk;
  });
  t.after(async () => {
    if (serverProcess.exitCode !== null) return;
    try {
      if (process.platform !== "win32") process.kill(-serverProcess.pid, "SIGTERM");
      else serverProcess.kill("SIGTERM");
    } catch (error) {
      if (error.code !== "ESRCH") throw error;
    }
    await Promise.race([
      new Promise((resolve) => serverProcess.once("exit", resolve)),
      sleep(3000),
    ]);
  });

  const waitForResponseAt = async (url, pattern) => {
    const deadline = Date.now() + 12000;
    while (Date.now() < deadline) {
      if (serverProcess.exitCode !== null) {
        assert.fail(`runserver terminó antes de tiempo:\n${output}`);
      }
      try {
        const response = await fetch(url);
        const body = await response.text();
        if (response.status === 200 && pattern.test(body)) return body;
      } catch {
        await sleep(100);
      }
      await sleep(100);
    }
    assert.fail(`No se recibió la respuesta esperada.\n${output}`);
  };

  const baseUrl = `http://127.0.0.1:${port}`;
  await waitForResponseAt(`${baseUrl}/`, /Node App Starter/);
  const createApp = spawnSync(process.execPath, ["manage.js", "startapp", "saludo"], {
    cwd: projectPath,
    encoding: "utf8",
  });
  assert.equal(createApp.status, 0, createApp.stderr);
  assert.match(createApp.stdout, /reinicia automáticamente/i);
  assert.match(await waitForResponseAt(`${baseUrl}/saludo`, /App saludo/), /App saludo/);
  const viewPath = path.join(projectPath, "apps/saludo/views.js");
  fs.writeFileSync(
    viewPath,
    fs.readFileSync(viewPath, "utf8").replace('appName: "saludo"', 'appName: "Actualizado"'),
  );
  assert.match(
    await waitForResponseAt(`${baseUrl}/saludo`, /App Actualizado/),
    /App Actualizado/,
  );
  assert.ok((output.match(/escuchando en http:\/\/localhost:/g) || []).length >= 2, output);

  const stylesheetPath = path.join(projectPath, "apps/saludo/static/css/style.css");
  fs.writeFileSync(
    stylesheetPath,
    fs.readFileSync(stylesheetPath, "utf8").replace("system-ui", "serif"),
  );
  const restartDeadline = Date.now() + 12000;
  let stylesheetUpdated = false;
  while (Date.now() < restartDeadline) {
    try {
      const stylesheetResponse = await fetch(
        `${baseUrl}/static/saludo/css/style.css`,
      );
      const stylesheet = await stylesheetResponse.text();
      const restartCount = (output.match(/escuchando en http:\/\/localhost:/g) || []).length;
      stylesheetUpdated = stylesheet.includes("ui-sans-serif, serif");
      if (stylesheetUpdated && restartCount >= 3) break;
    } catch (error) {
      if (error.cause?.code !== "ECONNREFUSED") throw error;
    }
    await sleep(100);
  }
  assert.equal(stylesheetUpdated, true);
  assert.ok((output.match(/escuchando en http:\/\/localhost:/g) || []).length >= 3, output);
});

async function login(baseUrl, username, password) {
  const formPage = await fetch(`${baseUrl}/login`, { redirect: "manual" });
  const anonymousCookies = cookiesFrom(formPage);
  const csrf = cookieValue(anonymousCookies, "nodeapp_csrf");
  assert.ok(csrf);
  const result = await fetch(`${baseUrl}/login`, {
    method: "POST",
    redirect: "manual",
    headers: {
      cookie: anonymousCookies,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ username, password, _csrf: csrf }),
  });
  return { response: result, cookies: cookiesFrom(result) };
}

test("AuthService agrega nombres opcionales y conserva usuarios existentes", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "node-app-starter-user-names-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const database = createDatabase(
    { driver: "sqlite", path: "data/users.sqlite" },
    directory,
  );
  t.after(() => database.close());
  database.exec(`
    CREATE TABLE _framework_users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      is_staff INTEGER NOT NULL DEFAULT 0,
      is_superuser INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
  `);
  database.run(
    `INSERT INTO _framework_users
      (username, email, password_hash, is_active, is_staff, is_superuser, created_at)
     VALUES (?, ?, ?, 1, 0, 0, ?)`,
    "existing",
    "",
    "legacy-password-hash",
    new Date().toISOString(),
  );

  const auth = new AuthService(database);
  const existingUser = auth.getUserById(1);
  assert.equal(existingUser.first_name, "");
  assert.equal(existingUser.last_name, "");
  const namedUser = auth.createUser({
    username: "named",
    password: "a-valid-password",
    first_name: "Ada",
    last_name: "Lovelace",
  });
  assert.equal(namedUser.first_name, "Ada");
  assert.equal(namedUser.last_name, "Lovelace");
  assert.equal(namedUser.email, "");
  assert.equal(Object.hasOwn(namedUser, "password_hash"), false);
  assert.throws(
    () => auth.createUser({
      username: "invalidname",
      password: "a-valid-password",
      first_name: "x".repeat(151),
    }),
    /first_name.*150/,
  );
});

test("startproject genera un proyecto que sirve la ruta de una app", async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "node-app-starter-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));

  const createProject = spawnSync(
    process.execPath,
    [path.join(__dirname, "../index.js"), "startproject", "sitio"],
    { cwd: directory, encoding: "utf8" },
  );
  assert.equal(createProject.status, 0, createProject.stderr);
  const projectPath = path.join(directory, "sitio");
  const createApp = spawnSync(
    process.execPath,
    ["manage.js", "startapp", "saludo"],
    { cwd: projectPath, encoding: "utf8" },
  );

  assert.equal(createApp.status, 0, createApp.stderr);
  assert.match(createApp.stdout, /reinicia automáticamente/i);
  assert.ok(fs.existsSync(path.join(projectPath, "sitio", "settings.js")));
  assert.ok(fs.existsSync(path.join(projectPath, "sitio", "routes.js")));
  assert.equal(fs.existsSync(path.join(projectPath, "settings.js")), false);
  assert.equal(fs.existsSync(path.join(projectPath, "apps/saludo/routes.js")), false);
  assert.ok(fs.existsSync(path.join(projectPath, "apps/saludo/static/css/style.css")));
  const generatedView = fs.readFileSync(
    path.join(projectPath, "apps/saludo/templates/index.html"),
    "utf8",
  );
  assert.match(generatedView, /\/static\/saludo\/css\/style\.css/);
  assert.match(generatedView, /class="app-card"/);
  assert.match(generatedView, /class="app-tip"/);
  const generatedStylesheet = fs.readFileSync(
    path.join(projectPath, "apps/saludo/static/css/style.css"),
    "utf8",
  );
  assert.match(generatedStylesheet, /\.app-card\s*\{/);
  assert.match(generatedStylesheet, /\.app-tip\s*\{/);
  const migrate = spawnSync(process.execPath, ["manage.js", "migrate"], {
    cwd: projectPath,
    encoding: "utf8",
  });
  assert.equal(migrate.status, 0, migrate.stderr);
  const settings = require(path.join(projectPath, "sitio", "settings.js"));
  const database = createDatabase(settings.database, projectPath);
  const auth = new AuthService(database, settings);
  auth.registerModelPermissions(
    loadModels(projectPath, settings.installedApps, database),
  );
  const superuser = auth.createSuperuser({
    username: "admin",
    password: "correct-horse-battery",
    first_name: "Ada",
    last_name: "Lovelace",
    email: "ada@example.com",
  });
  assert.equal(superuser.first_name, "Ada");
  assert.equal(superuser.last_name, "Lovelace");
  const shortSuperuser = auth.createSuperuser({
    username: "short",
    password: "abc",
  });
  assert.equal(shortSuperuser.username, "short");
  assert.equal(shortSuperuser.first_name, "");
  assert.equal(shortSuperuser.last_name, "");
  assert.throws(
    () => auth.createSuperuser({ username: "too-short", password: "ab" }),
    /entre 3 y 1024/,
  );
  assert.throws(
    () => auth.createUser({ username: "normal", password: "abc" }),
    /entre 12 y 1024/,
  );
  const staff = auth.createUser({
    username: "editor",
    password: "staff-password-123",
    isStaff: true,
  });
  const regular = auth.createUser({
    username: "reader",
    password: "reader-password-123",
    first_name: "Grace",
    last_name: "Hopper",
  });
  const groupId = auth.createGroup("Editores");
  const viewPermission = auth.listPermissions().find(
    (permission) => permission.codename === "saludo.item.view",
  );
  const userViewPermission = auth.listPermissions().find(
    (permission) => permission.codename === "auth.user.view",
  );
  assert.ok(userViewPermission);
  auth.setGroupPermissions(groupId, [viewPermission.id]);
  auth.setUserGroups(staff.id, [groupId]);
  auth.setUserPermissions(regular.id, [userViewPermission.id]);
  assert.equal(auth.hasPermission(staff, "saludo.item.view"), true);
  assert.equal(auth.hasPermission(staff, "auth.user.view"), false);
  assert.equal(auth.hasPermission(regular, "auth.user.view"), true);
  assert.notEqual(
    database.get("SELECT password_hash FROM _framework_users WHERE username = ?", "admin").password_hash,
    "correct-horse-battery",
  );
  database.close();
  assert.deepEqual(
    settings.installedApps,
    ["saludo", "welcome"],
  );

  const projectRoutesPath = path.join(projectPath, "sitio", "routes.js");
  let projectRoutes = fs.readFileSync(projectRoutesPath, "utf8");
  projectRoutes = projectRoutes.replace(
    "const appViews = new Map([",
    'const { redirect, render } = require("../framework/views");\n\nconst appViews = new Map([',
  );
  projectRoutes = projectRoutes.replace(
    "  // APP_ROUTES",
    `  {
    method: "GET",
    path: "/usuarios",
    app: "saludo",
    loginRequired: true,
    permission: "auth.user.view",
    handler(request) {
      return render(request, "users.html", { users: request.User.all() });
    },
  },
  {
    method: "GET",
    path: "/redirect-test",
    handler() {
      return redirect("/login");
    },
  },
  // APP_ROUTES`,
  );
  fs.writeFileSync(projectRoutesPath, projectRoutes);
  fs.writeFileSync(
    path.join(projectPath, "apps/saludo/templates/users.html"),
    "<ul>{% for user in users %}<li>{{ user.username }}|{{ user.first_name }}|{{ user.last_name }}</li>{% endfor %}</ul>\n",
  );

  const { createServer } = require(path.join(projectPath, "src/server.js"));
  const server = createServer(settings);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const anonymousAdmin = await fetch(`${baseUrl}/admin`, { redirect: "manual" });
  assert.equal(anonymousAdmin.status, 303);
  assert.equal(anonymousAdmin.headers.get("location"), "/login");
  const anonymousPrivateRoute = await fetch(`${baseUrl}/saludo/private`, {
    redirect: "manual",
  });
  assert.equal(anonymousPrivateRoute.status, 303);
  const anonymousUsers = await fetch(`${baseUrl}/usuarios`, { redirect: "manual" });
  assert.equal(anonymousUsers.status, 303);

  const response = await fetch(`${baseUrl}/saludo`);
  assert.equal(response.status, 200);
  assert.match(await response.text(), /App saludo/);
  const stylesheet = await fetch(`${baseUrl}/static/saludo/css/style.css`);
  assert.equal(stylesheet.status, 200);
  assert.match(stylesheet.headers.get("content-type"), /text\/css/);
  assert.match(await stylesheet.text(), /\.app-card\s*\{/);
  const missingStatic = await fetch(`${baseUrl}/static/saludo/css/missing.css`);
  assert.equal(missingStatic.status, 404);

  const welcome = await fetch(`${baseUrl}/`);
  assert.equal(welcome.status, 200);
  const welcomeMarkup = await welcome.text();
  assert.match(welcomeMarkup, /Framework v0\.3\.3/);
  assert.match(welcomeMarkup, /--blue:#5390CA/);
  assert.match(welcomeMarkup, /\.hero\{display:grid;width:100%/);
  assert.match(welcomeMarkup, /\.content\{width:100%/);
  assert.match(welcomeMarkup, /href="\/saludo"/);
  assert.doesNotMatch(welcomeMarkup, /href="\/saludo\/private"/);

  const adminLogin = await login(baseUrl, "admin", "correct-horse-battery");
  assert.equal(adminLogin.response.status, 303);
  assert.equal(adminLogin.response.headers.get("location"), "/admin");
  const privatePage = await fetch(`${baseUrl}/saludo/private`, {
    headers: { cookie: adminLogin.cookies },
  });
  assert.equal(privatePage.status, 200);
  assert.match(await privatePage.text(), /App admin/);
  const privateAction = await fetch(`${baseUrl}/saludo/private`, {
    method: "POST",
    headers: {
      cookie: adminLogin.cookies,
      "x-csrf-token": cookieValue(adminLogin.cookies, "nodeapp_csrf"),
    },
  });
  assert.equal(privateAction.status, 200);
  assert.equal(await privateAction.text(), "Acción protegida");
  const staffPermissionCheckLogin = await login(baseUrl, "editor", "staff-password-123");
  const staffUsers = await fetch(`${baseUrl}/usuarios`, {
    headers: { cookie: staffPermissionCheckLogin.cookies },
  });
  assert.equal(staffUsers.status, 403);
  const readerLogin = await login(baseUrl, "reader", "reader-password-123");
  const permittedUsers = await fetch(`${baseUrl}/usuarios`, {
    headers: { cookie: readerLogin.cookies },
  });
  assert.equal(permittedUsers.status, 200);
  const userList = await permittedUsers.text();
  assert.match(userList, /<li>admin\|Ada\|Lovelace<\/li>/);
  assert.match(userList, /<li>reader\|Grace\|Hopper<\/li>/);
  const redirected = await fetch(`${baseUrl}/redirect-test`, { redirect: "manual" });
  assert.equal(redirected.status, 302);
  assert.equal(redirected.headers.get("location"), "/login");
  const admin = await fetch(`${baseUrl}/admin`, {
    headers: { cookie: adminLogin.cookies },
  });
  assert.equal(admin.status, 200);
  assert.match(await admin.text(), /Administración/);

  const adminCsrf = cookieValue(adminLogin.cookies, "nodeapp_csrf");
  const created = await fetch(`${baseUrl}/admin/saludo/item/new`, {
    method: "POST",
    redirect: "manual",
    headers: {
      cookie: adminLogin.cookies,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ _csrf: adminCsrf, name: "Sample item" }),
  });
  assert.equal(created.status, 303);
  const modelList = await fetch(`${baseUrl}/admin/saludo/item`, {
    headers: { cookie: adminLogin.cookies },
  });
  assert.match(await modelList.text(), /Sample item/);
  const itemId = server.database.get("SELECT id FROM saludo_items").id;
  const edited = await fetch(`${baseUrl}/admin/saludo/item/${itemId}/change`, {
    method: "POST",
    redirect: "manual",
    headers: {
      cookie: adminLogin.cookies,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ _csrf: adminCsrf, name: "Renamed item" }),
  });
  assert.equal(edited.status, 303);
  const renamedList = await fetch(`${baseUrl}/admin/saludo/item`, {
    headers: { cookie: adminLogin.cookies },
  });
  assert.match(await renamedList.text(), /Renamed item/);
  const deleted = await fetch(`${baseUrl}/admin/saludo/item/${itemId}/delete`, {
    method: "POST",
    redirect: "manual",
    headers: {
      cookie: adminLogin.cookies,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ _csrf: adminCsrf }),
  });
  assert.equal(deleted.status, 303);
  const emptyList = await fetch(`${baseUrl}/admin/saludo/item`, {
    headers: { cookie: adminLogin.cookies },
  });
  assert.doesNotMatch(await emptyList.text(), /Renamed item/);
  const usersPage = await fetch(`${baseUrl}/admin/users`, {
    headers: { cookie: adminLogin.cookies },
  });
  assert.equal(usersPage.status, 200);
  const userFormPage = await fetch(`${baseUrl}/admin/users/new`, {
    headers: { cookie: adminLogin.cookies },
  });
  const userFormMarkup = await userFormPage.text();
  assert.match(userFormMarkup, /name="first_name" maxlength="150"/);
  assert.match(userFormMarkup, /name="last_name" maxlength="150"/);
  assert.match(userFormMarkup, /name="email" type="email"/);
  const createdUser = await fetch(`${baseUrl}/admin/users/new`, {
    method: "POST",
    redirect: "manual",
    headers: {
      cookie: adminLogin.cookies,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      _csrf: adminCsrf,
      username: "formuser",
      password: "form-password-123",
      first_name: "Alan",
      last_name: "Turing",
      email: "",
    }),
  });
  assert.equal(createdUser.status, 303);
  const storedUser = server.database.get(
    "SELECT first_name, last_name, email FROM _framework_users WHERE username = ?",
    "formuser",
  );
  assert.deepEqual(
    { ...storedUser },
    { first_name: "Alan", last_name: "Turing", email: "" },
  );
  const groupsPage = await fetch(`${baseUrl}/admin/groups`, {
    headers: { cookie: adminLogin.cookies },
  });
  assert.equal(groupsPage.status, 200);
  const createGroup = await fetch(`${baseUrl}/admin/groups`, {
    method: "POST",
    redirect: "manual",
    headers: {
      cookie: adminLogin.cookies,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ _csrf: adminCsrf, name: "Revisores" }),
  });
  assert.equal(createGroup.status, 303);
  const newGroupId = server.database.get(
    "SELECT id FROM _framework_groups WHERE name = ?",
    "Revisores",
  ).id;
  const permissionId = server.database.get(
    "SELECT id FROM _framework_permissions WHERE codename = ?",
    "saludo.item.view",
  ).id;
  const setGroupPermission = await fetch(`${baseUrl}/admin/groups/${newGroupId}`, {
    method: "POST",
    redirect: "manual",
    headers: {
      cookie: adminLogin.cookies,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      _csrf: adminCsrf,
      permissions: String(permissionId),
    }),
  });
  assert.equal(setGroupPermission.status, 303);

  const staffLogin = await login(baseUrl, "editor", "staff-password-123");
  assert.equal(staffLogin.response.status, 303);
  const protectedPage = await fetch(`${baseUrl}/saludo/private`, {
    headers: { cookie: staffLogin.cookies },
  });
  assert.equal(protectedPage.status, 200);
  const csrfToken = cookieValue(staffLogin.cookies, "nodeapp_csrf");
  const protectedPostWithoutToken = await fetch(`${baseUrl}/saludo/private`, {
    method: "POST",
    headers: { cookie: staffLogin.cookies },
  });
  assert.equal(protectedPostWithoutToken.status, 403);
  const protectedPost = await fetch(`${baseUrl}/saludo/private`, {
    method: "POST",
    headers: {
      cookie: staffLogin.cookies,
      "x-csrf-token": csrfToken,
    },
  });
  assert.equal(protectedPost.status, 200);

  const staffDashboard = await fetch(`${baseUrl}/admin`, {
    headers: { cookie: staffLogin.cookies },
  });
  assert.equal(staffDashboard.status, 200);
  assert.match(await staffDashboard.text(), /Item/);
  const staffCannotAdd = await fetch(`${baseUrl}/admin/saludo/item/new`, {
    headers: { cookie: staffLogin.cookies },
  });
  assert.equal(staffCannotAdd.status, 403);

  const regularLogin = await login(baseUrl, "reader", "reader-password-123");
  const regularAdmin = await fetch(`${baseUrl}/admin`, {
    headers: { cookie: regularLogin.cookies },
  });
  assert.equal(regularAdmin.status, 403);

  const csrfRejected = await fetch(`${baseUrl}/logout`, {
    method: "POST",
    redirect: "manual",
    headers: {
      cookie: adminLogin.cookies,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ _csrf: "wrong-token" }),
  });
  assert.equal(csrfRejected.status, 403);

  const logout = await fetch(`${baseUrl}/logout`, {
    method: "POST",
    redirect: "manual",
    headers: {
      cookie: adminLogin.cookies,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ _csrf: adminCsrf }),
  });
  assert.equal(logout.status, 303);
  const loggedOut = await fetch(`${baseUrl}/admin`, {
    headers: { cookie: adminLogin.cookies },
    redirect: "manual",
  });
  assert.equal(loggedOut.status, 303);

  const missingResponse = await fetch(
    `${baseUrl}/inexistente`,
  );
  assert.equal(missingResponse.status, 404);
});

test("startproject rechaza nombres inválidos y rutas existentes", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "node-app-starter-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));

  assert.throws(() => startProject("../fuera", directory), /nombre de proyecto/);
  startProject("valido", directory);
  assert.throws(() => startProject("valido", directory), /ya existe/);
});
