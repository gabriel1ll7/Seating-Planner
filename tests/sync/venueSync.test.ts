import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createStore } from "jotai";
import type { Venue, VenueData } from "../../shared/types/venue";
import {
  addTableAtom,
  baseShapesAtom,
  canRedoAtom,
  canUndoAtom,
  editModeAtom,
  eventTitleAtom,
  historyAtom,
  modalStateAtom,
  redoAtom,
  selectedShapeIdAtom,
  tableCounterAtom,
  undoAtom,
  venueDataAtom,
  venuePinAtom,
} from "../../src/lib/atoms";
import {
  VenueApiError,
  getVenue,
  validatePinOnServer,
} from "../../src/lib/api/venues";
import { VenueSync, connectVenue } from "../../src/hooks/useVenuePersistence";

const SLUG_A = "aaaaaaaaaa";
const SLUG_B = "bbbbbbbbbb";
const PIN = "4826";
const EDIT_KEY = /^[A-Za-z0-9_-]{22}$/;

interface ApiCall {
  method: string;
  path: string;
  body: {
    pin?: string;
    venue_data?: VenueData;
    expectedRevision?: number;
  } | null;
  respond: (status: number, body: unknown) => Promise<void>;
  disconnect: () => Promise<void>;
}

const originalFetch = globalThis.fetch;
const originalStorage = Object.getOwnPropertyDescriptor(
  globalThis,
  "localStorage",
);
const originalConsoleError = console.error;
let calls: ApiCall[];
let stored: Map<string, string>;

const setStorage = (descriptor: PropertyDescriptor) =>
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    ...descriptor,
  });

const wait = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));
const puts = () => calls.filter((call) => call.method === "PUT");

const dataWith = (eventTitle: string): VenueData => ({
  shapes: [],
  guests: [],
  eventTitle,
  tableCounter: 1,
});

const venueWith = (
  slug: string,
  revision: number,
  eventTitle: string,
): Venue => ({
  slug,
  revision,
  venue_data: dataWith(eventTitle),
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
});

const cached = (slug: string) =>
  JSON.parse(stored.get(`venue-${slug}-data`) ?? "null");

/** A page load: new sync state and atoms, same browser storage. */
const loadPage = (saveDelay = 0) => ({
  sync: new VenueSync(saveDelay),
  store: createStore(),
});

beforeEach(() => {
  calls = [];
  stored = new Map();
  setStorage({
    value: {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => void stored.set(key, value),
      removeItem: (key: string) => void stored.delete(key),
    },
  });
  globalThis.fetch = ((path: string, init: RequestInit = {}) =>
    new Promise<Response>((resolve, reject) => {
      calls.push({
        method: init.method ?? "GET",
        path,
        body: init.body ? JSON.parse(init.body as string) : null,
        respond: (status, body) => {
          resolve(new Response(JSON.stringify(body), { status }));
          return wait(5) as Promise<void>;
        },
        disconnect: () => {
          reject(new TypeError("Failed to fetch"));
          return wait(5) as Promise<void>;
        },
      });
    })) as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  console.error = originalConsoleError;
  if (originalStorage) {
    Object.defineProperty(globalThis, "localStorage", originalStorage);
  } else {
    Reflect.deleteProperty(globalThis, "localStorage");
  }
});

/** Opens a venue that matches the server and unlocks it. */
const openUnlocked = (
  { sync, store }: ReturnType<typeof loadPage>,
  slug: string,
  revision = 1,
) => {
  const disconnect = connectVenue(sync, store, slug);
  sync.receive(slug, venueWith(slug, revision, `Title ${slug}`));
  sync.unlock(slug, PIN);
  return disconnect;
};

