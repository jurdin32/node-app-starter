const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const test = require("node:test");
const { FRAMEWORK_VERSION, startProject } = require("../lib/generator");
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
  const migrate = spawnSync(process.execPath, ["manage.js", "migrate"], {
    cwd: projectPath,
    encoding: "utf8",
  });
  assert.equal(migrate.status, 0, migrate.stderr);
  const settings = require(path.join(projectPath, "settings.js"));
  const database = createDatabase(settings.database, projectPath);
  const auth = new AuthService(database, settings);
  auth.registerModelPermissions(
    loadModels(projectPath, settings.installedApps, database),
  );
  const superuser = auth.createSuperuser({
    username: "admin",
    password: "correct-horse-battery",
  });
  const shortSuperuser = auth.createSuperuser({
    username: "short",
    password: "abc",
  });
  assert.equal(shortSuperuser.username, "short");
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
  });
  const groupId = auth.createGroup("Editores");
  const viewPermission = auth.listPermissions().find(
    (permission) => permission.codename === "saludo.item.view",
  );
  auth.setGroupPermissions(groupId, [viewPermission.id]);
  auth.setUserGroups(staff.id, [groupId]);
  assert.equal(auth.hasPermission(staff, "saludo.item.view"), true);
  assert.notEqual(
    database.get("SELECT password_hash FROM _framework_users WHERE username = ?", "admin").password_hash,
    "correct-horse-battery",
  );
  database.close();
  assert.deepEqual(
    settings.installedApps,
    ["saludo", "welcome"],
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

  const response = await fetch(`${baseUrl}/saludo`);
  assert.equal(response.status, 200);
  assert.match(await response.text(), /App saludo/);

  const welcome = await fetch(`${baseUrl}/`);
  assert.equal(welcome.status, 200);
  const welcomeMarkup = await welcome.text();
  assert.match(welcomeMarkup, /Framework v0\.3\.0/);
  assert.match(welcomeMarkup, /--blue:#5390CA/);
  assert.match(welcomeMarkup, /\.hero\{display:grid;width:100%/);
  assert.match(welcomeMarkup, /\.content\{width:100%/);
  assert.match(welcomeMarkup, /href="\/saludo"/);
  assert.doesNotMatch(welcomeMarkup, /href="\/saludo\/private"/);

  const adminLogin = await login(baseUrl, "admin", "correct-horse-battery");
  assert.equal(adminLogin.response.status, 303);
  assert.equal(adminLogin.response.headers.get("location"), "/admin");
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
