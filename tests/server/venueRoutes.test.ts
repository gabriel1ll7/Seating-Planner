import { afterAll, beforeAll, beforeEach, expect, mock, test } from "bun:test";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";

interface Row {
  slug: string;
  venue_data: unknown;
  hashed_pin: string | null;
  revision: number;
  created_at: Date;
  updated_at: Date;
}

// In-memory stand-in for the venues table; no real database is ever opened.
const rows = new Map<string, Row>();
let writes = 0;
let failWith: Error | null = null;

const query = async (sql: string, params: unknown[] = []) => {
  if (failWith) throw failWith;
  if (sql.startsWith("INSERT")) {
    writes++;
    const [slug, venue_data, hashed_pin] = params as [string, unknown, string];
    const now = new Date();
    const row: Row = {
      slug,
      venue_data,
      hashed_pin,
      revision: 1,
      created_at: now,
      updated_at: now,
    };
    rows.set(slug, row);
    return { rows: [{ ...row }] };
  }
  if (sql.startsWith("UPDATE")) {
    expect(sql).toMatch(/WHERE slug = \$2 AND revision = \$3/);
    const [venue_data, slug, revision] = params as [unknown, string, number];
    const row = rows.get(slug);
    if (!row || row.revision !== revision) return { rows: [] };
    writes++;
    Object.assign(row, { venue_data, revision: revision + 1 });
    return { rows: [{ ...row }] };
  }
  const row = rows.get(params[0] as string);
  return { rows: row ? [{ ...row }] : [] };
};
mock.module("../../server/src/db.ts", () => ({ default: { query } }));

const PIN = "0427";
const emptyVenue = {
  shapes: [],
  guests: [],
  eventTitle: "My Event",
  tableCounter: 1,
};
const previousFlyApp = process.env.FLY_APP_NAME;
let server: Server;
let baseUrl = "";
let clientIp = "";
let clientCount = 0;

