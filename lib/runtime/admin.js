const { escapeHtml, readForm } = require("./auth");

function redirect(response, location) {
  response.writeHead(303, { location });
  response.end();
}

function page(title, content, context) {
  const { currentUser, session } = context;
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
    <title>${escapeHtml(title)} · Admin</title><style>
    :root{font:15px/1.5 system-ui,sans-serif;color:#243746;background:#f1f5f9;--blue:#5390CA;--deep:#244f73;--line:#d3dfe9}
    *{box-sizing:border-box}body{margin:0}.top{display:flex;align-items:center;justify-content:space-between;padding:15px clamp(18px,4vw,48px);color:white;background:var(--deep)}
    .brand{color:white;font-size:1.08rem;font-weight:800;text-decoration:none}.userbar{display:flex;align-items:center;gap:14px}.userbar form{margin:0}
    button,.button{display:inline-block;padding:8px 13px;border:0;border-radius:6px;color:white;background:var(--blue);font:inherit;font-weight:700;text-decoration:none;cursor:pointer}
    button.secondary,.button.secondary{color:#315c7e;background:#e4edf5}.logout{padding:7px 10px;color:white;background:#37668d}
    .layout{display:grid;min-height:calc(100vh - 60px);grid-template-columns:220px minmax(0,1fr)}
    aside{padding:24px 14px;background:#e4edf5}aside a{display:block;margin:3px 0;padding:9px 12px;border-radius:6px;color:#315c7e;text-decoration:none;font-weight:650}
    aside a:hover{background:#d4e4f1}main{min-width:0;padding:clamp(20px,4vw,48px)}h1{margin-top:0;color:#315f87}h2{color:#315f87}
    .panel{margin:18px 0;padding:20px;border:1px solid var(--line);border-radius:9px;background:white}
    .table-wrap{overflow:auto}table{width:100%;border-collapse:collapse;background:white}th,td{padding:10px 12px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}th{color:#315f87;background:#eaf2f8}
    label{display:block;margin:13px 0 5px;font-weight:700}input:not([type=checkbox]),textarea,select{width:100%;max-width:560px;padding:9px 11px;border:1px solid #bdcddb;border-radius:6px;font:inherit}
    input[type=checkbox]{width:17px;height:17px;vertical-align:middle}fieldset{margin:14px 0;padding:12px;border:1px solid var(--line);border-radius:7px}fieldset label{font-weight:500}
    .actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center}.inline{display:inline}.muted{color:#657887}.danger{background:#ad4444}.notice{padding:12px;border-radius:7px;color:#723c22;background:#fff0df}
    @media(max-width:700px){.layout{grid-template-columns:1fr}aside{display:flex;overflow:auto;gap:4px;padding:8px}aside a{white-space:nowrap}.top{align-items:flex-start;gap:10px}.userbar{font-size:.85rem}}
    </style></head><body>
    <header class="top"><a class="brand" href="/admin">Node App Starter · Administración</a>
      <div class="userbar"><span>${escapeHtml(currentUser.username)} · ${escapeHtml(currentUser.role)}</span>
      <form method="post" action="/logout"><input type="hidden" name="_csrf" value="${escapeHtml(session.csrf_token)}"><button class="logout" type="submit">Cerrar sesión</button></form></div>
    </header><div class="layout"><aside>
      <a href="/admin">Inicio</a>
      ${currentUser.isSuperuser ? '<a href="/admin/users">Usuarios</a><a href="/admin/groups">Grupos y permisos</a>' : ""}
    </aside><main><h1>${escapeHtml(title)}</h1>${content}</main></div></body></html>`;
}

function modelKey(entry) {
  return `${entry.appName}.${entry.model.name.toLowerCase()}`;
}

function can(auth, user, entry, action) {
  return auth.hasPermission(user, `${modelKey(entry)}.${action}`);
}

function modelEntry(models, appName, modelSlug) {
  return models.find((entry) =>
    entry.appName === appName && entry.model.name.toLowerCase() === modelSlug,
  );
}

function modelDashboard(context) {
  const entries = context.registeredModels.filter((entry) => can(context.auth, context.currentUser, entry, "view"));
  const content = entries.length
    ? `<div class="panel table-wrap"><table><thead><tr><th>Aplicación</th><th>Modelo</th><th>Registros</th><th>Acciones</th></tr></thead><tbody>${entries.map((entry) => {
      const base = `/admin/${encodeURIComponent(entry.appName)}/${encodeURIComponent(entry.model.name.toLowerCase())}`;
      const addLink = can(context.auth, context.currentUser, entry, "add") ? `<a class="button" href="${base}/new">Añadir</a>` : "";
      return `<tr><td>${escapeHtml(entry.appName)}</td><td><a href="${base}">${escapeHtml(entry.model.name)}</a></td><td>${entry.model.count()}</td><td class="actions"><a class="button secondary" href="${base}">Ver</a>${addLink}</td></tr>`;
    }).join("")}</tbody></table></div>`
    : `<div class="panel"><p>No tienes permisos para ver modelos. Pide a un superusuario que te asigne permisos desde Grupos.</p></div>`;
  return page("Administración", content, context);
}

function modelList(entry, context) {
  const { model } = entry;
  const columns = model.columns;
  const primaryKey = columns.find(([, field]) => field.primaryKey)?.[0];
  const rows = model.all({ limit: 100 });
  const headers = columns.map(([name]) => `<th>${escapeHtml(name)}</th>`).join("");
  const body = rows.map((row) => {
    const cells = columns.map(([name]) => `<td>${escapeHtml(row[name] instanceof Date ? row[name].toISOString() : row[name] ?? "")}</td>`).join("");
    const base = primaryKey ? `/admin/${encodeURIComponent(entry.appName)}/${encodeURIComponent(model.name.toLowerCase())}/${encodeURIComponent(row[primaryKey])}` : "";
    const edit = primaryKey && can(context.auth, context.currentUser, entry, "change") ? `<a class="button secondary" href="${base}/change">Editar</a>` : "";
    const remove = primaryKey && can(context.auth, context.currentUser, entry, "delete")
      ? `<form class="inline" method="post" action="${base}/delete"><input type="hidden" name="_csrf" value="${escapeHtml(context.session.csrf_token)}"><button class="danger" type="submit">Eliminar</button></form>`
      : "";
    return `<tr>${cells}<td class="actions">${edit}${remove}</td></tr>`;
  }).join("");
  const add = can(context.auth, context.currentUser, entry, "add")
    ? `<p><a class="button" href="/admin/${encodeURIComponent(entry.appName)}/${encodeURIComponent(model.name.toLowerCase())}/new">Añadir ${escapeHtml(model.name)}</a></p>`
    : "";
  const content = `${add}<div class="panel table-wrap"><table><thead><tr>${headers}<th>Acciones</th></tr></thead><tbody>${body || `<tr><td colspan="${columns.length + 1}">No hay registros.</td></tr>`}</tbody></table></div><p class="muted">Mostrando hasta 100 registros.</p>`;
  return page(`${entry.appName} / ${model.name}`, content, context);
}

function parseFieldValues(entry, form) {
  const values = {};
  for (const [name, field] of entry.model.columns) {
    if (field.primaryKey) continue;
    const raw = form[name];
    if (field.boolean) {
      values[name] = raw === "on" || raw === "true";
    } else if (raw === undefined || raw === "") {
      if (field.default !== undefined) continue;
      values[name] = field.nullable ? null : raw;
    } else if (field.json) {
      values[name] = JSON.parse(raw);
    } else if (field.type === "INTEGER" || field.type === "REAL") {
      values[name] = Number(raw);
      if (!Number.isFinite(values[name])) throw new Error(`El campo ${name} debe ser numérico.`);
    } else {
      values[name] = raw;
    }
  }
  return values;
}

function renderModelForm(entry, context, record = null, error = "") {
  const { model } = entry;
  const isEditing = Boolean(record);
  const values = record || {};
  const fields = model.columns.filter(([, field]) => !field.primaryKey).map(([name, field]) => {
    const value = values[name] instanceof Date ? values[name].toISOString() : values[name] ?? "";
    if (field.boolean) {
      return `<label><input type="checkbox" name="${escapeHtml(name)}"${value ? " checked" : ""}> ${escapeHtml(name)}</label>`;
    }
    const type = field.type === "INTEGER" || field.type === "REAL" ? "number" : "text";
    return `<label for="${escapeHtml(name)}">${escapeHtml(name)}</label><input id="${escapeHtml(name)}" name="${escapeHtml(name)}" type="${type}" value="${escapeHtml(value)}"${field.nullable ? "" : " required"}>`;
  }).join("");
  const content = `<div class="panel">${error ? `<p class="notice">${escapeHtml(error)}</p>` : ""}
    <form method="post"><input type="hidden" name="_csrf" value="${escapeHtml(context.session.csrf_token)}">${fields}
    <p><button type="submit">Guardar</button> <a class="button secondary" href="/admin/${encodeURIComponent(entry.appName)}/${encodeURIComponent(model.name.toLowerCase())}">Cancelar</a></p></form></div>`;
  return page(isEditing ? "Editar registro" : "Añadir registro", content, context);
}

function requirePermission(entry, context, action, response) {
  if (can(context.auth, context.currentUser, entry, action)) return true;
  response.writeHead(403, { "content-type": "text/plain; charset=utf-8" });
  response.end("No tienes permiso para esta acción.");
  return false;
}

function renderUsers(context, error = "") {
  const rows = context.auth.listUsers().map((user) =>
    `<tr><td>${escapeHtml(user.username)}</td><td>${escapeHtml(user.first_name)}</td><td>${escapeHtml(user.last_name)}</td><td>${escapeHtml(user.email)}</td><td>${escapeHtml(user.role)}</td><td>${user.isActive ? "Activo" : "Inactivo"}</td><td><a class="button secondary" href="/admin/users/${user.id}">Gestionar</a></td></tr>`,
  ).join("");
  const content = `<p>Los usuarios normales pueden iniciar sesión en rutas protegidas. Staff necesita permisos; los superusuarios pueden administrar todo.</p>
    ${error ? `<p class="notice">${escapeHtml(error)}</p>` : ""}
    <p><a class="button" href="/admin/users/new">Crear usuario</a></p>
    <div class="panel table-wrap"><table><thead><tr><th>Usuario</th><th>Nombre</th><th>Apellidos</th><th>Email</th><th>Nivel</th><th>Estado</th><th></th></tr></thead><tbody>${rows || "<tr><td colspan=7>No hay usuarios.</td></tr>"}</tbody></table></div>`;
  return page("Usuarios", content, context);
}

function userForm(context, user = null, error = "") {
  const groups = context.auth.listGroups();
  const selected = user ? new Set(context.auth.getUserGroups(user.id).map((group) => group.id)) : new Set();
  const selectedPermissions = user
    ? new Set(context.auth.getUserPermissions(user.id).map((permission) => permission.id))
    : new Set();
  const groupOptions = groups.map((group) => `<label><input type="checkbox" name="groups" value="${group.id}"${selected.has(group.id) ? " checked" : ""}> ${escapeHtml(group.name)}</label>`).join("");
  const permissionOptions = context.auth.listPermissions().map((permission) => `<label><input type="checkbox" name="permissions" value="${permission.id}"${selectedPermissions.has(permission.id) ? " checked" : ""}> ${escapeHtml(permission.codename)}</label>`).join("");
  const content = `<div class="panel">${error ? `<p class="notice">${escapeHtml(error)}</p>` : ""}
    <form method="post"><input type="hidden" name="_csrf" value="${escapeHtml(context.session.csrf_token)}">
    ${user ? `<p><strong>${escapeHtml(user.username)}</strong></p><label for="password">Nueva contraseña (opcional, mínimo 12 caracteres)</label><input id="password" name="password" type="password" minlength="12">` : `<label for="username">Usuario</label><input id="username" name="username" required minlength="3" maxlength="64"><label for="password">Contraseña inicial (mínimo 12 caracteres)</label><input id="password" name="password" type="password" required minlength="12">`}
    <label for="first_name">Nombre</label><input id="first_name" name="first_name" maxlength="150" value="${escapeHtml(user?.first_name || "")}">
    <label for="last_name">Apellidos</label><input id="last_name" name="last_name" maxlength="150" value="${escapeHtml(user?.last_name || "")}">
    <label for="email">Email</label><input id="email" name="email" type="email" value="${escapeHtml(user?.email || "")}">
    <label><input type="checkbox" name="isStaff"${user?.isStaff ? " checked" : ""}> Staff (acceso al admin según permisos)</label>
    ${user ? `<label><input type="checkbox" name="isActive"${user.isActive ? " checked" : ""}> Usuario activo</label>` : ""}
    <fieldset><legend>Grupos</legend>${groupOptions || "<p class=muted>Crea grupos para asignar permisos.</p>"}</fieldset>
    <fieldset><legend>Permisos directos</legend>${permissionOptions || "<p class=muted>Ejecuta migrate para registrar permisos de modelos.</p>"}</fieldset>
    <button type="submit">Guardar usuario</button></form>
    ${user && !user.isSuperuser ? `<form method="post" action="/admin/users/${user.id}/delete" onsubmit="return confirm('¿Eliminar este usuario?')"><input type="hidden" name="_csrf" value="${escapeHtml(context.session.csrf_token)}"><button class="danger" type="submit">Eliminar usuario</button></form>` : ""}
    </div>`;
  return page(user ? "Editar usuario" : "Crear usuario", content, context);
}

function renderGroups(context, error = "") {
  const groups = context.auth.listGroups();
  const content = `${error ? `<p class="notice">${escapeHtml(error)}</p>` : ""}<div class="panel"><form method="post" action="/admin/groups"><input type="hidden" name="_csrf" value="${escapeHtml(context.session.csrf_token)}"><label for="name">Nuevo grupo</label><input id="name" name="name" required minlength="2" maxlength="64"><button type="submit">Crear grupo</button></form></div>
    <div class="panel"><table><thead><tr><th>Grupo</th><th>Miembros</th><th></th></tr></thead><tbody>${groups.map((group) => `<tr><td>${escapeHtml(group.name)}</td><td>${group.member_count}</td><td><a class="button secondary" href="/admin/groups/${group.id}">Permisos</a></td></tr>`).join("") || "<tr><td colspan=3>Aún no hay grupos.</td></tr>"}</tbody></table></div>`;
  return page("Grupos y permisos", content, context);
}

function renderGroupPermissions(groupId, context) {
  const selected = new Set(context.auth.getGroupPermissions(groupId).map((permission) => permission.id));
  const permissions = context.auth.listPermissions();
  const groupName = context.auth.listGroups().find((group) => group.id === groupId)?.name || "";
  const content = `<div class="panel"><p>Grupo: <strong>${escapeHtml(groupName)}</strong>. Los permisos se asignan por aplicación, modelo y acción.</p><form method="post"><input type="hidden" name="_csrf" value="${escapeHtml(context.session.csrf_token)}"><fieldset><legend>Permisos</legend>${permissions.map((permission) => `<label><input type="checkbox" name="permissions" value="${permission.id}"${selected.has(permission.id) ? " checked" : ""}> ${escapeHtml(permission.codename)}</label>`).join("") || "<p>No hay permisos de modelos; ejecuta migrate después de definir modelos.</p>"}</fieldset><button type="submit">Guardar permisos</button></form>
    <form method="post" action="/admin/groups/${groupId}/delete" onsubmit="return confirm('¿Eliminar este grupo?')"><input type="hidden" name="_csrf" value="${escapeHtml(context.session.csrf_token)}"><button class="danger" type="submit">Eliminar grupo</button></form></div>`;
  return page("Permisos del grupo", content, context);
}

function notFound(response) {
  response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
  response.end("No encontrado.");
}

function forbidden(response) {
  response.writeHead(403, { "content-type": "text/plain; charset=utf-8" });
  response.end("No tienes permiso para administrar usuarios y grupos.");
}

function createAdminRoute() {
  return {
    path: "/admin",
    admin: true,
    matches(_method, pathname) {
      return pathname === "/admin" || pathname.startsWith("/admin/");
    },
    async handler(request, response, context) {
      const { auth, currentUser } = context;
      const url = new URL(request.url, "http://localhost");
      const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
      let form = {};
      if (request.method === "POST") {
        form = await readForm(request);
        if (!auth.validateCsrf(request, form, context.session)) {
          response.writeHead(403, { "content-type": "text/plain; charset=utf-8" });
          response.end("Solicitud no válida.");
          return;
        }
      }

      if (parts.length === 1 && request.method === "GET") {
        response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        response.end(modelDashboard(context));
        return;
      }

      if (parts[1] === "users") {
        if (!currentUser.isSuperuser) return forbidden(response);
        if (parts.length === 2 && request.method === "GET") {
          response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
          response.end(renderUsers(context));
          return;
        }
        if (parts[2] === "new") {
          if (request.method === "GET") {
            response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
            response.end(userForm(context));
            return;
          }
          if (request.method === "POST") {
            try {
              auth.database.transaction(() => {
                const user = auth.createUser({
                  username: form.username,
                  password: form.password,
                  first_name: form.first_name || "",
                  last_name: form.last_name || "",
                  email: form.email || "",
                  isStaff: form.isStaff === "on",
                });
                auth.setUserGroups(user.id, [].concat(form.groups || []));
                auth.setUserPermissions(user.id, [].concat(form.permissions || []));
              });
              return redirect(response, "/admin/users");
            } catch {
              response.writeHead(400, { "content-type": "text/html; charset=utf-8" });
              response.end(userForm(context, null, "No se pudo crear el usuario. Revisa los datos y la contraseña."));
              return;
            }
          }
        }
        const userId = Number(parts[2]);
        const user = auth.getUserById(userId);
        if (!user) return notFound(response);
        if (parts[3] === "delete" && request.method === "POST") {
          if (!auth.deleteUser(userId)) return forbidden(response);
          return redirect(response, "/admin/users");
        }
        if (request.method === "GET") {
          response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
          response.end(userForm(context, user));
          return;
        }
        if (request.method === "POST") {
          auth.updateUser(userId, {
            first_name: form.first_name || "",
            last_name: form.last_name || "",
            email: form.email || "",
            isActive: form.isActive === "on",
            isStaff: form.isStaff === "on",
            password: form.password || undefined,
            groups: [].concat(form.groups || []),
            permissions: [].concat(form.permissions || []),
          });
          return redirect(response, "/admin/users");
        }
      }

      if (parts[1] === "groups") {
        if (!currentUser.isSuperuser) return forbidden(response);
        if (parts.length === 2 && request.method === "GET") {
          response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
          response.end(renderGroups(context));
          return;
        }
        if (parts.length === 2 && request.method === "POST") {
          try {
            auth.createGroup(form.name);
            return redirect(response, "/admin/groups");
          } catch {
            response.writeHead(400, { "content-type": "text/html; charset=utf-8" });
            response.end(renderGroups(context, "No se pudo crear el grupo."));
            return;
          }
        }
        const groupId = Number(parts[2]);
        const group = auth.listGroups().find((item) => item.id === groupId);
        if (!group) return notFound(response);
        if (parts[3] === "delete" && request.method === "POST") {
          auth.deleteGroup(groupId);
          return redirect(response, "/admin/groups");
        }
        if (request.method === "GET") {
          response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
          response.end(renderGroupPermissions(groupId, context));
          return;
        }
        if (request.method === "POST") {
          auth.setGroupPermissions(groupId, [].concat(form.permissions || []));
          return redirect(response, "/admin/groups");
        }
      }

      if (parts.length >= 3) {
        const entry = modelEntry(context.registeredModels, parts[1], parts[2]);
        if (!entry) return notFound(response);
        const isNewRecord = parts[3] === "new";
        if (!requirePermission(entry, context, isNewRecord ? "add" : "view", response)) return;
        const base = `/admin/${encodeURIComponent(entry.appName)}/${encodeURIComponent(entry.model.name.toLowerCase())}`;
        if (parts.length === 3 && request.method === "GET") {
          response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
          response.end(modelList(entry, context));
          return;
        }
        if (parts[3] === "new") {
          if (!requirePermission(entry, context, "add", response)) return;
          if (request.method === "GET") {
            response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
            response.end(renderModelForm(entry, context));
            return;
          }
          if (request.method === "POST") {
            try {
              entry.model.create(parseFieldValues(entry, form));
              return redirect(response, base);
            } catch {
              response.writeHead(400, { "content-type": "text/html; charset=utf-8" });
              response.end(renderModelForm(entry, context, null, "No se pudo guardar. Revisa los campos obligatorios y sus valores."));
              return;
            }
          }
        }
        const recordId = Number(parts[3]);
        if (!Number.isSafeInteger(recordId) || recordId < 1) return notFound(response);
        if (parts[4] === "delete" && request.method === "POST") {
          if (!requirePermission(entry, context, "delete", response)) return;
          entry.model.delete(recordId);
          return redirect(response, base);
        }
        if (parts[4] === "change") {
          if (!requirePermission(entry, context, "change", response)) return;
          const record = entry.model.findById(recordId);
          if (!record) return notFound(response);
          if (request.method === "GET") {
            response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
            response.end(renderModelForm(entry, context, record));
            return;
          }
          if (request.method === "POST") {
            try {
              entry.model.update(recordId, parseFieldValues(entry, form));
              return redirect(response, base);
            } catch {
              response.writeHead(400, { "content-type": "text/html; charset=utf-8" });
              response.end(renderModelForm(entry, context, record, "No se pudo guardar. Revisa los campos y sus valores."));
              return;
            }
          }
        }
      }
      return notFound(response);
    },
  };
}

module.exports = { createAdminRoute };
