const {
  randomBytes,
  scryptSync,
  createHash,
  timingSafeEqual,
} = require("node:crypto");
const { URLSearchParams } = require("node:url");

const SESSION_DURATION = 8 * 60 * 60 * 1000;
const MAX_FORM_BYTES = 16 * 1024;
const COOKIE_NAME = "nodeapp_session";

function initializeAuthSchema(database) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS _framework_users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      first_name TEXT NOT NULL DEFAULT '',
      last_name TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      is_staff INTEGER NOT NULL DEFAULT 0,
      is_superuser INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS _framework_groups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE
    );
    CREATE TABLE IF NOT EXISTS _framework_permissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      codename TEXT NOT NULL UNIQUE,
      label TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS _framework_user_groups (
      user_id INTEGER NOT NULL REFERENCES _framework_users(id) ON DELETE CASCADE,
      group_id INTEGER NOT NULL REFERENCES _framework_groups(id) ON DELETE CASCADE,
      PRIMARY KEY (user_id, group_id)
    );
    CREATE TABLE IF NOT EXISTS _framework_group_permissions (
      group_id INTEGER NOT NULL REFERENCES _framework_groups(id) ON DELETE CASCADE,
      permission_id INTEGER NOT NULL REFERENCES _framework_permissions(id) ON DELETE CASCADE,
      PRIMARY KEY (group_id, permission_id)
    );
    CREATE TABLE IF NOT EXISTS _framework_user_permissions (
      user_id INTEGER NOT NULL REFERENCES _framework_users(id) ON DELETE CASCADE,
      permission_id INTEGER NOT NULL REFERENCES _framework_permissions(id) ON DELETE CASCADE,
      PRIMARY KEY (user_id, permission_id)
    );
    CREATE TABLE IF NOT EXISTS _framework_sessions (
      id TEXT PRIMARY KEY,
      secret_hash TEXT NOT NULL,
      user_id INTEGER NOT NULL REFERENCES _framework_users(id) ON DELETE CASCADE,
      csrf_token TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );
  `);
  const userColumns = new Set(
    database.all("PRAGMA table_info(_framework_users)").map((column) => column.name),
  );
  if (!userColumns.has("first_name")) {
    database.exec("ALTER TABLE _framework_users ADD COLUMN first_name TEXT NOT NULL DEFAULT ''");
  }
  if (!userColumns.has("last_name")) {
    database.exec("ALTER TABLE _framework_users ADD COLUMN last_name TEXT NOT NULL DEFAULT ''");
  }
}

function hashPassword(password, minimumLength = 12) {
  if (typeof password !== "string" || password.length < minimumLength || password.length > 1024) {
    throw new Error(`La contraseña debe tener entre ${minimumLength} y 1024 caracteres.`);
  }
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}

function verifyPassword(password, encoded) {
  const [algorithm, saltHex, hashHex] = String(encoded).split("$");
  if (algorithm !== "scrypt" || !saltHex || !hashHex) return false;
  const salt = Buffer.from(saltHex, "hex");
  const expected = Buffer.from(hashHex, "hex");
  if (salt.length !== 16 || expected.length !== 64) return false;
  const actual = scryptSync(String(password), salt, expected.length);
  return timingSafeEqual(actual, expected);
}

function parseCookies(request) {
  const header = request.headers.cookie || "";
  return Object.fromEntries(header.split(";").map((part) => {
    const separator = part.indexOf("=");
    if (separator < 0) return ["", ""];
    const rawValue = part.slice(separator + 1).trim();
    try {
      return [part.slice(0, separator).trim(), decodeURIComponent(rawValue)];
    } catch {
      return [part.slice(0, separator).trim(), ""];
    }
  }).filter(([name]) => name));
}

function readForm(request) {
  return new Promise((resolve, reject) => {
    let body = "";
    let size = 0;
    let failed = false;
    const contentType = request.headers["content-type"] || "";
    if (!contentType.startsWith("application/x-www-form-urlencoded")) {
      reject(Object.assign(new Error("Tipo de formulario no soportado."), { statusCode: 415 }));
      return;
    }
    request.setEncoding("utf8");
    request.on("data", (chunk) => {
      if (failed) return;
      size += Buffer.byteLength(chunk);
      if (size > MAX_FORM_BYTES) {
        failed = true;
        reject(Object.assign(new Error("Formulario demasiado grande."), { statusCode: 413 }));
        return;
      }
      body += chunk;
    });
    request.on("end", () => {
      const form = {};
      for (const [key, value] of new URLSearchParams(body)) {
        if (Object.hasOwn(form, key)) {
          form[key] = Array.isArray(form[key]) ? [...form[key], value] : [form[key], value];
        } else {
          form[key] = value;
        }
      }
      resolve(form);
    });
    request.on("error", reject);
  });
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

class AuthService {
  constructor(database, settings = {}) {
    this.database = database;
    this.settings = settings;
    this.loginFailures = new Map();
    this.User = Object.freeze({
      all: () => this.listUsers(),
    });
    initializeAuthSchema(database);
  }

  isLoginThrottled(address) {
    const record = this.loginFailures.get(address);
    if (!record || record.resetAt <= Date.now()) {
      this.loginFailures.delete(address);
      return false;
    }
    return record.count >= 5;
  }

  recordLoginFailure(address) {
    const now = Date.now();
    const record = this.loginFailures.get(address);
    if (!record || record.resetAt <= now) {
      this.loginFailures.set(address, { count: 1, resetAt: now + 15 * 60 * 1000 });
    } else {
      record.count += 1;
    }
  }

  clearLoginFailures(address) {
    this.loginFailures.delete(address);
  }

  registerModelPermissions(models) {
    const actions = ["view", "add", "change", "delete"];
    const permissionModels = [
      { appName: "auth", model: { name: "User" } },
      ...models,
    ];
    for (const { appName, model } of permissionModels) {
      const modelName = model.name.toLowerCase();
      for (const action of actions) {
        const codename = `${appName}.${modelName}.${action}`;
        this.database.run(
          "INSERT OR IGNORE INTO _framework_permissions (codename, label) VALUES (?, ?)",
          codename,
          `${action} ${model.name}`,
        );
      }
    }
  }

  createUser({
    username,
    password,
    first_name = "",
    last_name = "",
    email = "",
    isStaff = false,
    isSuperuser = false,
    passwordMinLength = 12,
  }) {
    if (typeof username !== "string" || !/^[a-zA-Z0-9_.-]{3,64}$/.test(username)) {
      throw new Error("El usuario debe tener entre 3 y 64 caracteres alfanuméricos, punto, guion o guion bajo.");
    }
    if (typeof first_name !== "string" || first_name.length > 150) {
      throw new Error("first_name debe ser texto de hasta 150 caracteres.");
    }
    if (typeof last_name !== "string" || last_name.length > 150) {
      throw new Error("last_name debe ser texto de hasta 150 caracteres.");
    }
    if (typeof email !== "string" || email.length > 254) {
      throw new Error("El email debe tener como máximo 254 caracteres.");
    }
    const passwordHash = hashPassword(password, passwordMinLength);
    const result = this.database.run(
      `INSERT INTO _framework_users
        (username, first_name, last_name, email, password_hash, is_active, is_staff, is_superuser, created_at)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)`,
      username,
      first_name,
      last_name,
      email,
      passwordHash,
      Number(Boolean(isStaff || isSuperuser)),
      Number(Boolean(isSuperuser)),
      new Date().toISOString(),
    );
    return this.getUserById(result.lastInsertRowid);
  }

  createSuperuser({ username, password, first_name = "", last_name = "", email = "" }) {
    return this.createUser({
      username,
      password,
      first_name,
      last_name,
      email,
      isStaff: true,
      isSuperuser: true,
      passwordMinLength: 3,
    });
  }

  authenticate(username, password) {
    const user = this.database.get(
      "SELECT * FROM _framework_users WHERE username = ?",
      username,
    );
    if (!user || !user.is_active || !verifyPassword(password, user.password_hash)) {
      return null;
    }
    return this.publicUser(user);
  }

  publicUser(row) {
    if (!row) return null;
    return {
      id: row.user_id ?? row.id,
      username: row.username,
      first_name: row.first_name || "",
      last_name: row.last_name || "",
      email: row.email,
      isActive: Boolean(row.is_active),
      isStaff: Boolean(row.is_staff),
      isSuperuser: Boolean(row.is_superuser),
      role: row.is_superuser ? "superuser" : row.is_staff ? "staff" : "user",
    };
  }

  getUserById(id) {
    return this.publicUser(this.database.get(
      "SELECT * FROM _framework_users WHERE id = ?",
      id,
    ));
  }

  listUsers() {
    return this.database.all(
      "SELECT id, username, first_name, last_name, email, is_active, is_staff, is_superuser FROM _framework_users ORDER BY username",
    ).map((row) => this.publicUser(row));
  }

  updateUser(id, {
    first_name,
    last_name,
    email,
    isActive,
    isStaff,
    groups,
    permissions,
    password,
  }) {
    const storedNames = this.database.get(
      "SELECT first_name, last_name FROM _framework_users WHERE id = ?",
      id,
    );
    const nextFirstName = first_name === undefined
      ? storedNames?.first_name || ""
      : first_name;
    const nextLastName = last_name === undefined
      ? storedNames?.last_name || ""
      : last_name;
    if (typeof nextFirstName !== "string" || nextFirstName.length > 150) {
      throw new Error("first_name debe ser texto de hasta 150 caracteres.");
    }
    if (typeof nextLastName !== "string" || nextLastName.length > 150) {
      throw new Error("last_name debe ser texto de hasta 150 caracteres.");
    }
    const passwordHash = password ? hashPassword(password) : null;
    this.database.transaction(() => {
      this.database.run(
        "UPDATE _framework_users SET first_name = ?, last_name = ?, email = ?, is_active = ?, is_staff = ? WHERE id = ? AND is_superuser = 0",
        nextFirstName,
        nextLastName,
        email,
        Number(Boolean(isActive)),
        Number(Boolean(isStaff)),
        id,
      );
      if (passwordHash) {
        this.database.run(
          "UPDATE _framework_users SET password_hash = ? WHERE id = ? AND is_superuser = 0",
          passwordHash,
          id,
        );
        this.database.run("DELETE FROM _framework_sessions WHERE user_id = ?", id);
      }
      if (groups) this.setUserGroups(id, groups);
      if (permissions) this.setUserPermissions(id, permissions);
    });
    return this.getUserById(id);
  }

  deleteUser(id) {
    return this.database.run(
      "DELETE FROM _framework_users WHERE id = ? AND is_superuser = 0",
      id,
    ).changes > 0;
  }

  createGroup(name) {
    if (typeof name !== "string" || !/^[\p{L}\p{N} _.-]{2,64}$/u.test(name)) {
      throw new Error("El nombre del grupo debe tener entre 2 y 64 caracteres.");
    }
    const result = this.database.run(
      "INSERT INTO _framework_groups (name) VALUES (?)",
      name,
    );
    return result.lastInsertRowid;
  }

  listGroups() {
    return this.database.all(
      `SELECT g.id, g.name, COUNT(ug.user_id) AS member_count
       FROM _framework_groups g
       LEFT JOIN _framework_user_groups ug ON ug.group_id = g.id
       GROUP BY g.id ORDER BY g.name`,
    );
  }

  getGroupPermissions(groupId) {
    return this.database.all(
      `SELECT p.id, p.codename, p.label FROM _framework_permissions p
       JOIN _framework_group_permissions gp ON gp.permission_id = p.id
       WHERE gp.group_id = ? ORDER BY p.codename`,
      groupId,
    );
  }

  deleteGroup(groupId) {
    return this.database.run(
      "DELETE FROM _framework_groups WHERE id = ?",
      groupId,
    ).changes > 0;
  }

  getUserPermissions(userId) {
    return this.database.all(
      `SELECT p.id, p.codename, p.label FROM _framework_permissions p
       JOIN _framework_user_permissions up ON up.permission_id = p.id
       WHERE up.user_id = ? ORDER BY p.codename`,
      userId,
    );
  }

  setUserPermissions(userId, permissionIds) {
    const ids = [...new Set(permissionIds.map(Number))];
    const existing = new Set(this.listPermissions().map((permission) => permission.id));
    if (ids.some((id) => !Number.isSafeInteger(id) || !existing.has(id))) {
      throw new Error("El usuario contiene un permiso desconocido.");
    }
    this.database.run(
      "DELETE FROM _framework_user_permissions WHERE user_id = ?",
      userId,
    );
    for (const permissionId of ids) {
      this.database.run(
        "INSERT INTO _framework_user_permissions (user_id, permission_id) VALUES (?, ?)",
        userId,
        permissionId,
      );
    }
  }

  getUserGroups(userId) {
    return this.database.all(
      `SELECT g.id, g.name FROM _framework_groups g
       JOIN _framework_user_groups ug ON ug.group_id = g.id
       WHERE ug.user_id = ? ORDER BY g.name`,
      userId,
    );
  }

  listPermissions() {
    return this.database.all(
      "SELECT id, codename, label FROM _framework_permissions ORDER BY codename",
    );
  }

  setGroupPermissions(groupId, permissionIds) {
    const ids = [...new Set(permissionIds.map(Number))];
    const existing = new Set(this.listPermissions().map((permission) => permission.id));
    if (ids.some((id) => !Number.isSafeInteger(id) || !existing.has(id))) {
      throw new Error("El grupo contiene un permiso desconocido.");
    }
    this.database.run(
      "DELETE FROM _framework_group_permissions WHERE group_id = ?",
      groupId,
    );
    for (const permissionId of ids) {
      this.database.run(
        "INSERT INTO _framework_group_permissions (group_id, permission_id) VALUES (?, ?)",
        groupId,
        permissionId,
      );
    }
  }

  setUserGroups(userId, groupIds) {
    const ids = [...new Set(groupIds.map(Number))];
    const existing = new Set(this.listGroups().map((group) => group.id));
    if (ids.some((id) => !Number.isSafeInteger(id) || !existing.has(id))) {
      throw new Error("El usuario contiene un grupo desconocido.");
    }
    this.database.run("DELETE FROM _framework_user_groups WHERE user_id = ?", userId);
    for (const groupId of ids) {
      this.database.run(
        "INSERT INTO _framework_user_groups (user_id, group_id) VALUES (?, ?)",
        userId,
        groupId,
      );
    }
  }

  hasPermission(user, codename) {
    if (!user) return false;
    if (user.isSuperuser) return true;
    return Boolean(this.database.get(
      `SELECT 1
       FROM _framework_permissions p
       LEFT JOIN _framework_user_permissions up
         ON up.permission_id = p.id AND up.user_id = ?
       LEFT JOIN _framework_group_permissions gp ON gp.permission_id = p.id
       LEFT JOIN _framework_user_groups ug
         ON ug.group_id = gp.group_id AND ug.user_id = ?
       WHERE p.codename = ? AND (up.user_id IS NOT NULL OR ug.user_id IS NOT NULL)
       LIMIT 1`,
      user.id,
      user.id,
      codename,
    ));
  }

  issueSession(user, request, response) {
    const id = randomBytes(24).toString("base64url");
    const secret = randomBytes(32).toString("base64url");
    const csrfToken = randomBytes(24).toString("base64url");
    const expiresAt = new Date(Date.now() + SESSION_DURATION).toISOString();
    this.database.run(
      "INSERT INTO _framework_sessions (id, secret_hash, user_id, csrf_token, expires_at) VALUES (?, ?, ?, ?, ?)",
      id,
      createHash("sha256").update(secret).digest("hex"),
      user.id,
      csrfToken,
      expiresAt,
    );
    this.setCookies(request, response, `${id}.${secret}`, csrfToken);
    return csrfToken;
  }

  currentSession(request) {
    const cookie = parseCookies(request)[COOKIE_NAME];
    if (!cookie) return null;
    const separator = cookie.indexOf(".");
    if (separator <= 0) return null;
    const id = cookie.slice(0, separator);
    const secret = cookie.slice(separator + 1);
    const session = this.database.get(
      `SELECT s.*, u.id AS user_id, u.username, u.first_name, u.last_name, u.email, u.is_active, u.is_staff, u.is_superuser
       FROM _framework_sessions s
       JOIN _framework_users u ON u.id = s.user_id
       WHERE s.id = ?`,
      id,
    );
    if (!session || new Date(session.expires_at) <= new Date() || !session.is_active) {
      if (session) this.database.run("DELETE FROM _framework_sessions WHERE id = ?", id);
      return null;
    }
    const expected = Buffer.from(session.secret_hash, "hex");
    const actual = createHash("sha256").update(secret).digest();
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
    return { ...session, user: this.publicUser(session), id };
  }

  currentUser(request) {
    return this.currentSession(request)?.user || null;
  }

  validateCsrf(request, form, session = this.currentSession(request)) {
    const cookieToken = parseCookies(request).nodeapp_csrf;
    const submitted = form._csrf;
    if (typeof cookieToken !== "string" || typeof submitted !== "string" || !session) {
      return false;
    }
    const expected = Buffer.from(session.csrf_token);
    const actual = Buffer.from(submitted);
    const cookie = Buffer.from(cookieToken);
    return expected.length === actual.length &&
      expected.length === cookie.length &&
      timingSafeEqual(expected, actual) &&
      timingSafeEqual(expected, cookie);
  }

  validateCsrfHeader(request, session = this.currentSession(request)) {
    const cookieToken = parseCookies(request).nodeapp_csrf;
    const submitted = request.headers["x-csrf-token"];
    if (typeof cookieToken !== "string" || typeof submitted !== "string" || !session) {
      return false;
    }
    const expected = Buffer.from(session.csrf_token);
    const actual = Buffer.from(submitted);
    const cookie = Buffer.from(cookieToken);
    return expected.length === actual.length &&
      expected.length === cookie.length &&
      timingSafeEqual(expected, actual) &&
      timingSafeEqual(expected, cookie);
  }

  ensureAnonymousCsrf(request, response) {
    const token = randomBytes(24).toString("base64url");
    const secure = this.settings.security?.secureCookies ? "; Secure" : "";
    response.setHeader("Set-Cookie", `nodeapp_csrf=${token}; Path=/; SameSite=Lax${secure}`);
    return token;
  }

  setCookies(request, response, sessionCookie, csrfToken) {
    const secure = this.settings.security?.secureCookies || request.socket.encrypted ? "; Secure" : "";
    response.setHeader("Set-Cookie", [
      `${COOKIE_NAME}=${sessionCookie}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${SESSION_DURATION / 1000}${secure}`,
      `nodeapp_csrf=${csrfToken}; Path=/; SameSite=Lax; Max-Age=${SESSION_DURATION / 1000}${secure}`,
    ]);
  }

  clearSession(session, request, response) {
    if (session) {
      this.database.run("DELETE FROM _framework_sessions WHERE id = ?", session.id);
    }
    const secure = this.settings.security?.secureCookies || request.socket.encrypted ? "; Secure" : "";
    response.setHeader("Set-Cookie", [
      `${COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0${secure}`,
      `nodeapp_csrf=; Path=/; SameSite=Lax; Max-Age=0${secure}`,
    ]);
  }
}

function redirect(response, location, statusCode = 303) {
  response.writeHead(statusCode, { location });
  response.end();
}

function loginPage(csrfToken, message = "") {
  return `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
    <title>Iniciar sesión · Node App Starter</title><style>
    *{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#e8f2fa;color:#17324b;font:16px/1.5 system-ui,sans-serif}
    main{width:min(440px,calc(100% - 32px));padding:36px;border:1px solid #cfe0ef;border-radius:18px;background:white;box-shadow:0 20px 60px #286da922}
    h1{margin-top:0;color:#286da9}label{display:block;margin:16px 0 5px;font-weight:700}input{width:100%;padding:11px;border:1px solid #b9cee0;border-radius:8px;font:inherit}
    button{width:100%;margin-top:22px;padding:12px;border:0;border-radius:8px;color:white;background:#5390CA;font:inherit;font-weight:800;cursor:pointer}
    .error{padding:10px;border-radius:8px;color:#8e2d2d;background:#fff0f0}</style>
    <main><h1>Iniciar sesión</h1><p>Accede al panel y a las funciones protegidas.</p>
    ${message ? `<p class="error">${escapeHtml(message)}</p>` : ""}
    <form method="post" action="/login">
      <input type="hidden" name="_csrf" value="${escapeHtml(csrfToken)}">
      <label for="username">Usuario</label><input id="username" name="username" autocomplete="username" required>
      <label for="password">Contraseña</label><input id="password" name="password" type="password" autocomplete="current-password" required>
      <button type="submit">Entrar</button>
    </form></main></html>`;
}

function createAuthRoutes(auth) {
  return [
    {
      method: "GET",
      path: "/login",
      handler(request, response) {
        const session = auth.currentSession(request);
        if (session) return redirect(response, session.user.isStaff ? "/admin" : "/");
        const csrfToken = auth.ensureAnonymousCsrf(request, response);
        response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        response.end(loginPage(csrfToken));
      },
    },
    {
      method: "POST",
      path: "/login",
      async handler(request, response) {
        const form = await readForm(request);
        const address = request.socket.remoteAddress || "unknown";
        const cookieCsrf = parseCookies(request).nodeapp_csrf;
        if (!cookieCsrf || typeof form._csrf !== "string" ||
          Buffer.byteLength(cookieCsrf) !== Buffer.byteLength(form._csrf) ||
          !timingSafeEqual(Buffer.from(cookieCsrf), Buffer.from(form._csrf))) {
          response.writeHead(403, { "content-type": "text/plain; charset=utf-8" });
          response.end("Solicitud no válida.");
          return;
        }
        if (auth.isLoginThrottled(address)) {
          response.writeHead(429, { "content-type": "text/plain; charset=utf-8" });
          response.end("Demasiados intentos. Espera 15 minutos e inténtalo de nuevo.");
          return;
        }
        const user = auth.authenticate(form.username, form.password);
        if (!user) {
          auth.recordLoginFailure(address);
          response.writeHead(401, { "content-type": "text/html; charset=utf-8" });
          response.end(loginPage(cookieCsrf, "Usuario o contraseña incorrectos."));
          return;
        }
        auth.clearLoginFailures(address);
        auth.issueSession(user, request, response);
        redirect(response, user.isStaff ? "/admin" : "/");
      },
    },
    {
      method: "POST",
      path: "/logout",
      async handler(request, response) {
        const form = await readForm(request);
        const session = auth.currentSession(request);
        if (!auth.validateCsrf(request, form, session)) {
          response.writeHead(403, { "content-type": "text/plain; charset=utf-8" });
          response.end("Solicitud no válida.");
          return;
        }
        auth.clearSession(session, request, response);
        redirect(response, "/login");
      },
    },
  ];
}

module.exports = {
  AuthService,
  createAuthRoutes,
  escapeHtml,
  hashPassword,
  initializeAuthSchema,
  readForm,
  verifyPassword,
};