describe("reading never writes", () => {
  test("hydration, server updates and unlocking send no request", async () => {
    const page = loadPage();
    openUnlocked(page, SLUG_A);
    page.sync.receive(SLUG_A, venueWith(SLUG_A, 2, "Newer"));
    await wait(10);

    expect(page.store.get(eventTitleAtom)).toBe("Newer");
    expect(page.store.get(editModeAtom)).toBe(true);
    expect(page.sync.get(SLUG_A).dirty).toBe(false);
    expect(calls).toEqual([]);
  });

  test("changes in view-only mode are not saved", async () => {
    const { sync, store } = loadPage();
    connectVenue(sync, store, SLUG_A);
    sync.receive(SLUG_A, venueWith(SLUG_A, 1, "Server"));
    store.set(eventTitleAtom, "Not allowed");
    await wait(10);
    await sync.save(SLUG_A);

    expect(calls).toEqual([]);
    expect(cached(SLUG_A)).toMatchObject({
      dirty: false,
      venue_data: { eventTitle: "Server" },
    });
  });

  test("a failed fetch leaves the venue unseeded and sends no PUT", async () => {
    const { sync, store } = loadPage();
    connectVenue(sync, store, SLUG_A);
    const request = getVenue(SLUG_A);
    const failure = request.catch((error) => error);
    await calls[0].respond(500, { message: "Server error" });

    expect(await failure).toBeInstanceOf(VenueApiError);
    store.set(eventTitleAtom, "Typed while loading");
    await wait(10);
    expect(sync.get(SLUG_A).data).toBeNull();
    expect(stored.size).toBe(0);
    expect(puts()).toEqual([]);
  });

  test("PIN validation only posts to validate-pin", async () => {
    const wrong = validatePinOnServer(SLUG_A, PIN);
    await calls[0].respond(403, { message: "Invalid PIN." });
    expect(await wrong).toEqual({ success: false, message: "Invalid PIN." });

    const right = validatePinOnServer(SLUG_A, PIN);
    await calls[1].respond(200, { success: true });
    expect(await right).toEqual({ success: true });
    expect(calls.map(({ method, path }) => `${method} ${path}`)).toEqual([
      `POST /api/venues/${SLUG_A}/validate-pin`,
      `POST /api/venues/${SLUG_A}/validate-pin`,
    ]);
  });

  test("only edit keys and 4-digit PINs are sent for validation", async () => {
    const key = "A-b_".repeat(5) + "42";
    const right = validatePinOnServer(SLUG_A, key);
    expect(calls[0].body).toEqual({ pin: key });
    expect(calls[0].path).not.toContain(key);
    await calls[0].respond(200, { success: true });
    expect(await right).toEqual({ success: true });

    for (const invalid of ["", "123", "12345", key.slice(1), `${key}x`]) {
      const error = await validatePinOnServer(SLUG_A, invalid).catch((e) => e);
      expect(error).toBeInstanceOf(Error);
    }
    expect(calls).toHaveLength(1);
  });
});

