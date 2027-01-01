import {
  afterAll,
  beforeAll,
  beforeEach,
  expect,
  mock,
  setSystemTime,
  test,
} from "bun:test";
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

const KEY = "V1StGXR8_Z5jdHi6B-myT0"; // 22 characters, like nanoid(22)
const LEGACY_PIN = "0427";
const emptyVenue = {
  shapes: [],
  guests: [],
  eventTitle: "My Event",
  tableCounter: 1,
};
const servers: Server[] = [];
let appCount = 0;
let baseUrl = "";
let clientIp = "";
let clientCount = 0;

// The query string gives every call a fresh app that reads TRUST_PROXY again.
// The routes, and so the rate-limit counters, are shared by all of them.
const loadApp = async (trustProxy: string | undefined) => {
  const previous = process.env.TRUST_PROXY;
  if (trustProxy === undefined) delete process.env.TRUST_PROXY;
  else process.env.TRUST_PROXY = trustProxy;
  try {
    return (await import(`../../server/src/app.ts?${++appCount}`)).default;
  } finally {
    if (previous === undefined) delete process.env.TRUST_PROXY;
    else process.env.TRUST_PROXY = previous;
  }
};

const startServer = async (trustProxy: string | undefined): Promise<string> => {
  const app = await loadApp(trustProxy);
  const server = await new Promise<Server>((resolve) => {
    const listening: Server = app.listen(0, "127.0.0.1", () => resolve(listening));
  });
  servers.push(server);
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/venues`;
};

beforeAll(async () => {
  baseUrl = await startServer("1"); // X-Forwarded-For sets the rate-limit key
});

afterAll(() => {
  for (const server of servers) server.close();
});

beforeEach(() => {
  rows.clear();
  writes = 0;
  failWith = null;
  clientIp = `10.0.0.${++clientCount}`;
});

const send = async (
  method: string,
  path: string,
  body?: unknown,
  { ip = clientIp, url = baseUrl } = {},
) => {
  const response = await fetch(url + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      "X-Forwarded-For": ip,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
};

const createVenue = async (): Promise<string> => {
  const created = await send("POST", "", { pin: KEY });
  expect(created.status).toBe(201);
  writes = 0;
  return created.body.slug;
};

const addLegacyVenue = (
  slug: string,
  venue_data: unknown,
  hashed_pin: string | null = null,
) => {
  const now = new Date();
  rows.set(slug, {
    slug,
    venue_data,
    hashed_pin,
    revision: 1,
    created_at: now,
    updated_at: now,
  });
};

test("POST creates an initialized venue with public fields only", async () => {
  const { status, body } = await send("POST", "", { pin: KEY });
  expect(status).toBe(201);
  expect(Object.keys(body).sort()).toEqual(
    ["created_at", "revision", "slug", "updated_at", "venue_data"],
  );
  expect(body.slug).toMatch(/^[a-z0-9]{10}$/);
  expect(body.revision).toBe(1);
  expect(body.venue_data).toEqual(emptyVenue);
  expect(rows.get(body.slug)?.hashed_pin).toMatch(/^\$2[aby]\$10\$/);
  expect(await send("GET", `/${body.slug}`)).toEqual({ status: 200, body });
});

test.each<[string, unknown]>([
  ["no PIN", {}],
  ["a legacy 4-digit PIN", { pin: LEGACY_PIN }],
  ["numeric PIN", { pin: 1234 }],
  ["a 21-character key", { pin: KEY.slice(1) }],
  ["a 23-character key", { pin: `${KEY}a` }],
  ["a key with a trailing newline", { pin: `${KEY}\n` }],
  ["a key outside the URL-safe alphabet", { pin: `${KEY.slice(1)}+` }],
  ["empty venue_data", { pin: KEY, venue_data: {} }],
  ["null venue_data", { pin: KEY, venue_data: null }],
  ["malformed JSON", '{"pin":'],
])("POST rejects %s without writing", async (_name, body) => {
  expect((await send("POST", "", body)).status).toBe(400);
  expect(writes).toBe(0);
});

test("malformed slugs are 400 and unknown venues are 404", async () => {
  const update = { pin: KEY, venue_data: emptyVenue, expectedRevision: 1 };
  for (const [slug, status] of [
    ["NOT-a-slug", 400],
    ["missing000", 404],
  ] as const) {
    expect((await send("GET", `/${slug}`)).status).toBe(status);
    expect((await send("PUT", `/${slug}`, update)).status).toBe(status);
    expect(
      (await send("POST", `/${slug}/validate-pin`, { pin: KEY })).status,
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
  expect(await send("POST", `/${slug}/validate-pin`, { pin: KEY })).toEqual({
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

  const update = { pin: KEY, venue_data: emptyVenue, expectedRevision: 1 };
  expect((await send("PUT", `/${slug}`, update)).status).toBe(403);
  expect((await send("POST", `/${slug}/validate-pin`, { pin: KEY })).status).toBe(403);
  expect(writes).toBe(0);
  expect(rows.get(slug)?.hashed_pin).toBeNull();
});

test("a legacy venue with a 4-digit PIN can still be unlocked and saved", async () => {
  const slug = "fox-chair-124";
  const hash = await Bun.password.hash(LEGACY_PIN, { algorithm: "bcrypt", cost: 10 });
  addLegacyVenue(slug, emptyVenue, hash);

  expect(await send("POST", `/${slug}/validate-pin`, { pin: LEGACY_PIN })).toEqual({
    status: 200,
    body: { success: true },
  });
  const update = { venue_data: emptyVenue, expectedRevision: 1 };
  expect((await send("PUT", `/${slug}`, { ...update, pin: KEY })).status).toBe(403);
  const saved = await send("PUT", `/${slug}`, { ...update, pin: LEGACY_PIN });
  expect(saved.status).toBe(200);
  expect(saved.body.revision).toBe(2);
  expect(rows.get(slug)?.hashed_pin).toBe(hash);
});

test("PUT and validate-pin reject malformed credentials", async () => {
  const slug = await createVenue();
  const update = { venue_data: emptyVenue, expectedRevision: 1 };
  for (const pin of ["123", "12345", 1234, KEY.slice(1), `${KEY}a`, null]) {
    expect((await send("PUT", `/${slug}`, { ...update, pin })).status).toBe(400);
    expect((await send("POST", `/${slug}/validate-pin`, { pin })).status).toBe(400);
  }
  expect(writes).toBe(0);
});

test("PUT rejects invalid data and revisions without writing", async () => {
  const slug = await createVenue();
  for (const body of [
    { pin: KEY, venue_data: {}, expectedRevision: 1 },
    { pin: KEY, venue_data: emptyVenue },
    { pin: KEY, venue_data: emptyVenue, expectedRevision: "1" },
    { pin: KEY, venue_data: emptyVenue, expectedRevision: 2 ** 31 },
  ]) {
    expect((await send("PUT", `/${slug}`, body)).status).toBe(400);
  }
  expect(writes).toBe(0);
});

test("concurrent PUTs of one revision give exactly one 200 and one 409", async () => {
  const slug = await createVenue();
  const save = (eventTitle: string) =>
    send("PUT", `/${slug}`, {
      pin: KEY,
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
    pin: KEY,
    venue_data: emptyVenue,
    revision: 2,
  });
  expect(retry.status).toBe(200);
  expect(retry.body.revision).toBe(3);
});

test("failed PINs are limited across PUT and validate-pin", async () => {
  const slug = await createVenue();
  const update = { pin: KEY, venue_data: emptyVenue };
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
  expect((await send("POST", `/${slug}/validate-pin`, { pin: KEY })).status).toBe(429);
  expect((await send("PUT", `/${slug}`, { ...update, expectedRevision: 12 })).status).toBe(429);
});

// Ten failed PINs, alternating between both routes that check one
const failTenPins = async (
  slug: string,
  target: (attempt: number) => { ip: string; url?: string },
) => {
  const wrong = { pin: "9999", venue_data: emptyVenue, expectedRevision: 1 };
  for (let attempt = 0; attempt < 10; attempt++) {
    const failed =
      attempt % 2
        ? await send("PUT", `/${slug}`, wrong, target(attempt))
        : await send("POST", `/${slug}/validate-pin`, wrong, target(attempt));
    expect(failed.status).toBe(403);
  }
};

test("TRUST_PROXY=1 limits each forwarded client separately", async () => {
  const slug = await createVenue();
  const update = { pin: KEY, venue_data: emptyVenue, expectedRevision: 1 };
  await failTenPins(slug, () => ({ ip: "203.0.113.10" }));
  for (const ip of ["203.0.113.10", "198.51.100.1, 203.0.113.10"]) {
    expect((await send("PUT", `/${slug}`, update, { ip })).status).toBe(429);
    expect(
      (await send("POST", `/${slug}/validate-pin`, { pin: KEY }, { ip })).status,
    ).toBe(429);
  }
  const other = await send("PUT", `/${slug}`, update, { ip: "203.0.113.11" });
  expect(other.status).toBe(200);
});

test("without a trusted proxy, X-Forwarded-For cannot bypass the limit", async () => {
  const slug = await createVenue();
  const update = { pin: KEY, venue_data: emptyVenue, expectedRevision: 1 };
  try {
    for (const [index, trustProxy] of [undefined, "false"].entries()) {
      // Both share the socket address as key, so start in a new limit window
      setSystemTime(new Date(Date.now() + index * 16 * 60 * 1000));
      const url = await startServer(trustProxy);
      await failTenPins(slug, (attempt) => ({ ip: `198.51.100.${attempt}`, url }));
      const spoofed = { ip: "198.51.100.99", url };
      expect((await send("PUT", `/${slug}`, update, spoofed)).status).toBe(429);
    }
  } finally {
    setSystemTime();
  }
});

test.each<[string | undefined, unknown]>([
  [undefined, false],
  ["", false],
  [" false ", false],
  ["0", false],
  [" 2 ", 2],
  ["loopback", ["loopback"]],
  [
    "linklocal, uniquelocal,192.0.2.1,10.0.0.0/8,2001:db8::1,2001:db8::/32",
    ["linklocal", "uniquelocal", "192.0.2.1", "10.0.0.0/8", "2001:db8::1", "2001:db8::/32"],
  ],
])("TRUST_PROXY=%p is accepted", async (value, expected) => {
  expect((await loadApp(value)).get("trust proxy")).toEqual(expected);
});

test.each([
  "true",
  "-1",
  "1.5",
  "0x1",
  "9007199254740992",
  "proxy.example",
  "256.0.0.1",
  "10.0.0.0/33",
  "10.0.0.0/0",
  "10.0.0.0/",
  "2001:db8::/129",
  "loopback,",
  "loopback,true",
  "loopback,1",
])("TRUST_PROXY=%p stops the app at startup", async (value) => {
  await expect(loadApp(value)).rejects.toThrow("Invalid TRUST_PROXY");
});

test("venue creation is rate limited", async () => {
  for (let attempt = 0; attempt < 20; attempt++) {
    expect((await send("POST", "", {})).status).toBe(400);
  }
  expect((await send("POST", "", { pin: KEY })).status).toBe(429);
  expect(writes).toBe(0);
});

test("oversized bodies and internal errors are sanitized", async () => {
  const oversized = await send("POST", "", { pin: KEY, pad: "x".repeat(1024 * 1024) });
  expect(oversized.status).toBe(413);

  failWith = new Error("connect ECONNREFUSED secret-host");
  expect(await send("GET", "/abcdefghij")).toEqual({
    status: 500,
    body: { message: "Something went wrong!" },
  });
});
