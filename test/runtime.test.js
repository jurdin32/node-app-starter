const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { SQLiteDatabase } = require("../lib/runtime/database");
const { Model, fields } = require("../lib/runtime/orm");
const { createTemplateEngine, renderString } = require("../lib/runtime/templates");

function temporaryDirectory(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "node-app-starter-runtime-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return directory;
}

test("native ORM creates schema and supports validated CRUD", (t) => {
  const directory = temporaryDirectory(t);
  const database = new SQLiteDatabase({ path: "test.sqlite" }, directory);
  t.after(() => database.close());

  class Task extends Model {}
  Task.configure({
    table: "tasks",
    fields: {
      id: fields.id(),
      title: fields.string(),
      complete: fields.boolean(),
      details: fields.json({ nullable: true }),
    },
  });
  Task.bind(database);
  Task.syncSchema();

  const created = Task.create({ title: "Learn ORM", complete: false, details: { level: 1 } });
  assert.equal(created.title, "Learn ORM");
  assert.equal(created.complete, false);
  assert.deepEqual(created.details, { level: 1 });
  assert.equal(Task.count(), 1);
  assert.equal(Task.filter({ complete: false }).length, 1);

  const updated = Task.update(created.id, { complete: true });
  assert.equal(updated.complete, true);
  assert.equal(Task.delete(created.id), true);
  assert.equal(Task.findById(created.id), null);
  assert.throws(() => Task.create({ title: "bad", typo: 1 }), /Campo no asignable/);
  assert.throws(() => Task.create({ complete: true }), /obligatorio/);
});

test("SQLite transactions roll back on errors", (t) => {
  const directory = temporaryDirectory(t);
  const database = new SQLiteDatabase({ path: "transaction.sqlite" }, directory);
  t.after(() => database.close());
  database.exec("CREATE TABLE entries (value TEXT NOT NULL)");

  assert.throws(() => database.transaction(() => {
    database.run("INSERT INTO entries (value) VALUES (?)", "temporary");
    throw new Error("rollback");
  }), /rollback/);
  assert.equal(database.get("SELECT COUNT(*) AS count FROM entries").count, 0);
});

test("foreign keys enforce relations and cascade deletes", (t) => {
  const directory = temporaryDirectory(t);
  const database = new SQLiteDatabase({ path: "relations.sqlite" }, directory);
  t.after(() => database.close());

  class Author extends Model {}
  Author.configure({
    table: "authors",
    fields: { id: fields.id(), name: fields.string() },
  });
  class Article extends Model {}
  Article.configure({
    table: "articles",
    fields: {
      id: fields.id(),
      title: fields.string(),
      authorId: fields.foreignKey("authors", { onDelete: "CASCADE" }),
    },
  });
  Author.bind(database);
  Article.bind(database);
  Author.syncSchema();
  Article.syncSchema();

  const author = Author.create({ name: "Ada" });
  Article.create({ title: "Notes", authorId: author.id });
  assert.equal(Article.filter({ authorId: author.id }).length, 1);
  Author.delete(author.id);
  assert.equal(Article.count(), 0);
});

test("templates interpolate escaped values and iterate arrays", (t) => {
  const directory = temporaryDirectory(t);
  const templatesDirectory = path.join(directory, "templates");
  fs.mkdirSync(templatesDirectory);
  fs.writeFileSync(
    path.join(templatesDirectory, "list.html"),
    "<h1>{{ user.name }}</h1>{% for item in items %}<p>{{ item }}</p>{% endfor %}",
  );
  const templates = createTemplateEngine(templatesDirectory);

  assert.equal(
    templates.render("list.html", { user: { name: "<Ada>" }, items: ["one", "two"] }),
    "<h1>&lt;Ada&gt;</h1><p>one</p><p>two</p>",
  );
  assert.equal(renderString("{{ missing }}", {}), "");
  assert.throws(() => templates.render("../outside.html"), /permanecer dentro/);
});