describe("drafts", () => {
  test("an offline reload keeps the draft and its base revision", async () => {
    const before = loadPage();
    openUnlocked(before, SLUG_A, 3);
    before.store.set(eventTitleAtom, "Offline edit");
    await wait(5);
    await puts()[0].disconnect();
    expect(before.sync.get(SLUG_A)).toMatchObject({
      dirty: true,
      saving: false,
    });
    expect(before.sync.get(SLUG_A).saveError).not.toBeNull();

    calls = [];
    const after = loadPage();
    connectVenue(after.sync, after.store, SLUG_A);
    expect(after.store.get(eventTitleAtom)).toBe("Offline edit");
    expect(after.sync.get(SLUG_A)).toMatchObject({ dirty: true, revision: 3 });

    // Back online with an unchanged server: still nothing is sent on its own
    after.sync.receive(SLUG_A, venueWith(SLUG_A, 3, "Server"));
    after.sync.unlock(SLUG_A, PIN);
    await wait(10);
    expect(after.store.get(eventTitleAtom)).toBe("Offline edit");
    expect(calls).toEqual([]);

    void after.sync.save(SLUG_A);
    expect(puts()[0].body).toMatchObject({
      expectedRevision: 3,
      venue_data: { eventTitle: "Offline edit" },
    });
    await puts()[0].respond(200, venueWith(SLUG_A, 4, "Offline edit"));
    expect(cached(SLUG_A)).toMatchObject({ dirty: false, revision: 4 });
  });

  test("the server wins over a clean cache", () => {
    openUnlocked(loadPage(), SLUG_A, 1);
    const { sync, store } = loadPage();
    connectVenue(sync, store, SLUG_A);
    expect(store.get(eventTitleAtom)).toBe(`Title ${SLUG_A}`);
    sync.receive(SLUG_A, venueWith(SLUG_A, 2, "Server"));
    expect(store.get(eventTitleAtom)).toBe("Server");
    expect(cached(SLUG_A)).toMatchObject({ revision: 2, dirty: false });
  });

  test("a clean session does not overwrite another tab's draft", () => {
    const viewer = loadPage();
    connectVenue(viewer.sync, viewer.store, SLUG_A);
    viewer.sync.receive(SLUG_A, venueWith(SLUG_A, 1, "Server"));
    const draft = JSON.stringify({
      venue_data: dataWith("Other tab"),
      revision: 1,
      dirty: true,
    });
    stored.set(`venue-${SLUG_A}-data`, draft);
    viewer.sync.receive(SLUG_A, venueWith(SLUG_A, 2, "Newer"));
    expect(stored.get(`venue-${SLUG_A}-data`)).toBe(draft);
  });

  test("the PIN is never stored, and a legacy one moves into memory", async () => {
    stored.set(`venue-${SLUG_A}-data`, JSON.stringify(dataWith("Legacy")));
    stored.set(`venue-${SLUG_A}-pin`, PIN);
    stored.set(`venue-${SLUG_A}-editMode`, "true");
    const { sync, store } = loadPage();
    connectVenue(sync, store, SLUG_A);

    expect(store.get(venuePinAtom)).toBe(PIN);
    expect(sync.get(SLUG_A)).toMatchObject({ dirty: true, announcePin: true });
    store.set(eventTitleAtom, "Edited");
    await wait(5);
    expect([...stored.keys()]).toEqual([`venue-${SLUG_A}-data`]);
    expect(JSON.stringify([...stored])).not.toContain(PIN);

    // Unknown base revision: the user decides, nothing is overwritten
    sync.receive(SLUG_A, venueWith(SLUG_A, 7, "Server"));
    expect(sync.get(SLUG_A).conflict).toBe(true);
    expect(store.get(eventTitleAtom)).toBe("Edited");
    expect(puts()).toEqual([]);
  });

  test("blocked or corrupt storage does not break editing", async () => {
    console.error = () => {};
    stored.set(`venue-${SLUG_A}-data`, "{broken");
    const corrupt = loadPage();
    connectVenue(corrupt.sync, corrupt.store, SLUG_A);
    expect(corrupt.sync.get(SLUG_A).data).toBeNull();
    expect(stored.get(`venue-${SLUG_A}-data-unreadable`)).toBe("{broken");

    setStorage({
      get: () => {
        throw new Error("SecurityError");
      },
    });
    const blocked = loadPage();
    openUnlocked(blocked, SLUG_A);
    blocked.store.set(eventTitleAtom, "Edited");
    expect(blocked.sync.get(SLUG_A)).toMatchObject({
      dirty: true,
      stored: false,
    });
    await wait(5);
    expect(puts()).toHaveLength(1);
  });
});

