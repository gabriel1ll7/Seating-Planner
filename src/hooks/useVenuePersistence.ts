import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
} from "react";
import { useStore, type createStore } from "jotai";
import { useQueryClient } from "@tanstack/react-query";
import { useParams, useNavigate } from "react-router-dom";
import {
  isEditKey,
  normalizeVenueData,
  recoverLegacyVenueData,
  type Venue,
  type VenueData,
} from "@shared/types/venue";
import { nanoid } from "nanoid";

import {
  venueDataAtom,
  editModeAtom,
  venuePinAtom,
  pinEntryAtom,
  venueSpaceLockedAtom,
  recordEditAtom,
  replaceVenueAtom,
} from "@/lib/atoms"; // Use @ alias for src/
import {
  VenueApiError,
  createLocalSlug,
  createVenue,
  isLocalSlug,
  isVenueMissing,
  updateVenue,
  validatePinOnServer,
} from "@/lib/api/venues";
import { useVenueQuery, venueQueryKey } from "./useVenueApi";

const SAVE_DELAY_MS = 2000;

// Protects every new venue. Older venues keep their 4-digit PIN.
const generateEditKey = (): string => nanoid(22);

// --- Browser cache ---
const LAST_VENUE_SLUG_KEY = "lastVenueSlug";

interface CachedVenue {
  venue_data: VenueData;
  /** Server revision the data is based on; null if it never had one. */
  revision: number | null;
  /** True while the data holds edits the server has not confirmed. */
  dirty: boolean;
}

/** Reading the `localStorage` property alone can throw when it is blocked. */
const withStorage = <T>(access: (storage: Storage) => T, fallback: T): T => {
  try {
    return access(globalThis.localStorage);
  } catch (error) {
    // Only the name, because a message could repeat the value being stored
    console.error(
      "Browser storage is not available:",
      error instanceof Error ? error.name : "unknown error",
    );
    return fallback;
  }
};

const cache = {
  key: (slug: string) => `venue-${slug}-data`,

  read: (slug: string): CachedVenue | null =>
    withStorage((storage) => {
      const raw = storage.getItem(cache.key(slug));
      if (!raw) return null;
      try {
        const stored = JSON.parse(raw);
        // Older versions stored the bare VenueData
        const isLegacy = !stored?.venue_data;
        const input = isLegacy ? stored : stored.venue_data;
        const venue_data =
          normalizeVenueData(input) ?? recoverLegacyVenueData(input);
        if (venue_data) {
          return {
            venue_data,
            revision: Number.isInteger(stored.revision)
              ? stored.revision
              : null,
            // Only devices that held the PIN could have unsaved legacy edits
            dirty: isLegacy
              ? cache.readLegacyPin(slug) !== null
              : stored.dirty !== false,
          };
        }
      } catch {
        // Unparsable, handled like any other unreadable entry
      }
      // The entry is about to be replaced, so keep a copy
      storage.setItem(`${cache.key(slug)}-unreadable`, raw);
      return null;
    }, null),

  write: (slug: string, venue: CachedVenue): boolean =>
    withStorage((storage) => {
      storage.setItem(cache.key(slug), JSON.stringify(venue));
      return true;
    }, false),

  remove: (slug: string): void =>
    withStorage((storage) => storage.removeItem(cache.key(slug)), undefined),

  // Each venue's edit key has its own entry, so reloading stays editable
  editKeyName: (slug: string) => `venue-${slug}-edit-key`,

  readKey: (slug: string): string | null =>
    withStorage((storage) => {
      const key = storage.getItem(cache.editKeyName(slug));
      return isEditKey(key) ? key : null;
    }, null),

  /** Stores strong keys only. Returns whether the browser keeps the key. */
  writeKey: (slug: string, key: string | null): boolean =>
    isEditKey(key) &&
    withStorage((storage) => {
      storage.setItem(cache.editKeyName(slug), key);
      return true;
    }, false),

  removeKey: (slug: string): boolean =>
    withStorage((storage) => {
      storage.removeItem(cache.editKeyName(slug));
      return true;
    }, false),

  // Older versions stored the PIN. It is only read to move it into memory.
  readLegacyPin: (slug: string): string | null =>
    withStorage((storage) => {
      const pin = storage.getItem(`venue-${slug}-pin`);
      return pin && /^\d{4}$/.test(pin) ? pin : null;
    }, null),

  removeLegacyPin: (slug: string): void =>
    withStorage((storage) => {
      storage.removeItem(`venue-${slug}-pin`);
      storage.removeItem(`venue-${slug}-editMode`);
    }, undefined),

  readLastSlug: (): string | null =>
    withStorage((storage) => storage.getItem(LAST_VENUE_SLUG_KEY), null),

  writeLastSlug: (slug: string): void =>
    withStorage(
      (storage) => storage.setItem(LAST_VENUE_SLUG_KEY, slug),
      undefined,
    ),
};

