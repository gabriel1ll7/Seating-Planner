import { afterEach, describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import {
  ThemeProvider,
  readStoredTheme,
  storeTheme,
  useTheme,
} from "../../src/components/ThemeProvider";

const KEY = "theme";
const originalStorage = Object.getOwnPropertyDescriptor(
  globalThis,
  "localStorage",
);

const setStorage = (descriptor: PropertyDescriptor) =>
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    ...descriptor,
  });

const ShowTheme = () => useTheme().theme;
const renderTheme = () =>
  renderToString(
    createElement(
      ThemeProvider,
      { defaultTheme: "light", storageKey: KEY, children: null },
      createElement(ShowTheme),
    ),
  );

afterEach(() => {
  if (originalStorage) {
    Object.defineProperty(globalThis, "localStorage", originalStorage);
  } else {
    Reflect.deleteProperty(globalThis, "localStorage");
  }
});

describe("stored theme", () => {
  test("is used only if it is a known theme", () => {
    const stored = new Map<string, string>();
    setStorage({
      value: {
        getItem: (key: string) => stored.get(key) ?? null,
        setItem: (key: string, value: string) => void stored.set(key, value),
      },
    });
    expect(readStoredTheme(KEY, "system")).toBe("system");
    for (const theme of ["dark", "light", "system"] as const) {
      storeTheme(KEY, theme);
      expect(readStoredTheme(KEY, "dark")).toBe(theme);
    }
    storeTheme(KEY, "dark");
    expect(renderTheme()).toBe("dark");
    stored.set(KEY, "purple");
    expect(renderTheme()).toBe("light");
  });

  test("falls back to the default when storage is blocked", () => {
    setStorage({
      get: () => {
        throw new Error("SecurityError");
      },
    });
    expect(renderTheme()).toBe("light");
    expect(() => storeTheme(KEY, "dark")).not.toThrow();
  });
});