describe("saving", () => {
  test("a pending save for A stays with A after switching to B", async () => {
    const page = loadPage(10);
    const { sync, store } = page;
    const disconnectA = openUnlocked(page, SLUG_A, 5);
    store.set(eventTitleAtom, "A edited");
    store.set(selectedShapeIdAtom, "table-1");
    store.set(modalStateAtom, { isOpen: true, chairId: "c", guestId: null });

    disconnectA();
    connectVenue(sync, store, SLUG_B);
    expect(store.get(selectedShapeIdAtom)).toBeNull();
    expect(store.get(modalStateAtom).isOpen).toBe(false);
    expect(store.get(editModeAtom)).toBe(false);
    sync.receive(SLUG_B, venueWith(SLUG_B, 9, "B"));

    await wait(20);
    expect(puts()).toHaveLength(1);
    expect(puts()[0].path).toBe(`/api/venues/${SLUG_A}`);
    expect(puts()[0].body).toMatchObject({
      pin: PIN,
      expectedRevision: 5,
      venue_data: { eventTitle: "A edited" },
    });

    await puts()[0].respond(200, venueWith(SLUG_A, 6, "A edited"));
    expect(store.get(venueDataAtom).eventTitle).toBe("B");
    expect(sync.get(SLUG_B)).toMatchObject({ revision: 9, dirty: false });
    expect(cached(SLUG_A)).toMatchObject({ revision: 6, dirty: false });
    expect(cached(SLUG_B).venue_data.eventTitle).toBe("B");
  });

  test("edits during a save are merged into one following save", async () => {
    const page = loadPage();
    const { sync, store } = page;
    openUnlocked(page, SLUG_A, 1);
    store.set(eventTitleAtom, "First");
    await wait(5);
    store.set(eventTitleAtom, "Second");
    await wait(5);
    store.set(eventTitleAtom, "Third");
    await wait(5);
    expect(puts()).toHaveLength(1);

    await puts()[0].respond(200, venueWith(SLUG_A, 2, "First"));
    expect(store.get(eventTitleAtom)).toBe("Third");
    expect(sync.get(SLUG_A)).toMatchObject({ dirty: true, saving: true });
    expect(puts()).toHaveLength(2);
    expect(puts()[1].body).toMatchObject({
      expectedRevision: 2,
      venue_data: { eventTitle: "Third" },
    });

    // A read that started before the save must not bring back old data
    await puts()[1].respond(200, venueWith(SLUG_A, 3, "Third"));
    sync.receive(SLUG_A, venueWith(SLUG_A, 1, "Old"));
    expect(store.get(eventTitleAtom)).toBe("Third");
    expect(sync.get(SLUG_A)).toMatchObject({ dirty: false, saving: false });
  });

  const openConflict = async () => {
    const page = loadPage();
    openUnlocked(page, SLUG_A, 1);
    page.store.set(eventTitleAtom, "Mine");
    await wait(5);
    await puts()[0].respond(409, venueWith(SLUG_A, 4, "Theirs"));
    expect(page.sync.get(SLUG_A)).toMatchObject({
      conflict: true,
      dirty: true,
      revision: 1,
    });
    page.store.set(eventTitleAtom, "Mine, continued");
    await wait(10);
    expect(puts()).toHaveLength(1);
    return page;
  };

  test("a 409 waits for the user, who can load the server version", async () => {
    const { sync, store } = await openConflict();
    sync.loadServerVersion(SLUG_A);
    await wait(10);
    expect(store.get(eventTitleAtom)).toBe("Theirs");
    expect(cached(SLUG_A)).toMatchObject({ revision: 4, dirty: false });
    expect(puts()).toHaveLength(1);
  });

  test("a 409 waits for the user, who can keep the draft", async () => {
    const { sync, store } = await openConflict();
    void sync.keepDraft(SLUG_A);
    expect(puts()[1].body).toMatchObject({
      expectedRevision: 4,
      venue_data: { eventTitle: "Mine, continued" },
    });
    await puts()[1].respond(200, venueWith(SLUG_A, 5, "Mine, continued"));
    expect(store.get(eventTitleAtom)).toBe("Mine, continued");
    expect(sync.get(SLUG_A)).toMatchObject({ dirty: false, conflict: false });
  });

  test("a rejected PIN returns to view-only mode and keeps the draft", async () => {
    const page = loadPage();
    openUnlocked(page, SLUG_A);
    page.store.set(eventTitleAtom, "Mine");
    await wait(5);
    await puts()[0].respond(403, { message: "Invalid PIN." });
    expect(page.store.get(editModeAtom)).toBe(false);
    expect(page.store.get(eventTitleAtom)).toBe("Mine");
    expect(cached(SLUG_A)).toMatchObject({ dirty: true, revision: 1 });
  });
});

