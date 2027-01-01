import { describe, expect, test } from "bun:test";
import { createStore, Provider } from "jotai";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { Header } from "../../src/components/Header";
import { editModeAtom, venuePinAtom } from "../../src/lib/atoms";

const KEY = "A-b_".repeat(5) + "42";

const renderHeader = (pin: string | null, isKeyStored: boolean): string => {
  const store = createStore();
  store.set(venuePinAtom, pin);
  store.set(editModeAtom, pin !== null);
  const ignore = () => {};
  return renderToString(
    createElement(
      Provider,
      { store },
      createElement(Header, {
        totalGuests: 0,
        onReset: ignore,
        onAddTable: ignore,
        onAddVenueElement: ignore,
        onAddVenueSpace: ignore,
        isVenueSpacePresent: true,
        isVenueSpaceLocked: false,
        onToggleVenueLock: ignore,
        onShowDisabledInfo: ignore,
        saveStatus: "saved",
        onToggleMobileSidebar: ignore,
        isMobileSidebarOpen: false,
        attemptUnlock: async () => ({ success: false }),
        slug: "aaaaaaaaaa",
        isLocalOnly: false,
        isKeyStored,
        onForgetKey: () => false,
      }),
    ),
  );
};

describe("edit key controls", () => {
  const forget = 'aria-label="Forget saved edit key"';
  const entry = 'aria-label="Enter edit key or 4-digit PIN to edit"';

  test("the key stays hidden until its dialog is opened", () => {
    const html = renderHeader(KEY, true);
    expect(html).toContain("Edit key");
    expect(html).not.toContain(KEY);
    expect(html).not.toContain(entry);
  });

  test("view-only mode offers to forget a key only if one is stored", () => {
    expect(renderHeader(null, true)).toContain(forget);
    const html = renderHeader(null, false);
    expect(html).toContain(entry);
    expect(html).not.toContain(forget);
  });
});