// --- Sync state ---
export interface VenueSession {
  slug: string;
  data: VenueData | null;
  /** Server revision `data` is based on. */
  revision: number | null;
  /** Latest venue received from the server. */
  server: Venue | null;
  /** Edit key or legacy PIN in use; null means view-only. */
  pin: string | null;
  /** The browser keeps the edit key, so a reload stays editable. */
  keyStored: boolean;
  /** The user locked editing here. Only entering a key may undo that. */
  locked: boolean;
  /** The user should back up the key, because it cannot be recovered. */
  announcePin: boolean;
  /** `data` holds edits the server has not confirmed. */
  dirty: boolean;
  /** The browser cache holds the latest `data`. */
  stored: boolean;
  scheduled: boolean;
  saving: boolean;
  /** The server has changes `data` is not based on. */
  conflict: boolean;
  /** The server has no venue for this slug. */
  localOnly: boolean;
  saveError: Error | null;
  /** Times the user dropped the draft. Undo must not bring it back. */
  discards: number;
}

const NO_SESSION: VenueSession = {
  slug: "",
  data: null,
  revision: null,
  server: null,
  pin: null,
  keyStored: false,
  locked: false,
  announcePin: false,
  dirty: false,
  stored: true,
  scheduled: false,
  saving: false,
  conflict: false,
  localOnly: false,
  saveError: null,
  discards: 0,
};

// Normalizing gives both sides the same fields in the same order
const hasSameContent = (a: VenueData, b: VenueData): boolean =>
  JSON.stringify(normalizeVenueData(a)) ===
  JSON.stringify(normalizeVenueData(b));

/**
 * Holds one session per slug, so a save keeps the slug, key and revision it
 * started with even after the user opens another venue. Only `save` writes to
 * the server, and only an edit or an explicit user action leads to it.
 */
export class VenueSync {
  private sessions = new Map<string, VenueSession>();
  /** Local slugs that got a server slug when they were saved. */
  private moved = new Map<string, string>();
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  private listeners = new Set<() => void>();
  private starting: Promise<string> | null = null;
  private saveDelay: number;
  onSaved: (venue: Venue) => void = () => {};