describe("creating", () => {
  test("a venue exists on the server before its slug is returned", async () => {
    const { sync, store } = loadPage();
    const first = sync.start();
    expect(sync.start()).toBe(first);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ method: "POST", path: "/api/venues" });
    expect(calls[0].body?.pin).toMatch(EDIT_KEY);

    await calls[0].respond(201, venueWith(SLUG_A, 1, "My Event"));
    expect(await first).toBe(SLUG_A);
    connectVenue(sync, store, SLUG_A);
    expect(store.get(venuePinAtom)).toBe(calls[0].body!.pin!);
    expect(sync.get(SLUG_A)).toMatchObject({ dirty: false, revision: 1 });
  });

  test("an offline venue survives a reload and is created on request", async () => {
    const offline = loadPage();
    const starting = offline.sync.start();
    await calls[0].disconnect();
    const localSlug = await starting;
    connectVenue(offline.sync, offline.store, localSlug);
    offline.store.set(eventTitleAtom, "Made offline");
    await wait(10);
    expect(calls).toHaveLength(1);

    const { sync, store } = loadPage();
    connectVenue(sync, store, localSlug);
    const error = await getVenue(localSlug).catch((reason) => reason);
    expect(error).toMatchObject({ status: 404 });
    sync.missing(localSlug);
    expect(store.get(eventTitleAtom)).toBe("Made offline");
    expect(store.get(editModeAtom)).toBe(true);
    await wait(10);
    expect(calls).toHaveLength(1);

    void sync.save(localSlug);
    store.set(eventTitleAtom, "Edited while creating");
    await calls[1].respond(201, venueWith(SLUG_A, 1, "Made offline"));
    expect(calls[1].body?.venue_data?.eventTitle).toBe("Made offline");
    expect(sync.get(localSlug).slug).toBe(SLUG_A);
    expect(stored.has(`venue-${localSlug}-data`)).toBe(false);

    // The late edit follows the venue to its server slug
    expect(puts()[0]).toMatchObject({
      path: `/api/venues/${SLUG_A}`,
      body: {
        expectedRevision: 1,
        venue_data: { eventTitle: "Edited while creating" },
      },
    });
    sync.missing(localSlug);
    expect(sync.get(SLUG_A).localOnly).toBe(false);
  });

  test("an unsynced legacy venue is kept when the server has no such slug", async () => {
    const slug = "otter-table-123";
    stored.set(`venue-${slug}-data`, JSON.stringify(dataWith("Only here")));
    const { sync, store } = loadPage();
    connectVenue(sync, store, slug);
    sync.missing(slug);
    await wait(10);
    expect(store.get(eventTitleAtom)).toBe("Only here");
    expect(cached(slug)).toMatchObject({ dirty: true, revision: null });
    expect(calls).toEqual([]);
  });

  test("a legacy PIN is replaced before its venue is created again", async () => {
    const { sync, store } = loadPage();
    openUnlocked({ sync, store }, SLUG_A);
    store.set(eventTitleAtom, "Edited");
    await wait(5);
    expect(puts()[0].body?.pin).toBe(PIN);
    await puts()[0].respond(404, { message: "Venue not found." });

    const key = store.get(venuePinAtom);
    expect(key).toMatch(EDIT_KEY);
    sync.unlock(SLUG_A, PIN);
    expect(store.get(venuePinAtom)).toBe(key);
    void sync.save(SLUG_A);
    expect(calls[1]).toMatchObject({ method: "POST", body: { pin: key } });
    await calls[1].respond(201, venueWith(SLUG_B, 1, "Edited"));
    expect(sync.get(SLUG_A)).toMatchObject({
      slug: SLUG_B,
      pin: key,
      announcePin: true,
    });
  });

  test("edit keys stay out of venue data, URLs and the console", async () => {
    const logged: unknown[] = [];
    console.error = (...args) => void logged.push(...args);
    const online = loadPage();
    const creating = online.sync.start();
    await calls[0].respond(201, venueWith(SLUG_A, 1, "My Event"));
    connectVenue(online.sync, online.store, await creating);
    online.store.set(eventTitleAtom, "Edited");
    await wait(5);

    const offline = loadPage();
    const starting = offline.sync.start();
    await calls[2].disconnect();
    const localSlug = await starting;
    connectVenue(offline.sync, offline.store, localSlug);
    offline.store.set(eventTitleAtom, "Made offline");
    void offline.sync.save(localSlug);
    await calls[3].respond(201, venueWith(SLUG_B, 1, "Made offline"));

    const keys = [online, offline].map(({ store }) => store.get(venuePinAtom));
    expect(new Set(keys).size).toBe(2);
    const visible = JSON.stringify([
      [...stored].filter(([name]) => !name.endsWith("-edit-key")),
      [...stored.keys()],
      calls.map((call) => call.path),
      logged.map(String),
      localSlug,
    ]);
    for (const key of keys) {
      expect(key).toMatch(EDIT_KEY);
      expect(visible).not.toContain(key!);
    }
  });
});

