import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createStore } from "jotai";
import type { Venue, VenueData } from "../../shared/types/venue";
import {
  editModeAtom,
  eventTitleAtom,
  modalStateAtom,
  selectedShapeIdAtom,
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
    expect(calls[0].body?.pin).toMatch(/^\d{4}$/);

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
});