  constructor(saveDelay = SAVE_DELAY_MS) {
    this.saveDelay = saveDelay;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  get(slug: string): VenueSession {
    return this.sessions.get(this.moved.get(slug) ?? slug) ?? NO_SESSION;
  }

  /** Loads the cached venue. The server copy arrives through `receive`. */
  open(slug: string): void {
    if (this.get(slug) !== NO_SESSION) return;
    const cached = cache.read(slug);
    const key = cache.readKey(slug);
    const legacyPin = cache.readLegacyPin(slug);
    // The stored PIN marks a legacy draft as dirty until that is written down
    if (!cached || cache.write(slug, cached)) cache.removeLegacyPin(slug);
    this.put({
      ...NO_SESSION,
      slug,
      data: cached?.venue_data ?? null,
      revision: cached?.revision ?? null,
      dirty: cached?.dirty ?? false,
      pin: key ?? legacyPin,
      keyStored: key !== null,
      announcePin: key === null && legacyPin !== null,
    });
  }

  /** Creates a venue, or a local draft if the server cannot. Returns its slug. */
  start(): Promise<string> {
    this.starting ??= this.createBlank().finally(() => {
      this.starting = null;
    });
    return this.starting;
  }

  /** Applies a venue read from the server, without ever dropping a draft. */
  receive(slug: string, venue: Venue): void {
    const session = this.get(slug);
    const isStale = venue.revision < (session.server?.revision ?? 0);
    if (session === NO_SESSION || session.saving || isStale) return;

    if (
      session.dirty &&
      session.data &&
      !hasSameContent(session.data, venue.venue_data)
    ) {
      this.update(slug, {
        server: venue,
        localOnly: false,
        conflict: venue.revision !== session.revision,
      });
      return;
    }
    // A draft in the cache of a clean session belongs to another tab
    this.accept(slug, venue, session.dirty || !cache.read(slug)?.dirty);
  }

  /** The server has no such venue: keep the local copy as an unsaved draft. */
  missing(slug: string): void {
    const session = this.get(slug);
    if (!session.data || session.saving || session.localOnly) return;
    if (session.slug !== slug) return; // The draft already has a server slug
    this.cancelTimer(slug);
    let { pin, keyStored } = session;
    // A 4-digit PIN is too weak to create a venue with
    if (!session.locked && !isEditKey(pin)) {
      pin = generateEditKey();
      // Another slug may exist on the server after all, and this key cannot open it
      keyStored = isLocalSlug(slug) && cache.writeKey(slug, pin);
    }
    this.update(slug, {
      localOnly: true,
      dirty: true,
      scheduled: false,
      conflict: false,
      revision: null,
      server: null,
      pin,
      keyStored,
      announcePin: false, // Once the venue is saved
    });
    this.persist(slug);
  }

  /** Records a user edit and schedules one save for all edits in the interval. */
  edit(slug: string, data: VenueData): void {
    const session = this.get(slug);
    if (!session.data || !session.pin || isSameState(session.data, data)) {
      return;
    }
    const canSave =
      session.revision !== null && !session.conflict && !session.localOnly;
    this.update(slug, { data, dirty: true, scheduled: canSave });
    this.persist(slug);
    if (canSave) {
      this.cancelTimer(session.slug);
      this.timers.set(
        session.slug,
        setTimeout(() => void this.save(session.slug), this.saveDelay),
      );
    }
  }

  /** Enables editing. Any existing draft waits for an edit or explicit save. */
  unlock(requestedSlug: string, pin: string): void {
    const session = this.get(requestedSlug);
    // A local draft is created with its own key, never with an older PIN
    if (session === NO_SESSION || session.localOnly) return;
    const { slug } = session;
    // A venue opened with a PIN has no edit key, so a stored one is wrong
    if (!isEditKey(pin)) cache.removeKey(slug);
    this.update(slug, {
      pin,
      keyStored: cache.writeKey(slug, pin),
      locked: false,
      saveError: null,
    });
  }

  /**
   * Removes the edit key from this browser and makes the venue view-only. A
   * running save still finishes, and unsaved edits stay as a draft. Returns
   * false if the browser may still hold the key.
   */
  forgetKey(requestedSlug: string): boolean {
    const session = this.get(requestedSlug);
    if (session === NO_SESSION) return false;
    const { slug } = session;
    this.cancelTimer(slug);
    // A legacy PIN stays stored only while its draft could not be rewritten
    const removed =
      (cache.removeKey(slug) || !session.keyStored) &&
      cache.readLegacyPin(slug) === null;
    this.update(slug, {
      pin: null,
      keyStored: !removed,
      locked: true,
      announcePin: false,
      scheduled: false,
    });
    return removed;
  }

  /** Sends the latest draft. One request per slug runs at a time. */
  async save(requestedSlug: string): Promise<void> {
    const { slug, data, pin, dirty, saving, conflict, revision, localOnly } =
      this.get(requestedSlug);
    this.cancelTimer(slug);
    if (
      !data ||
      !pin ||
      !dirty ||
      saving ||
      conflict ||
      (revision === null && !localOnly)
    ) {
      this.update(slug, { scheduled: false });
      return;
    }

    this.update(slug, { scheduled: false, saving: true, saveError: null });
    let venue: Venue;
    try {
      venue = localOnly
        ? await createVenue({ pin, venue_data: data })
        : await updateVenue(slug, {
            pin,
            venue_data: data,
            expectedRevision: revision!,
          });
    } catch (error) {
      this.saveFailed(slug, error);
      return;
    }

    const latest = this.get(slug);
    const hasNewerEdits = latest.data !== data;
    let { keyStored } = latest;
    if (localOnly) {
      this.moved.set(slug, venue.slug);
      this.sessions.delete(slug);
      // `latest`, not `pin`: the user may have forgotten the key meanwhile
      cache.removeKey(slug);
      keyStored = cache.writeKey(venue.slug, latest.pin);
    }
    this.put({
      ...latest,
      slug: venue.slug,
      revision: venue.revision,
      server: venue,
      saving: false,
      localOnly: false,
      dirty: hasNewerEdits,
      keyStored,
      announcePin: latest.pin !== null && (latest.announcePin || localOnly),
    });
    this.persist(venue.slug);
    if (localOnly && this.get(venue.slug).stored) cache.remove(slug);
    this.onSaved(venue);
    if (hasNewerEdits && !this.timers.has(venue.slug)) {
      await this.save(venue.slug);
    }
  }

  /** Conflict recovery: save the draft on top of the server version. */
  async keepDraft(slug: string): Promise<void> {
    const { conflict, server } = this.get(slug);
    if (!conflict || !server) return;
    this.update(slug, { conflict: false, revision: server.revision });
    this.persist(slug);
    await this.save(slug);
  }

  /** Discards the draft for the server version. */
  loadServerVersion(slug: string): void {
    const { server, saving, discards } = this.get(slug);
    if (!server || saving) return;
    this.cancelTimer(slug);
    this.update(slug, { discards: discards + 1 });
    this.accept(slug, server);
  }

  private async createBlank(): Promise<string> {
    const pin = generateEditKey();
    const data: VenueData = {
      shapes: [],
      guests: [],
      eventTitle: "My Event",
      tableCounter: 1,
    };
    let session: VenueSession;
    try {
      const venue = await createVenue({ pin, venue_data: data });
      session = {
        ...NO_SESSION,
        slug: venue.slug,
        data: venue.venue_data,
        revision: venue.revision,
        server: venue,
        pin,
        keyStored: cache.writeKey(venue.slug, pin),
        announcePin: true,
      };
      this.onSaved(venue);
    } catch (error) {
      const slug = createLocalSlug();
      session = {
        ...NO_SESSION,
        slug,
        data,
        pin,
        keyStored: cache.writeKey(slug, pin),
        dirty: true,
        localOnly: true,
        saveError: error instanceof Error ? error : new Error(String(error)),
      };
    }
    this.put(session);
    this.persist(session.slug);
    return session.slug;
  }

  private saveFailed(slug: string, error: unknown): void {
    const status = error instanceof VenueApiError ? error.status : null;
    this.update(slug, {
      saving: false,
      saveError: error instanceof Error ? error : new Error(String(error)),
    });
    if (error instanceof VenueApiError && error.current) {
      this.update(slug, { server: null, saveError: null });
      this.receive(slug, error.current);
    } else if (status === 404) {
      this.missing(slug);
    } else if (status === 401 || status === 403) {
      // The stored key stays: a proxy can also answer 403, and removing the
      // only copy would lock the creator out
      this.update(slug, { pin: null });
    }
  }

  private accept(slug: string, venue: Venue, writeCache = true): void {
    const { data } = this.get(slug);
    this.update(slug, {
      // Keep the current objects if nothing changed, so the canvas stays as is
      data:
        data && hasSameContent(data, venue.venue_data)
          ? data
          : venue.venue_data,
      revision: venue.revision,
      server: venue,
      dirty: false,
      scheduled: false,
      conflict: false,
      localOnly: false,
      saveError: null,
    });
    if (writeCache) this.persist(slug);
  }

  private persist(slug: string): void {
    const session = this.get(slug);
    if (!session.data) return;
    const stored = cache.write(session.slug, {
      venue_data: session.data,
      revision: session.revision,
      dirty: session.dirty,
    });
    if (stored !== session.stored) this.update(slug, { stored });
  }

  private cancelTimer(slug: string): void {
    clearTimeout(this.timers.get(slug));
    this.timers.delete(slug);
  }

  private update(slug: string, changes: Partial<VenueSession>): void {
    const session = this.get(slug);
    if (session !== NO_SESSION) this.put({ ...session, ...changes });
  }

  private put(session: VenueSession): void {
    this.sessions.set(session.slug, session);
    this.listeners.forEach((listener) => listener());
  }
}

// --- Connection to the editor atoms ---
const isSameState = (a: VenueData, b: VenueData): boolean =>
  a.shapes === b.shapes &&
  a.guests === b.guests &&
  a.eventTitle === b.eventTitle &&
  a.tableCounter === b.tableCounter;

/** Shows a venue in the editor and records its edits until disconnected. */
export const connectVenue = (
  sync: VenueSync,
  store: ReturnType<typeof createStore>,
  slug: string,
): (() => void) => {
  let seenDiscards = 0;
  const show = () => {
    const { data, pin, discards } = sync.get(slug);
    store.set(venuePinAtom, pin);
    store.set(editModeAtom, pin !== null);
    if (
      data &&
      (discards !== seenDiscards ||
        !isSameState(store.get(venueDataAtom), data))
    ) {
      seenDiscards = discards;
      store.set(replaceVenueAtom, data);
    }
  };

  // Drops the selection and the undo history of the previous venue
  store.set(replaceVenueAtom, store.get(venueDataAtom));
  store.set(pinEntryAtom, "");
  store.set(venueSpaceLockedAtom, false);
  sync.open(slug);
  show();
  const stopShowing = sync.subscribe(show);
  const stopRecording = store.sub(venueDataAtom, () => {
    const { data, pin } = sync.get(slug);
    if (data && pin) store.set(recordEditAtom);
    sync.edit(slug, store.get(venueDataAtom));
  });
  return () => {
    stopShowing();
    stopRecording();
  };
};

// Outlives the component, so pending saves finish after navigation
const venueSync = new VenueSync();

export const useVenuePersistence = () => {
  const { slug } = useParams<{ slug?: string }>(); // Get slug from URL
  const navigate = useNavigate();
  const store = useStore();
  const queryClient = useQueryClient();
  const session = useSyncExternalStore(venueSync.subscribe, () =>
    venueSync.get(slug ?? ""),
  );
  const { data: serverVenue, error: loadError, refetch } = useVenueQuery(slug);
  const hasData = session.data !== null;
  const isMissing = isVenueMissing(loadError);

  const currentSlug = useRef(slug);
  useLayoutEffect(() => {
    currentSlug.current = slug;
    if (slug) return connectVenue(venueSync, store, slug);
  }, [slug, store]);

  useEffect(() => {
    venueSync.onSaved = (venue) =>
      queryClient.setQueryData<Venue>(venueQueryKey(venue.slug), venue);
  }, [queryClient]);

  useEffect(() => {
    if (slug && serverVenue?.slug === slug) {
      venueSync.receive(slug, serverVenue);
    }
  }, [slug, serverVenue]);

  useEffect(() => {
    if (slug && isMissing) venueSync.missing(slug);
  }, [slug, isMissing]);

  useEffect(() => {
    if (!slug || !hasData) return;
    cache.writeLastSlug(session.slug);
    // A local draft got its server slug
    if (session.slug !== slug) navigate(`/${session.slug}`, { replace: true });
  }, [slug, hasData, session.slug, navigate]);

  // Opens the new venue once it exists; until then the current one stays as is
  const handleResetVenue = useCallback(async () => {
    const startedFrom = currentSlug.current;
    const newSlug = await venueSync.start();
    if (currentSlug.current === startedFrom) {
      navigate(`/${newSlug}`, { replace: true });
    }
  }, [navigate]);

  useEffect(() => {
    if (slug) return;
    const lastSlug = cache.readLastSlug();
    if (lastSlug) navigate(`/${lastSlug}`, { replace: true });
    else void handleResetVenue();
  }, [slug, navigate, handleResetVenue]);

  const attemptUnlock = useCallback(
    async (
      pinAttempt: string,
    ): Promise<{ success: boolean; message?: string; keyStored?: boolean }> => {
      if (!slug) return { success: false, message: "No venue loaded." };
      const result = await validatePinOnServer(slug, pinAttempt);
      if (!result.success) return result;
      venueSync.unlock(slug, pinAttempt);
      return { ...result, keyStored: venueSync.get(slug).keyStored };
    },
    [slug],
  );

  const forgetKey = useCallback(
    () => (slug ? venueSync.forgetKey(slug) : false),
    [slug],
  );

  const retrySave = useCallback(() => {
    if (!slug) return;
    const { revision, localOnly } = venueSync.get(slug);
    // A draft without a base revision has to be compared with the server first
    if (revision === null && !localOnly) void refetch();
    else void venueSync.save(slug);
  }, [slug, refetch]);

  const keepDraft = useCallback(() => {
    if (slug) void venueSync.keepDraft(slug);
  }, [slug]);

  const loadServerVersion = useCallback(() => {
    if (slug) venueSync.loadServerVersion(slug);
  }, [slug]);

  return {
    session,
    isLoading: !hasData && !loadError,
    isMissing,
    loadError,
    retryLoad: refetch,
    handleResetVenue,
    attemptUnlock,
    forgetKey,
    retrySave,
    keepDraft,
    loadServerVersion,
  };
};