describe("edit key on this device", () => {
  const KEY = "A-b_".repeat(5) + "42";
  const storedKey = (slug: string) => stored.get(`venue-${slug}-edit-key`);

  /** A creator whose new venue is on the server and open in the editor. */
  const openCreated = async () => {
    const page = loadPage();
    const creating = page.sync.start();
    await calls[0].respond(201, venueWith(SLUG_A, 1, "My Event"));
    connectVenue(page.sync, page.store, await creating);
    return { ...page, key: calls[0].body!.pin! };
  };

  const reload = (slug: string) => {
    const page = loadPage();
    connectVenue(page.sync, page.store, slug);
    return page;
  };

  const expectViewOnly = ({ sync, store }: ReturnType<typeof loadPage>) => {
    expect(store.get(editModeAtom)).toBe(false);
    expect(store.get(venuePinAtom)).toBeNull();
    expect(sync.get(SLUG_A).keyStored).toBe(false);
  };

  test("a creator can still edit after a reload", async () => {
    const { sync, key } = await openCreated();
    expect(sync.get(SLUG_A)).toMatchObject({
      keyStored: true,
      announcePin: true,
    });

    const after = reload(SLUG_A);
    expect(after.store.get(editModeAtom)).toBe(true);
    expect(after.sync.get(SLUG_A)).toMatchObject({
      pin: key,
      keyStored: true,
      announcePin: false,
    });
    after.sync.receive(SLUG_A, venueWith(SLUG_A, 1, "My Event"));
    await wait(5);
    expect(calls).toHaveLength(1);

    after.store.set(eventTitleAtom, "After reload");
    await wait(5);
    expect(puts()[0].body).toMatchObject({ pin: key, expectedRevision: 1 });
    expect(calls.map((call) => call.path).join()).not.toContain(key);
  });

  test("an offline venue keeps its key when it moves to the server", async () => {
    const offline = loadPage();
    const starting = offline.sync.start();
    await calls[0].disconnect();
    const localSlug = await starting;
    const key = calls[0].body!.pin!;
    expect(storedKey(localSlug)).toBe(key);

    const { sync, store } = reload(localSlug);
    sync.missing(localSlug);
    expect(store.get(venuePinAtom)).toBe(key);
    void sync.save(localSlug);
    expect(calls[1].body?.pin).toBe(key);
    await calls[1].respond(201, venueWith(SLUG_A, 1, "My Event"));
    expect(storedKey(localSlug)).toBeUndefined();
    expect(storedKey(SLUG_A)).toBe(key);
    expect(reload(SLUG_A).store.get(venuePinAtom)).toBe(key);
  });

  test("forgetting locks this venue only and keeps unsaved edits", async () => {
    stored.set(`venue-${SLUG_B}-edit-key`, KEY);
    const page = await openCreated();
    page.store.set(eventTitleAtom, "Unsaved");
    expect(page.sync.forgetKey(SLUG_A)).toBe(true);
    await wait(5);

    expectViewOnly(page);
    expect(storedKey(SLUG_A)).toBeUndefined();
    expect(storedKey(SLUG_B)).toBe(KEY);
    expect(puts()).toEqual([]);
    expect(page.sync.get(SLUG_A)).toMatchObject({
      dirty: true,
      scheduled: false,
      announcePin: false,
    });
    const after = reload(SLUG_A);
    expectViewOnly(after);
    expect(after.store.get(eventTitleAtom)).toBe("Unsaved");

    after.sync.unlock(SLUG_A, page.key);
    expect(reload(SLUG_A).store.get(venuePinAtom)).toBe(page.key);
  });

  for (const [status, answer] of [
    [200, venueWith(SLUG_A, 2, "First")],
    [403, { message: "Invalid edit key." }],
    [404, { message: "Venue not found." }],
    [409, venueWith(SLUG_A, 5, "Theirs")],
  ] as const) {
    test(`a save answered with ${status} does not bring a forgotten key back`, async () => {
      const page = await openCreated();
      page.store.set(eventTitleAtom, "First");
      await wait(5);
      page.store.set(eventTitleAtom, "Second");
      page.sync.forgetKey(SLUG_A);
      await puts()[0].respond(status, answer);

      expectViewOnly(page);
      expect(page.store.get(eventTitleAtom)).toBe("Second");
      expect(page.sync.get(SLUG_A)).toMatchObject({
        dirty: true,
        saving: false,
      });
      expect(calls).toHaveLength(2);
      expect(JSON.stringify([...stored])).not.toContain(page.key);
      expectViewOnly(reload(SLUG_A));
    });
  }

  test("a key forgotten while its venue moves to the server stays forgotten", async () => {
    const page = loadPage();
    const starting = page.sync.start();
    await calls[0].disconnect();
    const localSlug = await starting;
    connectVenue(page.sync, page.store, localSlug);
    void page.sync.save(localSlug);
    page.sync.forgetKey(localSlug);
    await calls[1].respond(201, venueWith(SLUG_A, 1, "My Event"));

    expect(page.sync.get(localSlug).slug).toBe(SLUG_A);
    expectViewOnly(page);
    expect(JSON.stringify([...stored])).not.toContain(calls[1].body!.pin!);
  });

  test("only strong keys are stored when unlocking", () => {
    const page = loadPage();
    openUnlocked(page, SLUG_A);
    expect(page.sync.get(SLUG_A)).toMatchObject({ pin: PIN, keyStored: false });
    expect(storedKey(SLUG_A)).toBeUndefined();
    page.sync.unlock(SLUG_A, KEY);
    expect(storedKey(SLUG_A)).toBe(KEY);
    page.sync.unlock(SLUG_A, PIN);
    expect(storedKey(SLUG_A)).toBeUndefined();

    stored.set(`venue-${SLUG_A}-edit-key`, PIN);
    expectViewOnly(reload(SLUG_A));
  });

  test("a rejected save does not delete the only stored key", async () => {
    const page = await openCreated();
    page.store.set(eventTitleAtom, "Mine");
    await wait(5);
    await puts()[0].respond(403, { message: "Forbidden" });
    expect(page.store.get(editModeAtom)).toBe(false);
    expect(page.sync.get(SLUG_A).keyStored).toBe(true);
    expect(storedKey(SLUG_A)).toBe(page.key);
    expect(page.sync.forgetKey(SLUG_A)).toBe(true);
    expectViewOnly(reload(SLUG_A));
  });

  test("storage that refuses the key never leaks it", async () => {
    const logged: unknown[] = [];
    console.error = (...args) => void logged.push(...args);
    setStorage({
      value: {
        getItem: (): null => null,
        setItem: (name: string, value: string) => {
          throw new Error(`Could not store ${value} as ${name}`);
        },
        removeItem: () => {
          throw new Error("SecurityError");
        },
      },
    });
    const page = await openCreated();
    expect(page.store.get(editModeAtom)).toBe(true);
    expect(page.sync.get(SLUG_A).keyStored).toBe(false);
    expect(logged.length).toBeGreaterThan(0);
    const output = logged
      .map((entry) => (entry instanceof Error ? entry.message : String(entry)))
      .join();
    expect(output).not.toContain(page.key);
    expect(page.sync.forgetKey(SLUG_A)).toBe(true);
    expectViewOnly(page);
    expectViewOnly(reload(SLUG_A));
  });

  test("forgetting reports a key that could not be removed", async () => {
    console.error = () => {};
    const page = await openCreated();
    const { localStorage } = globalThis;
    setStorage({
      value: {
        ...localStorage,
        removeItem: () => {
          throw new Error("SecurityError");
        },
      },
    });
    expect(page.sync.forgetKey(SLUG_A)).toBe(false);
    expect(page.store.get(editModeAtom)).toBe(false);
    expect(page.sync.get(SLUG_A).keyStored).toBe(true);
  });
});

