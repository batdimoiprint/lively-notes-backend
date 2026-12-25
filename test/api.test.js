// End-to-end checks against DynamoDB Local (npm run db:start). `npm test` uses
// its own database there, separate from the sample and review data.
const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, "..", process.env.ENV_FILE), quiet: true });

const assert = require("node:assert/strict");
const { after, before, beforeEach, test } = require("node:test");
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");
const http = require("node:http");
const { WebSocket } = require("ws");
const { ScanCommand, UpdateCommand } = require("@aws-sdk/lib-dynamodb");

const { seed } = require("../scripts/local-db.js");
const { client, docClient, TABLES } = require("../db/dynamo.js");
const { attachLocalSocket } = require("../realtime/local-socket.js");
const { generateAccessToken, generateSocketTicket } = require("../middleware/jwt.config.js");
const igPosts = require("../repositories/igPosts.repository.js");
const socketConnections = require("../repositories/socketConnections.repository.js");
const { mapActorItems } = require("../service/apifyService.js");
const pushService = require("../service/push.service.js");
const calendarNotesService = require("../service/calendarNotes.service.js");
const { deliverDueReminders } = require("../service/reminderDelivery.service.js");
const app = require("../server.js");

let server;
let base;
let token;

async function call(method, url, body, headers = {}) {
  const res = await fetch(base + url, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = text;
  try {
    data = JSON.parse(text);
  } catch {
    // Not every answer is JSON.
  }
  return { status: res.status, data, headers: res.headers };
}

async function createNote(fields = {}) {
  const { status, data } = await call("POST", "/api/notes", { title: "t", body: "b", ...fields });
  assert.equal(status, 201);
  return data;
}

async function createSection(title = `Section ${randomUUID()}`) {
  const { status, data } = await call("POST", "/api/sections", { title });
  assert.equal(status, 201);
  return data;
}

// Every section's counter must equal the notes that are really in it.
async function assertCountsMatch() {
  const [sections, notes] = await Promise.all([
    call("GET", "/api/sections"),
    call("GET", "/api/notes"),
  ]);
  for (const section of sections.data) {
    assert.ok(section.title, `section ${section._id} has no title`);
    const actual = notes.data.filter((n) => (n.sectionId || "default") === section._id).length;
    assert.equal(section.noteCount, actual, `count of ${section._id}`);
  }
  const known = new Set(sections.data.map((s) => s._id));
  assert.ok(notes.data.every((n) => known.has(n.sectionId || "default")), "orphaned note");
}

before(async () => {
  await seed();
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  attachLocalSocket(server);
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

beforeEach(async () => {
  const { Items } = await docClient.send(new ScanCommand({ TableName: TABLES.user }));
  token = generateAccessToken({ userId: Items[0].id });
});

test("private routes need a session", async () => {
  token = null;
  for (const url of [
    "/api/notes",
    "/api/notes/sync-status",
    "/api/notes/search?q=sync-status",
    "/api/todos",
    "/api/sections",
    "/api/calendar-notes",
    "/api/job-applications",
    "/api/igpost/usernames",
    "/api/vault/files",
  ]) {
    assert.equal((await call("GET", url)).status, 403, url);
  }
  assert.equal((await call("POST", "/api/auth/ws-ticket")).status, 403);
  assert.equal((await call("POST", "/api/auth/register", { code: "1" })).status, 404);
});

test("a token in the query string is not accepted", async () => {
  const url = `/api/notes?token=${token}`;
  token = null;
  assert.equal((await call("GET", url)).status, 403);
});

test("only listed origins may call with cookies", async () => {
  const other = await call("GET", "/api/wake", undefined, { Origin: "https://evil.example" });
  assert.equal(other.headers.get("access-control-allow-origin"), null);
  const own = await call("GET", "/api/wake", undefined, { Origin: process.env.ORIGIN });
  assert.equal(own.headers.get("access-control-allow-origin"), process.env.ORIGIN);
});

test("unknown routes answer 404 as JSON", async () => {
  const { status, data } = await call("GET", "/api/nope");
  assert.equal(status, 404);
  assert.equal(data.error, "Route not found");
});

test("a failed Instagram fetch does not show the request behind it", async () => {
  // Nothing answers at the sample APIFY_URL.
  const res = await call("GET", "/api/apify");
  assert.equal(res.status, 500);
  assert.deepEqual(res.data, { error: "Internal Server Error" });
});

test("login is limited to five attempts, even in parallel", async () => {
  token = null;
  const login = (code) => call("POST", "/api/auth/login", { code });

  assert.equal((await login({ $ne: null })).status, 400);
  assert.equal((await login(undefined)).status, 400);
  assert.equal((await login("123456")).status, 200);

  const guesses = await Promise.all(Array.from({ length: 12 }, () => login("000000")));
  assert.ok(guesses.filter((r) => r.status === 400).length <= 5);
  assert.ok(guesses.filter((r) => r.status === 429).length >= 7);

  const locked = await login("123456");
  assert.equal(locked.status, 429);
  const wait = Number(locked.headers.get("retry-after"));
  assert.ok(wait > 0 && wait <= 15 * 60, `Retry-After ${wait}`);

  // Pretend the window ended.
  const { Items } = await docClient.send(new ScanCommand({ TableName: TABLES.user }));
  await docClient.send(
    new UpdateCommand({
      TableName: TABLES.user,
      Key: { id: Items[0].id },
      UpdateExpression: "SET loginWindowEnd = :past",
      ExpressionAttributeValues: { ":past": 1 },
    })
  );
  const again = await login("123456");
  assert.equal(again.status, 200);
  const cookies = again.headers.getSetCookie();
  assert.equal(cookies.length, 2);
  assert.ok(cookies.every((c) => /HttpOnly/.test(c) && /Secure/.test(c) && /SameSite=Lax/.test(c)));
});

test("sending a new note twice stores it once", async () => {
  const _id = randomUUID();
  const first = await createNote({ _id, title: "once" });
  const second = await createNote({ _id, title: "changed by a retry" });
  assert.equal(first._id, _id);
  assert.equal(second.title, "once");
  await assertCountsMatch();
});

test("the newest note comes first until notes are put in order", async () => {
  const older = await createNote({ title: "older" });
  await new Promise((resolve) => setTimeout(resolve, 5));
  const newer = await createNote({ title: "newer" });
  const ids = async () => (await call("GET", "/api/notes")).data.map((note) => note._id);
  assert.deepEqual((await ids()).slice(0, 2), [newer._id, older._id]);

  const orderedIds = [older._id, newer._id];
  await call("PATCH", "/api/notes/reorder", { orderedIds });
  assert.deepEqual((await ids()).filter((id) => orderedIds.includes(id)), orderedIds);
});

test("notes reject bad input", async () => {
  assert.equal((await call("POST", "/api/notes", { title: " ", body: "" })).status, 400);
  assert.equal((await call("POST", "/api/notes", { title: 5 })).status, 400);
  assert.equal((await call("POST", "/api/notes", { _id: "x", title: "a" })).status, 400);
  assert.equal((await call("DELETE", "/api/notes")).status, 400);
  const note = await createNote();
  assert.equal((await call("PATCH", "/api/notes", { _id: note._id })).status, 400);
});

test("a note for a deleted section lands in the default one", async () => {
  const note = await createNote({ sectionId: "gone" });
  assert.equal(note.sectionId, "default");
  await assertCountsMatch();
});

test("a stale edit is refused and returns the stored note", async () => {
  const note = await createNote();
  const save = (fields) => call("PATCH", "/api/notes", { _id: note._id, ...fields });

  const first = await save({ body: "from the phone", baseRevision: note.revision });
  assert.equal(first.status, 200);
  assert.equal(first.data.revision, note.revision + 1);

  const stale = await save({ body: "from the laptop", baseRevision: note.revision });
  assert.equal(stale.status, 409);
  assert.equal(stale.data.note.body, "from the phone");
  assert.equal(stale.data.note.revision, note.revision + 1);

  // Clients that do not track revisions still overwrite, as before.
  assert.equal((await save({ body: "from the island" })).status, 200);
});

test("the first edit of a note older than revisions is guarded too", async () => {
  const note = await createNote();
  await docClient.send(
    new UpdateCommand({
      TableName: TABLES.notes,
      Key: { id: note._id },
      UpdateExpression: "REMOVE revision",
    })
  );
  const save = () => call("PATCH", "/api/notes", { _id: note._id, body: "x", baseRevision: 0 });
  const results = await Promise.all([save(), save()]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
});

test("changes to missing records answer 404 and announce nothing", async () => {
  const before = (await call("GET", "/api/notes/sync-status")).data.lastEventTimestamp;
  const _id = randomUUID();
  const attempts = [
    ["PATCH", "/api/notes", { _id, title: "x" }],
    ["PATCH", "/api/notes/move-section", { noteId: _id, sectionId: "default" }],
    ["DELETE", "/api/notes", { _id }],
    ["PUT", "/api/todos", { _id, completed: true }],
    ["DELETE", "/api/todos", { _id }],
    ["PUT", "/api/sections", { _id: "missing", title: "x" }],
    ["DELETE", "/api/sections", { _id: "missing" }],
    ["PATCH", "/api/calendar-notes", { _id, title: "x" }],
    ["DELETE", "/api/calendar-notes", { _id }],
    ["PATCH", "/api/job-applications", { _id, company: "x" }],
    ["DELETE", "/api/job-applications", { _id }],
  ];
  for (const [method, url, body] of attempts) {
    assert.equal((await call(method, url, body)).status, 404, `${method} ${url}`);
  }
  const after = (await call("GET", "/api/notes/sync-status")).data.lastEventTimestamp;
  assert.equal(after, before);
  await assertCountsMatch();
});

test("section counters survive moves and deletes at the same time", async () => {
  const a = await createSection();
  const b = await createSection();
  const notes = [];
  for (let i = 0; i < 4; i++) notes.push(await createNote({ sectionId: a._id }));

  const move = (note, sectionId) =>
    call("PATCH", "/api/notes/move-section", { noteId: note._id, sectionId });
  await Promise.all([
    move(notes[0], b._id),
    move(notes[0], b._id),
    move(notes[1], b._id),
    move(notes[1], "default"),
    call("DELETE", "/api/notes", { _id: notes[2]._id }),
    call("DELETE", "/api/notes", { _id: notes[2]._id }),
  ]);
  await assertCountsMatch();

  assert.equal((await move(notes[3], "missing")).status, 404);
  await assertCountsMatch();
});

test("deleting a section keeps its notes, even ones arriving meanwhile", async () => {
  const section = await createSection();
  for (let i = 0; i < 3; i++) await createNote({ sectionId: section._id });

  const [removed] = await Promise.all([
    call("DELETE", "/api/sections", { _id: section._id }),
    createNote({ sectionId: section._id }),
    createNote({ sectionId: section._id }),
  ]);
  assert.equal(removed.status, 200);
  await assertCountsMatch();
});

test("new sections go last and names are unique", async () => {
  const { data: sections } = await call("GET", "/api/sections");
  const last = Math.max(...sections.map((s) => s.order));
  const title = `Unique ${randomUUID()}`;
  assert.equal((await createSection(title)).order, last + 1);
  assert.equal((await call("POST", "/api/sections", { title })).status, 409);
});

test("sending a new todo twice stores it once", async () => {
  const _id = randomUUID();
  await call("POST", "/api/todos", { _id, text: "once" });
  assert.equal((await call("POST", "/api/todos", { _id, text: "twice" })).data.text, "once");
  const { data: todos } = await call("GET", "/api/todos");
  assert.equal(todos.filter((t) => t._id === _id).length, 1);

  assert.equal((await call("PUT", "/api/todos", { _id, completed: "yes" })).status, 400);
  assert.equal((await call("PUT", "/api/todos", { _id })).status, 400);
  assert.equal((await call("PUT", "/api/todos", { _id, completed: true })).status, 200);
});

test("two edits to one job at the same time both stick", async () => {
  const { data: job } = await call("POST", "/api/job-applications", {
    company: "A",
    position: "B",
    dateApplied: "2026-12-01",
  });
  await Promise.all([
    call("PATCH", "/api/job-applications", { _id: job._id, company: "New company" }),
    call("PATCH", "/api/job-applications", { _id: job._id, position: "New position" }),
  ]);
  const { data: jobs } = await call("GET", "/api/job-applications");
  const saved = jobs.find((j) => j._id === job._id);
  assert.equal(saved.company, "New company");
  assert.equal(saved.position, "New position");
});

test("impossible dates are refused", async () => {
  const calendar = { title: "x", date: "2026-02-31" };
  assert.equal((await call("POST", "/api/calendar-notes", calendar)).status, 400);
  const job = { company: "A", position: "B", dateApplied: "2026-02-31" };
  assert.equal((await call("POST", "/api/job-applications", job)).status, 400);
});

test("long notes fit, and form posts are not parsed", async () => {
  await createNote({ body: "é".repeat(100_000) });
  assert.equal((await call("POST", "/api/notes", { title: "x", body: "y".repeat(500_000) })).status, 413);

  const res = await fetch(`${base}/api/todos`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "text=forged",
  });
  assert.equal(res.status, 400);
});

test("changes reach every open socket", async () => {
  const { data } = await call("POST", "/api/auth/ws-ticket");
  assert.equal(data.url, null);
  const socketUrl = base.replace("http", "ws") + "/ws";
  const open = async (ticket) => {
    const socket = new WebSocket(`${socketUrl}?ticket=${ticket}`);
    await once(socket, "open");
    return socket;
  };
  const sockets = await Promise.all([open(data.ticket), open(data.ticket)]);
  const next = sockets.map((socket) => once(socket, "message"));

  const _id = randomUUID();
  await call("POST", "/api/todos", { _id, text: "seen everywhere" });
  for (const [message] of await Promise.all(next)) {
    const { timestamp, ...event } = JSON.parse(message);
    assert.deepEqual(event, { type: "sync", domain: "todos", action: "create", id: _id });
    assert.ok(Math.abs(Date.now() - timestamp) < 5000);
  }

  const pong = once(sockets[0], "message");
  sockets[0].send('{"action":"ping"}');
  assert.deepEqual(JSON.parse((await pong)[0]), { type: "pong" });
  for (const socket of sockets) socket.close();
});

test("the newest Instagram post is the one published last", async () => {
  const post = (id, timestamp) => ({ id, url: `https://x/${id}`, ownerUsername: "newest", timestamp });
  const posts = mapActorItems([
    post("1", "2026-12-01T00:00:00.000Z"),
    post("2", "2026-12-20T00:00:00.000Z"),
    post("3", "2026-12-10T00:00:00.000Z"),
  ]);
  await igPosts.insertPosts(posts);
  assert.equal((await igPosts.getNewestByUsername("newest")).postID, "2");

  await igPosts.insertPosts(mapActorItems([post("4", undefined)]));
  assert.equal((await igPosts.getNewestByUsername("newest")).postID, "4");
});

test("color search ranks every picture, page by page, and sees new posts", async (t) => {
  const search = async (query) => (await call("GET", `/api/igpost/search-by-color?${query}`)).data;
  const first = await search("hex=2E6F95&limit=5");
  assert.equal(first.images.length, 5);
  assert.equal(first.totalPages, Math.ceil(first.total / 5));
  assert.equal(first.images[0].matchedColor, "#2E6F95");

  const all = (await search("hex=2E6F95&limit=50")).images;
  assert.equal(all.length, first.total);
  assert.deepEqual(all.slice(0, 5), first.images);
  assert.deepEqual((await search("hex=2E6F95&limit=5&page=2")).images, all.slice(5, 10));
  assert.ok(all.every(({ score }, i) => i === 0 || score <= all[i - 1].score));

  // Pictures read right after another test stored posts are not kept.
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 60_000 });
  await search("hex=2E6F95");
  const reads = t.mock.method(client, "send");
  await search("hex=7A4B2A");
  assert.equal(reads.mock.callCount(), 0, "the second search uses the pictures in memory");

  const picture = { public_id: "blue", secure_url: "https://x/blue.jpg" };
  await igPosts.insertPosts([
    {
      url: "https://x/blue",
      ownerUsername: "sample.studio",
      cloudinaryPics: [
        { ...picture, colors: [["#2E6F95", 100]], predominant: [["blue", 100]] },
        { ...picture, colors: [], predominant: [] },
        { ...picture, colors: [null, ["#2E6F95"]], predominant: ["blue"] },
        "blue",
      ],
    },
  ]);
  const { images, total } = await search("hex=2E6F95&limit=5");
  assert.ok(reads.mock.callCount() > 0);
  assert.equal(total, first.total + 1);
  assert.deepEqual(images[0], {
    ...picture,
    score: 1,
    matchedColor: "#2E6F95",
    matchedPercentage: 100,
    postUrl: "https://x/blue",
    ownerUsername: "sample.studio",
    caption: "",
  });
});

test("a random post is a whole post of the chosen account", async () => {
  const { status, data } = await call("GET", "/api/igpost/random-post/sample.garden");
  assert.equal(status, 200);
  assert.equal(data.ownerUsername, "sample.garden");
  assert.ok(data._id && data.url && data.caption && data.cloudinaryPics.length > 0);

  const one = await call("GET", "/api/igpost");
  assert.match(one.data.ownerUsername, /^sample\./);
  const each = await call("GET", "/api/igpost/idol-posts");
  assert.deepEqual(each.data.map((post) => post.ownerUsername).sort(), ["sample.garden", "sample.studio"]);

  assert.equal((await call("GET", "/api/igpost/random-post/nobody")).status, 404);
});

test("on AWS, changes are posted to every socket that API Gateway holds", async (t) => {
  const answers = { "gone=": 410, "opening=": 410, "broken=": 500 };
  const posted = [];
  const gateway = http.createServer(async (req, res) => {
    const id = decodeURIComponent(req.url.replace("/prod/@connections/", ""));
    posted.push([id, JSON.parse(Buffer.concat(await req.toArray()))]);
    const type = answers[id] === 410 ? "GoneException" : "InternalServerError";
    res.writeHead(answers[id] ?? 200, answers[id] && { "x-amzn-ErrorType": type }).end("{}");
  });
  await once(gateway.listen(0, "127.0.0.1"), "listening");
  t.after(() => gateway.closeAllConnections() ?? gateway.close());
  process.env.WS_URL = `ws://127.0.0.1:${gateway.address().port}/prod`;
  t.after(() => delete process.env.WS_URL);
  const { handler } = require("../handlers/socket.js");
  const { sendToAllGatewaySockets } = require("../realtime/gateway-socket.js");

  const route = (routeKey, connectionId, ticket) =>
    handler({ requestContext: { routeKey, connectionId }, queryStringParameters: { ticket } });
  const ids = async () => (await socketConnections.getAll()).map(({ id }) => id).sort();

  assert.deepEqual(await route("$connect", "a=", "forged"), { statusCode: 401 });
  assert.deepEqual(await handler({ requestContext: { routeKey: "$connect", connectionId: "a=" } }), {
    statusCode: 401,
  });
  const ticket = generateSocketTicket("user");
  for (const id of ["a=", "b=", "left=", "gone=", "opening="]) {
    assert.deepEqual(await route("$connect", id, ticket), { statusCode: 200 });
  }
  await route("$disconnect", "left=");
  await docClient.send(
    new UpdateCommand({
      TableName: TABLES.socketConnections,
      Key: { id: "gone=" },
      UpdateExpression: "SET connectedAt = :then",
      ExpressionAttributeValues: { ":then": Date.now() - 60_000 },
    })
  );

  await route("ping", "a=");
  assert.deepEqual(posted.splice(0), [["a=", { type: "pong" }]]);

  const event = { domain: "todos", action: "create", id: "1", timestamp: 1 };
  await sendToAllGatewaySockets(event);
  assert.deepEqual(posted.map(([id]) => id).sort(), ["a=", "b=", "gone=", "opening="]);
  assert.deepEqual(posted[0][1], { type: "sync", ...event });
  assert.deepEqual(await ids(), ["a=", "b=", "opening="]);

  await socketConnections.add("broken=");
  await assert.rejects(sendToAllGatewaySockets(event), /1 of 4 sockets/);
  assert.ok((await ids()).includes("broken="));
});

test("tickets and access tokens are not interchangeable", async () => {
  const refused = async (query) => {
    const socket = new WebSocket(`${base.replace("http", "ws")}/ws${query}`);
    const [error] = await once(socket, "error");
    assert.match(error.message, /401/);
  };
  await refused("");
  await refused("?ticket=garbage");
  await refused(`?ticket=${token}`);

  token = generateSocketTicket("someone");
  assert.equal((await call("GET", "/api/notes")).status, 401);
});

test("the vault lists and reads Markdown, and nothing outside it", async () => {
  const { data: files } = await call("GET", "/api/vault/files");
  const paths = files.map((f) => f.path);
  assert.ok(paths.includes("Garden-Planner/_index.md"));
  assert.ok(files.every((f) => f.size > 0 && f.updatedAt));

  const read = (p) => call("GET", `/api/vault/file?path=${encodeURIComponent(p)}`);
  assert.match((await read("README.md")).data.content, /Sample vault/);
  assert.equal((await read("Garden-Planner/missing.md")).status, 404);
  assert.equal((await read("README.md/x.md")).status, 404);
  for (const bad of ["../../README.md", "Garden-Planner/../README.md", "/etc/x.md", ".env", "a/.b/c.md", "a//b.md", "..\\x.md", ""]) {
    assert.equal((await read(bad)).status, 400, bad);
  }
  assert.equal((await call("GET", "/api/vault/file?path=a.md&path=b.md")).status, 400);
});

test("EDEN entries can be added, changed, and deleted", async () => {
  const entry = { title: " TASKS 12-26-26 ", date: "2026-12-26", whatIWillDoToday: "Write tests" };
  const _id = randomUUID();
  const first = await call("POST", "/api/eden", { _id, ...entry });
  assert.equal(first.status, 201);
  assert.equal(first.data.title, "TASKS 12-26-26");
  assert.equal((await call("POST", "/api/eden", { _id, ...entry, title: "again" })).data.title, first.data.title);

  assert.equal((await call("PATCH", "/api/eden", { _id, blockers: "None" })).status, 200);
  const stored = (await call("GET", "/api/eden")).data;
  assert.equal(stored.find((e) => e._id === _id).blockers, "None");
  assert.equal(stored.find((e) => e._id === _id).whatIWillDoToday, "Write tests");
  assert.deepEqual(stored.map((e) => e.date), stored.map((e) => e.date).sort().reverse());

  for (const [method, body] of [
    ["POST", { ...entry, title: " " }],
    ["POST", { ...entry, date: "2026-02-31" }],
    ["POST", { ...entry, notes: 5 }],
    ["PATCH", { _id }],
    ["PATCH", { _id, title: "" }],
    ["DELETE", {}],
  ]) {
    assert.equal((await call(method, "/api/eden", body)).status, 400);
  }
  assert.equal((await call("DELETE", "/api/eden", { _id })).status, 200);
  assert.equal((await call("DELETE", "/api/eden", { _id })).status, 404);
  assert.equal((await call("PATCH", "/api/eden", { _id, title: "gone" })).status, 404);
});

test("importing EDEN entries keeps the newest version of each", async () => {
  const entry = {
    _id: "eden-task-2026-01-05",
    title: "TASKS 1-5-26",
    date: "2026-01-05",
    rawContent: "as written",
    createdAt: "2026-01-05T09:00:00.000Z",
    updatedAt: "2026-01-05T09:00:00.000Z",
  };
  const send = async (...entries) => (await call("POST", "/api/eden/import", { entries })).data;
  const read = async () => (await call("GET", "/api/eden")).data.find((e) => e._id === entry._id);

  assert.deepEqual(await send(entry), { importedCount: 1 });
  assert.equal((await read()).createdAt, entry.createdAt);
  assert.deepEqual(await send(entry), { importedCount: 0 });

  await call("PATCH", "/api/eden", { _id: entry._id, blockers: "changed here" });
  assert.deepEqual(await send({ ...entry, blockers: "older" }), { importedCount: 0 });
  assert.equal((await read()).blockers, "changed here");
  assert.equal((await read()).rawContent, undefined);

  assert.deepEqual(await send({ ...entry, updatedAt: "2099-01-01T00:00:00.000Z" }), { importedCount: 1 });
  assert.equal((await call("POST", "/api/eden/import", { entries: [] })).status, 400);
  assert.equal((await call("POST", "/api/eden/import", { entries: [{ ...entry, _id: "../x" }] })).status, 400);
});

test("a reminder stays due until a device receives it", async (t) => {
  const past = new Date(Date.now() - 60_000).toISOString();
  const add = async (fields) => {
    const { data } = await call("POST", "/api/calendar-notes", {
      title: "Reminder",
      date: "2026-12-01",
      reminderAt: past,
      ...fields,
    });
    return data._id;
  };
  const once = await add({});
  const daily = await add({ reminderInterval: "1d" });
  const dueIds = async () => (await calendarNotesService.getDueReminders()).map((n) => n._id);

  let results = [{ success: false, error: "push service down" }];
  const send = t.mock.method(pushService, "sendToAll", async () => results);
  t.mock.method(console, "error", () => {});

  await deliverDueReminders();
  assert.ok((await dueIds()).includes(once), "still due after a failure");
  assert.equal(send.mock.calls[0].arguments[0].url, "/calendar");

  results = [{ success: false }, { success: true }];
  await deliverDueReminders();
  const due = await dueIds();
  assert.ok(!due.includes(once) && !due.includes(daily));

  const notes = (await call("GET", "/api/calendar-notes")).data;
  assert.equal(notes.find((n) => n._id === once).reminderSent, true);
  const repeated = notes.find((n) => n._id === daily);
  assert.equal(repeated.reminderSent, false);
  assert.equal(Date.parse(repeated.reminderAt) - Date.parse(past), 24 * 60 * 60 * 1000);
});