beforeAll(async () => {
  process.env.FLY_APP_NAME = "test"; // Gives each test its own rate-limit key
  const { default: app } = await import("../../server/src/app.ts");
  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", () => resolve());
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/venues`;
});

afterAll(() => {
  server?.close();
  if (previousFlyApp === undefined) delete process.env.FLY_APP_NAME;
  else process.env.FLY_APP_NAME = previousFlyApp;
});

beforeEach(() => {
  rows.clear();
  writes = 0;
  failWith = null;
  clientIp = `10.0.0.${++clientCount}`;
});

const send = async (method: string, path: string, body?: unknown) => {
  const response = await fetch(baseUrl + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      "Fly-Client-IP": clientIp,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
};

const createVenue = async (): Promise<string> => {
  const created = await send("POST", "", { pin: PIN });
  expect(created.status).toBe(201);
  writes = 0;
  return created.body.slug;
};

const addLegacyVenue = (slug: string, venue_data: unknown) => {
  const now = new Date();
  rows.set(slug, {
    slug,
    venue_data,
    hashed_pin: null,
    revision: 1,
    created_at: now,
    updated_at: now,
  });
};

test("POST creates an initialized venue with public fields only", async () => {
  const { status, body } = await send("POST", "", { pin: PIN });
  expect(status).toBe(201);
  expect(Object.keys(body).sort()).toEqual(
    ["created_at", "revision", "slug", "updated_at", "venue_data"],
  );
  expect(body.slug).toMatch(/^[a-z0-9]{10}$/);
  expect(body.revision).toBe(1);
  expect(body.venue_data).toEqual(emptyVenue);
  expect(rows.get(body.slug)?.hashed_pin).not.toContain(PIN);
  expect(await send("GET", `/${body.slug}`)).toEqual({ status: 200, body });
});

test.each<[string, unknown]>([
  ["no PIN", {}],
  ["short PIN", { pin: "123" }],
  ["numeric PIN", { pin: 1234 }],
  ["empty venue_data", { pin: PIN, venue_data: {} }],
  ["null venue_data", { pin: PIN, venue_data: null }],
  ["malformed JSON", '{"pin":'],
])("POST rejects %s without writing", async (_name, body) => {
  expect((await send("POST", "", body)).status).toBe(400);
  expect(writes).toBe(0);
});

test("malformed slugs are 400 and unknown venues are 404", async () => {
  const update = { pin: PIN, venue_data: emptyVenue, expectedRevision: 1 };
  for (const [slug, status] of [
    ["NOT-a-slug", 400],
    ["missing000", 404],
  ] as const) {
    expect((await send("GET", `/${slug}`)).status).toBe(status);
    expect((await send("PUT", `/${slug}`, update)).status).toBe(status);
    expect(
      (await send("POST", `/${slug}/validate-pin`, { pin: PIN })).status,
    ).toBe(status);
  }
  expect(writes).toBe(0);
});

test("a wrong PIN is refused without writing", async () => {
  const slug = await createVenue();
  const update = { venue_data: emptyVenue, expectedRevision: 1 };
  const before = { ...rows.get(slug) };
  expect((await send("PUT", `/${slug}`, { ...update, pin: "9999" })).status).toBe(403);
  expect((await send("PUT", `/${slug}`, update)).status).toBe(400);
  expect((await send("POST", `/${slug}/validate-pin`, { pin: "9999" })).status).toBe(403);
  expect(await send("POST", `/${slug}/validate-pin`, { pin: PIN })).toEqual({
    status: 200,
    body: { success: true },
  });
  expect(writes).toBe(0);
  expect(rows.get(slug)).toEqual(before as Row);
});

test("a legacy venue without a PIN is readable but cannot be claimed", async () => {
  const slug = "fox-chair-123";
  addLegacyVenue(slug, {
    ...emptyVenue,
    guests: [{ id: "g", firstName: "A", lastName: "", tableId: "gone", chairIndex: 0 }],
  });
  const read = await send("GET", `/${slug}`);
  expect(read.status).toBe(200);
  expect(read.body.venue_data.guests[0]).toMatchObject({
    tableId: null,
    chairId: null,
    chairIndex: null,
  });

  const update = { pin: PIN, venue_data: emptyVenue, expectedRevision: 1 };
  expect((await send("PUT", `/${slug}`, update)).status).toBe(403);
  expect((await send("POST", `/${slug}/validate-pin`, { pin: PIN })).status).toBe(403);
  expect(writes).toBe(0);
  expect(rows.get(slug)?.hashed_pin).toBeNull();
});

test("PUT rejects invalid data and revisions without writing", async () => {
  const slug = await createVenue();
  for (const body of [
    { pin: PIN, venue_data: {}, expectedRevision: 1 },
    { pin: PIN, venue_data: emptyVenue },
    { pin: PIN, venue_data: emptyVenue, expectedRevision: "1" },
    { pin: PIN, venue_data: emptyVenue, expectedRevision: 2 ** 31 },
  ]) {
    expect((await send("PUT", `/${slug}`, body)).status).toBe(400);
  }
  expect(writes).toBe(0);
});

test("concurrent PUTs of one revision give exactly one 200 and one 409", async () => {
  const slug = await createVenue();
  const save = (eventTitle: string) =>
    send("PUT", `/${slug}`, {
      pin: PIN,
      venue_data: { ...emptyVenue, eventTitle },
      expectedRevision: 1,
    });
  const results = await Promise.all([save("First"), save("Second")]);
  expect(results.map((result) => result.status).sort()).toEqual([200, 409]);

  // The loser receives the winner's venue, without private fields.
  const winner = results.find((result) => result.status === 200)!;
  const loser = results.find((result) => result.status === 409)!;
  expect(winner.body.revision).toBe(2);
  expect(loser.body).toEqual(winner.body);
  expect(loser.body).not.toHaveProperty("hashed_pin");
  expect(writes).toBe(1);

  const retry = await send("PUT", `/${slug}`, {
    pin: PIN,
    venue_data: emptyVenue,
    revision: 2,
  });
  expect(retry.status).toBe(200);
  expect(retry.body.revision).toBe(3);
});

test("failed PINs are limited across PUT and validate-pin", async () => {
  const slug = await createVenue();
  const update = { pin: PIN, venue_data: emptyVenue };
  for (let revision = 1; revision <= 11; revision++) {
    const saved = await send("PUT", `/${slug}`, { ...update, expectedRevision: revision });
    expect(saved.status).toBe(200); // Successful saves never use up the limit
  }
  for (let attempt = 0; attempt < 10; attempt++) {
    const failed =
      attempt % 2
        ? await send("PUT", `/${slug}`, { ...update, pin: "9999", expectedRevision: 1 })
        : await send("POST", `/${slug}/validate-pin`, { pin: "9999" });
    expect(failed.status).toBe(403);
  }
  expect((await send("POST", `/${slug}/validate-pin`, { pin: PIN })).status).toBe(429);
  expect((await send("PUT", `/${slug}`, { ...update, expectedRevision: 12 })).status).toBe(429);
});

test("venue creation is rate limited", async () => {
  for (let attempt = 0; attempt < 20; attempt++) {
    expect((await send("POST", "", {})).status).toBe(400);
  }
  expect((await send("POST", "", { pin: PIN })).status).toBe(429);
  expect(writes).toBe(0);
});

test("oversized bodies and internal errors are sanitized", async () => {
  const oversized = await send("POST", "", { pin: PIN, pad: "x".repeat(1024 * 1024) });
  expect(oversized.status).toBe(413);

  failWith = new Error("connect ECONNREFUSED secret-host");
  expect(await send("GET", "/abcdefghij")).toEqual({
    status: 500,
    body: { message: "Something went wrong!" },
  });
});