describe("undo history", () => {
  afterEach(() => wait(5)); // Pending saves must not reach the next test

  const openEdited = () => {
    const page = loadPage();
    const disconnect = openUnlocked(page, SLUG_A);
    page.store.set(eventTitleAtom, "One");
    page.store.set(eventTitleAtom, "Two");
    return { ...page, disconnect };
  };
  const title = ({ store }: Pick<ReturnType<typeof loadPage>, "store">) =>
    store.get(eventTitleAtom);

  test("undo and redo restore the venue, clear the selection and autosave", async () => {
    const page = loadPage();
    const { store } = page;
    openUnlocked(page, SLUG_A);
    expect(store.get(canUndoAtom)).toBe(false);
    store.set(addTableAtom);
    const { shapes } = store.get(venueDataAtom);
    await wait(5);
    await puts()[0].respond(200, {
      ...venueWith(SLUG_A, 2, ""),
      venue_data: puts()[0].body!.venue_data,
    });

    store.set(selectedShapeIdAtom, shapes[0].id);
    store.set(modalStateAtom, { isOpen: true, chairId: "c", guestId: null });
    expect(store.set(undoAtom)).toBe(true);
    expect(store.get(baseShapesAtom)).toEqual([]);
    expect(store.get(tableCounterAtom)).toBe(1);
    expect(store.get(selectedShapeIdAtom)).toBeNull();
    expect(store.get(modalStateAtom).isOpen).toBe(false);
    expect(store.get(canUndoAtom)).toBe(false);
    await wait(5);
    expect(puts()[1].body).toMatchObject({
      expectedRevision: 2,
      venue_data: { shapes: [], tableCounter: 1 },
    });

    expect(store.set(redoAtom)).toBe(true);
    expect(store.get(baseShapesAtom)).toBe(shapes);
    expect(store.get(tableCounterAtom)).toBe(2);
    expect(store.get(canRedoAtom)).toBe(false);
    expect(store.set(redoAtom)).toBe(false);
  });

  test("keeps the last 50 steps", () => {
    const page = loadPage();
    openUnlocked(page, SLUG_A);
    for (let i = 1; i <= 60; i++) page.store.set(eventTitleAtom, `Edit ${i}`);
    expect(page.store.get(historyAtom).past).toHaveLength(50);
    let steps = 0;
    while (page.store.set(undoAtom)) steps++;
    expect(steps).toBe(50);
    expect(title(page)).toBe("Edit 10");
    expect(page.store.get(historyAtom).future).toHaveLength(50);
    while (page.store.set(redoAtom));
    expect(title(page)).toBe("Edit 60");
  });

  test("a new edit after an undo drops the redo steps", () => {
    const page = openEdited();
    page.store.set(undoAtom);
    expect(title(page)).toBe("One");
    page.store.set(eventTitleAtom, "Branch");
    expect(page.store.get(canRedoAtom)).toBe(false);
    page.store.set(undoAtom);
    expect(title(page)).toBe("One");
  });

  test("writes without a change add no step and keep the redo steps", () => {
    const page = openEdited();
    page.store.set(undoAtom);
    page.store.set(baseShapesAtom, (shapes) => [...shapes]);
    expect(page.store.get(historyAtom).past).toHaveLength(1);
    page.store.set(redoAtom);
    expect(title(page)).toBe("Two");
  });

  test("switching the venue clears the history", () => {
    const { sync, store, disconnect } = openEdited();
    store.set(undoAtom);
    disconnect();
    openUnlocked({ sync, store }, SLUG_B);
    expect(store.get(canUndoAtom)).toBe(false);
    expect(store.get(canRedoAtom)).toBe(false);
    store.set(undoAtom);
    expect(title({ store })).toBe(`Title ${SLUG_B}`);
  });

  test("confirming a save keeps the history, also with edits in flight", async () => {
    const page = openEdited();
    await wait(5);
    page.store.set(undoAtom);
    await puts()[0].respond(200, venueWith(SLUG_A, 2, "Two"));
    expect(title(page)).toBe("One");
    expect(puts()[1].body?.venue_data?.eventTitle).toBe("One");
    await puts()[1].respond(200, venueWith(SLUG_A, 3, "One"));
    // The query cache hands the saved venue back
    page.sync.receive(SLUG_A, venueWith(SLUG_A, 3, "One"));
    expect(page.sync.get(SLUG_A).dirty).toBe(false);

    page.store.set(redoAtom);
    expect(title(page)).toBe("Two");
    page.store.set(undoAtom);
    page.store.set(undoAtom);
    expect(title(page)).toBe(`Title ${SLUG_A}`);
  });

  test("a newer server version clears the history", async () => {
    const page = openEdited();
    await wait(5);
    await puts()[0].respond(200, venueWith(SLUG_A, 2, "Two"));
    expect(page.store.get(canUndoAtom)).toBe(true);
    page.sync.receive(SLUG_A, venueWith(SLUG_A, 3, "Theirs"));
    expect(title(page)).toBe("Theirs");
    expect(page.store.get(canUndoAtom)).toBe(false);
  });

  test("discarding the draft clears the history, even if it changes nothing", () => {
    const page = openEdited();
    page.store.set(undoAtom);
    page.store.set(undoAtom);
    expect(title(page)).toBe(`Title ${SLUG_A}`);
    page.sync.loadServerVersion(SLUG_A);
    expect(page.store.get(canRedoAtom)).toBe(false);
  });

  test("nothing is undone in view-only mode", async () => {
    const page = openEdited();
    await wait(5);
    await puts()[0].respond(403, { message: "Invalid edit key." });
    expect(page.store.get(canUndoAtom)).toBe(false);
    expect(page.store.set(undoAtom)).toBe(false);
    expect(title(page)).toBe("Two");
  });
});
