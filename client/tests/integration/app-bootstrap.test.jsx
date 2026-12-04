import { act } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("../../src/App.jsx", () => ({
  default: () => <h1>Mountain Hut bootstrap</h1>,
}));

let root;
let container;

vi.mock("react-dom/client", async (importOriginal) => {
  const actual = await importOriginal();

  return {
    ...actual,
    createRoot: vi.fn((element) => {
      root = actual.createRoot(element);
      return root;
    }),
  };
});

afterEach(() => {
  if (root) act(() => root.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
  vi.resetModules();
  vi.clearAllMocks();
});

it("mounts the application in the root element", async () => {
  container = document.createElement("div");
  container.id = "root";
  document.body.append(container);

  await act(async () => {
    await import("../../src/main.jsx");
  });

  expect(container.querySelector("h1")?.textContent).toBe(
    "Mountain Hut bootstrap",
  );
});

it("reports a missing root element rather than trying to mount", async () => {
  await expect(import("../../src/main.jsx")).rejects.toThrow(
    'Root element with id "root" was not found.',
  );
});
