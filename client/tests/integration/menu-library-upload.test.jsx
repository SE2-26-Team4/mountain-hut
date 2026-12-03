import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import MenuEditorModal from "../../src/components/menu/MenuEditorModal.jsx";

const slot = {
  id: 42,
  name: "Lunch",
  slotDate: "2092-12-02",
  startTime: "12:00",
  endTime: "13:00",
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function openLibrary(initialMenu) {
  render(
    <MenuEditorModal
      slot={slot}
      date={slot.slotDate}
      initialMenu={initialMenu}
      previousMenus={[]}
      previousMenusError=""
      requestError=""
      isSubmitting={false}
      onHide={vi.fn()}
      onSave={vi.fn().mockResolvedValue(true)}
    />,
  );
  fireEvent.click(
    screen.getByRole("button", {
      name: initialMenu ? "Edit photo" : "Add photo",
    }),
  );
  return screen.findByRole("dialog", { name: "Image library" });
}

function upload(scope, file) {
  fireEvent.change(scope.getByLabelText("Upload image"), {
    target: { files: [file] },
  });
}

it("validates the file, reports an upload failure and selects a successful retry", async () => {
  let uploads = 0;
  const request = vi.fn(async (_url, options) => {
    if (options.method !== "POST") return Response.json({ images: [] });
    uploads += 1;
    return uploads === 1
      ? Response.json(
          { error: { message: "Upload unavailable" } },
          { status: 500 },
        )
      : Response.json({ image: { id: "soup", name: "Soup.jpg" } });
  });
  vi.stubGlobal("fetch", request);

  const scope = within(await openLibrary());
  upload(scope, new File(["invalid"], "notes.txt", { type: "text/plain" }));
  expect(scope.getByRole("alert").textContent).toContain(
    "Choose a JPG, PNG or WebP",
  );
  expect(uploads).toBe(0);

  const file = new File(["photo"], "Soup.jpg", { type: "image/jpeg" });
  upload(scope, file);
  expect(await scope.findByText("Upload unavailable")).toBeTruthy();
  upload(scope, file);
  expect((await scope.findByLabelText("Soup.jpg")).checked).toBe(true);
  expect(request).toHaveBeenCalledWith(
    "/api/capacity/menu-images",
    expect.objectContaining({
      method: "POST",
      body: file,
      headers: expect.objectContaining({ "Content-Type": "image/jpeg" }),
    }),
  );
  fireEvent.click(scope.getByRole("button", { name: "Use selected image" }));
  expect(
    await screen.findByRole("button", { name: "Edit photo" }),
  ).toBeTruthy();
});

it("keeps an archived photo on its dish until the editor explicitly removes it", async () => {
  const request = vi.fn(async () => Response.json({ images: [] }));
  vi.stubGlobal("fetch", request);

  const scope = within(
    await openLibrary({
      type: "Set menu",
      notes: "",
      dishes: [
        {
          id: "dish",
          name: "Soup",
          ingredients: "",
          allergens: [],
          imageId: "archived",
        },
      ],
    }),
  );
  expect(scope.getByRole("heading", { name: "Current photo" })).toBeTruthy();
  expect(scope.getByText("No images in the library yet.")).toBeTruthy();
  fireEvent.click(
    scope.getByRole("button", { name: "Remove photo from dish" }),
  );
  expect(await screen.findByRole("button", { name: "Add photo" })).toBeTruthy();
  expect(
    request.mock.calls.some(([, options]) => options?.method === "DELETE"),
  ).toBe(false);
});

it("keeps the photo in the library after a failed deletion and removes it on retry", async () => {
  let deleteCount = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url, options) => {
      if (url.endsWith("/demo/menu-images")) {
        return Response.json({ images: [] });
      }

      if (options.method !== "DELETE") {
        return Response.json({ images: [{ id: "soup", name: "Soup.jpg" }] });
      }

      deleteCount += 1;
      return deleteCount === 1
        ? Response.json(
            { error: { message: "Removal unavailable" } },
            { status: 500 },
          )
        : new Response(null, { status: 204 });
    }),
  );

  const library = within(await openLibrary());
  fireEvent.click(
    await library.findByRole("button", {
      name: "Remove Soup.jpg from the library",
    }),
  );

  const confirmation = within(
    await screen.findByRole("dialog", {
      name: "Remove photo from library?",
    }),
  );
  const remove = confirmation.getByRole("button", {
    name: "Remove from library",
  });

  fireEvent.click(remove);
  expect(await confirmation.findByText("Removal unavailable")).toBeTruthy();
  expect(library.getByLabelText("Soup.jpg")).toBeTruthy();

  fireEvent.click(remove);
  expect(
    await library.findByText("No images in the library yet."),
  ).toBeTruthy();
  expect(library.queryByLabelText("Soup.jpg")).toBeNull();
});
