import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import MenuEditorModal from "../../src/components/menu/MenuEditorModal.jsx";

const slot = {
  id: 42,
  name: "Lunch",
  slotDate: "2092-12-02",
  startTime: "12:00",
  endTime: "13:00",
};

const libraryImage = {
  id: "staff-photo",
  name: "Barley soup.jpg",
};

function renderMenuEditor(props = {}) {
  const onSave = vi.fn().mockResolvedValue(true);

  render(
    <MenuEditorModal
      slot={slot}
      date={slot.slotDate}
      previousMenus={[]}
      previousMenusError=""
      requestError=""
      isSubmitting={false}
      onHide={vi.fn()}
      onSave={onSave}
      {...props}
    />,
  );

  return { onSave };
}

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url) => {
      if (String(url).endsWith("/demo/menu-images")) {
        return Response.json({ images: [] });
      }
      if (String(url).endsWith("/capacity/menu-images")) {
        return Response.json({ images: [libraryImage] });
      }
      throw new Error(`Unexpected request: ${url}`);
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("staff menu editor", () => {
  it("explains why an empty menu cannot be saved and saves a named dish", async () => {
    const { onSave } = renderMenuEditor();
    const saveButton = screen.getByRole("button", { name: "Save menu" });

    expect(saveButton.disabled).toBe(true);
    expect(
      screen.getByText("Add at least one dish or write a menu note."),
    ).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Ingredients"), {
      target: { value: "barley and celery" },
    });

    expect(saveButton.disabled).toBe(false);
    fireEvent.click(saveButton);
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByText("Enter a name for this dish.")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Dish name"), {
      target: { value: "Barley Soup" },
    });
    fireEvent.click(saveButton);

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith(
        expect.objectContaining({
          dishes: [
            expect.objectContaining({
              name: "Barley Soup",
              ingredients: "barley and celery",
            }),
          ],
        }),
      );
    });
  });

  it("shows a request error in the editor", () => {
    renderMenuEditor({ requestError: "The menu could not be saved." });

    expect(screen.getByRole("alert").textContent).toContain(
      "The menu could not be saved.",
    );
  });

  it("assigns an existing library photo to a dish", async () => {
    const { onSave } = renderMenuEditor();

    fireEvent.change(screen.getByLabelText("Dish name"), {
      target: { value: "Barley Soup" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add photo" }));

    const library = await screen.findByRole("dialog", {
      name: "Image library",
    });
    fireEvent.click(await within(library).findByLabelText(libraryImage.name));
    fireEvent.click(
      within(library).getByRole("button", { name: "Use selected image" }),
    );

    await screen.findByRole("button", { name: "Edit photo" });
    fireEvent.click(screen.getByRole("button", { name: "Save menu" }));

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith(
        expect.objectContaining({
          dishes: [expect.objectContaining({ imageId: libraryImage.id })],
        }),
      );
    });
  });

  it("toggles dishes independently and reopens an incomplete dish on save", async () => {
    const { onSave } = renderMenuEditor();

    const firstDish = screen.getByRole("button", { name: "Dish 1" });
    fireEvent.change(screen.getByLabelText("Ingredients"), {
      target: { value: "barley and celery" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Add dish" }));
    const secondDish = screen.getByRole("button", { name: "Dish 2" });
    expect(secondDish.getAttribute("aria-expanded")).toBe("true");

    fireEvent.click(firstDish);
    expect(firstDish.getAttribute("aria-expanded")).toBe("false");
    expect(secondDish.getAttribute("aria-expanded")).toBe("true");

    fireEvent.click(firstDish);
    const firstPanel = document.getElementById(
      firstDish.getAttribute("aria-controls"),
    );
    expect(within(firstPanel).getByLabelText("Ingredients").value).toBe(
      "barley and celery",
    );

    fireEvent.click(firstDish);
    fireEvent.click(screen.getByRole("button", { name: "Save menu" }));

    expect(firstDish.getAttribute("aria-expanded")).toBe("true");
    expect(secondDish.getAttribute("aria-expanded")).toBe("true");
    expect(onSave).not.toHaveBeenCalled();

    await waitFor(() => {
      expect(document.activeElement).toBe(
        within(firstPanel).getByLabelText("Dish name"),
      );
    });
  });
});

describe("staff menu editing actions", () => {
  it("reuses a previous menu and restores the original draft with Undo reuse", () => {
    const earlierMenu = {
      id: 7,
      slotId: 41,
      slotName: "Lunch",
      slotDate: "2092-12-01",
      startTime: "12:00",
      endTime: "13:00",
      content: "Soup",
      details: {
        type: "Set menu",
        notes: "",
        dishes: [
          {
            id: "original",
            name: "Soup",
            ingredients: "barley",
            allergens: [],
            imageId: "",
          },
        ],
      },
    };

    renderMenuEditor({ previousMenus: [earlierMenu] });
    fireEvent.change(screen.getByLabelText("Dish name"), {
      target: { value: "Original draft" },
    });
    fireEvent.change(screen.getByLabelText("Match previous slot"), {
      target: { value: "exact" },
    });
    fireEvent.change(screen.getByLabelText("Menu order"), {
      target: { value: "oldest" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Reuse menu" }));

    expect(screen.getByLabelText("Dish name").value).toBe("Soup");
    expect(screen.getByLabelText("Match previous slot").disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Undo reuse" }));

    expect(screen.getByLabelText("Dish name").value).toBe("Original draft");
    expect(screen.getByLabelText("Match previous slot").disabled).toBe(false);
  });

  it("adds and removes a custom allergen from a dish", () => {
    renderMenuEditor();
    const input = screen.getByLabelText("New allergen");

    fireEvent.change(input, { target: { value: "Kiwi" } });
    fireEvent.submit(input.closest("form"));
    expect(screen.getByLabelText("Kiwi").checked).toBe(true);

    fireEvent.click(
      screen.getByRole("button", { name: "Remove Kiwi from dish 1" }),
    );
    expect(screen.queryByLabelText("Kiwi")).toBeNull();
  });

  it("confirms menu deletion only after the second action", async () => {
    const onDelete = vi.fn().mockResolvedValue(undefined);
    renderMenuEditor({ onDelete });

    fireEvent.click(screen.getByRole("button", { name: "Delete menu" }));
    const confirmation = await screen.findByRole("dialog", {
      name: "Delete menu?",
    });
    expect(onDelete).not.toHaveBeenCalled();

    fireEvent.click(
      within(confirmation).getByRole("button", { name: "Delete menu" }),
    );
    expect(onDelete).toHaveBeenCalledOnce();
  });

  it("removes a library photo only after confirmation", async () => {
    const fetchMock = vi.mocked(fetch);
    const lookup = fetchMock.getMockImplementation();

    fetchMock.mockImplementation((url, options) => {
      if (
        String(url).endsWith("/capacity/menu-images/staff-photo") &&
        options?.method === "DELETE"
      ) {
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      return lookup(url, options);
    });

    renderMenuEditor();
    fireEvent.click(screen.getByRole("button", { name: "Add photo" }));
    const library = await screen.findByRole("dialog", {
      name: "Image library",
    });

    fireEvent.click(
      await within(library).findByRole("button", {
        name: "Remove Barley soup.jpg from the library",
      }),
    );

    const confirmation = await screen.findByRole("dialog", {
      name: "Remove photo from library?",
    });

    fireEvent.click(
      within(confirmation).getByRole("button", { name: "Remove from library" }),
    );

    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: "Remove photo from library?" }),
      ).toBeNull();
      expect(screen.queryByLabelText(libraryImage.name)).toBeNull();
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/capacity/menu-images/staff-photo",
      expect.objectContaining({ method: "DELETE", credentials: "include" }),
    );
  });
});

describe("menu editor recovery and draft changes", () => {
  it("adds a dish, removes an incomplete one and saves the chosen menu type", async () => {
    const { onSave } = renderMenuEditor();

    fireEvent.click(screen.getByRole("radio", { name: "À la carte" }));
    fireEvent.change(screen.getByLabelText("Ingredients"), {
      target: { value: "barley" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add dish" }));

    const [, secondDish] = screen.getAllByLabelText("Dish name");
    fireEvent.change(secondDish, { target: { value: "Polenta" } });

    const save = screen.getByRole("button", { name: "Save menu" });
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Remove dish 1" }));
    fireEvent.click(save);

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          type: "À la carte",
          dishes: [expect.objectContaining({ name: "Polenta" })],
        }),
      );
    });
  });

  it("adds an existing standard allergen just once and lets staff clear it", async () => {
    const { onSave } = renderMenuEditor();
    fireEvent.change(screen.getByLabelText("Dish name"), {
      target: { value: "Polenta" },
    });

    const input = screen.getByLabelText("New allergen");

    for (const value of ["   ", "milk", "MILK"]) {
      fireEvent.change(input, { target: { value } });
      fireEvent.submit(input.closest("form"));
    }

    expect(screen.getAllByRole("checkbox", { name: "Milk" })).toHaveLength(1);
    const milk = screen.getByRole("checkbox", { name: "Milk" });
    expect(milk.checked).toBe(true);
    fireEvent.click(milk);
    expect(milk.checked).toBe(false);
    fireEvent.click(milk);

    fireEvent.click(screen.getByRole("button", { name: "Save menu" }));
    await waitFor(() => {
      expect(onSave).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          dishes: [expect.objectContaining({ allergens: ["Milk"] })],
        }),
      );
    });
  });

  it("can match a different service and reuse a previous free-text menu", async () => {
    const previous = {
      id: 8,
      slotId: 40,
      slotName: "Dinner",
      slotDate: "2092-12-01",
      startTime: "19:00",
      endTime: "20:00",
      content: "Soup and bread",
    };
    const { onSave } = renderMenuEditor({ previousMenus: [previous] });

    const reuse = screen.getByRole("button", { name: "Reuse menu" });
    expect(reuse.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Match previous slot"), {
      target: { value: "any" },
    });
    fireEvent.click(reuse);
    fireEvent.click(screen.getByRole("button", { name: "Save menu" }));

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ notes: previous.content, dishes: [] }),
      );
    });
  });

  it("keeps a menu when staff cancel deletion", async () => {
    const onDelete = vi.fn();
    renderMenuEditor({ onDelete });

    fireEvent.click(screen.getByRole("button", { name: "Delete menu" }));
    const confirmation = await screen.findByRole("dialog", {
      name: "Delete menu?",
    });
    fireEvent.click(
      within(confirmation).getByRole("button", { name: "Keep menu" }),
    );

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Delete menu?" })).toBeNull();
    });
    expect(onDelete).not.toHaveBeenCalled();
  });

  it("hides deletion for photos already in the menu and allows clearing the photo", async () => {
    const { onSave } = renderMenuEditor({
      initialMenu: {
        type: "Set menu",
        notes: "",
        dishes: [
          {
            id: "dish-1",
            name: "Soup",
            ingredients: "",
            allergens: [],
            imageId: libraryImage.id,
          },
        ],
      },
    });

    fireEvent.click(screen.getByRole("button", { name: /^Dish 1\b/ }));
    fireEvent.click(screen.getByRole("button", { name: "Edit photo" }));
    const library = within(
      await screen.findByRole("dialog", { name: "Image library" }),
    );
    expect(
      await library.findByRole("radio", { name: libraryImage.name }),
    ).toBeTruthy();
    expect(
      library.queryByRole("button", {
        name: `Remove ${libraryImage.name} from the library`,
      }),
    ).toBeNull();

    fireEvent.click(
      library.getByRole("button", { name: "Remove photo from dish" }),
    );
    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: "Image library" }),
      ).toBeNull();
    });
    fireEvent.click(screen.getByRole("button", { name: "Save menu" }));

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          dishes: [expect.objectContaining({ name: "Soup", imageId: "" })],
        }),
      );
    });
  });

  it("shows a library fetch error even when the demo image request fails", async () => {
    vi.mocked(fetch).mockImplementation(async (url) => {
      if (String(url).endsWith("/demo/menu-images")) {
        throw new Error("Demo images unavailable");
      }
      return Response.json(
        { error: { message: "Image library unavailable." } },
        { status: 503 },
      );
    });

    renderMenuEditor();
    fireEvent.click(screen.getByRole("button", { name: "Add photo" }));
    const library = within(
      await screen.findByRole("dialog", { name: "Image library" }),
    );

    expect(await library.findByText("Image library unavailable.")).toBeTruthy();
    expect(
      library.getByRole("button", { name: "Use selected image" }).disabled,
    ).toBe(true);
    fireEvent.click(library.getByRole("button", { name: "Cancel" }));

    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: "Image library" }),
      ).toBeNull();
    });
  });

  it("keeps the photo in the library after a failed removal", async () => {
    const fetchMock = vi.mocked(fetch);
    const lookup = fetchMock.getMockImplementation();
    fetchMock.mockImplementation((url, options) => {
      if (
        String(url).endsWith("/capacity/menu-images/staff-photo") &&
        options?.method === "DELETE"
      ) {
        return Promise.resolve(
          Response.json(
            { error: { message: "Photo removal failed." } },
            { status: 409 },
          ),
        );
      }
      return lookup(url, options);
    });

    renderMenuEditor();
    fireEvent.click(screen.getByRole("button", { name: "Add photo" }));
    const library = within(
      await screen.findByRole("dialog", { name: "Image library" }),
    );
    fireEvent.click(
      await library.findByRole("radio", { name: libraryImage.name }),
    );
    fireEvent.click(
      library.getByRole("button", {
        name: "Remove Barley soup.jpg from the library",
      }),
    );

    const confirmation = within(
      await screen.findByRole("dialog", { name: "Remove photo from library?" }),
    );
    fireEvent.click(
      confirmation.getByRole("button", { name: "Remove from library" }),
    );
    expect(await confirmation.findByText("Photo removal failed.")).toBeTruthy();

    fireEvent.click(confirmation.getByRole("button", { name: "Keep photo" }));
    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: "Remove photo from library?" }),
      ).toBeNull();
    });
    expect(
      library.getByRole("radio", { name: libraryImage.name }).checked,
    ).toBe(true);
  });

  it("ignores a blank custom allergen and restores a removed custom allergen", () => {
    renderMenuEditor();
    const input = screen.getByLabelText("New allergen");

    function addAllergen(value) {
      fireEvent.change(input, { target: { value } });
      fireEvent.submit(input.closest("form"));
    }

    addAllergen("   ");
    expect(
      screen.queryByRole("button", { name: /remove .* from dish 1/i }),
    ).toBeNull();

    addAllergen("  Kiwi   fruit  ");
    expect(screen.getByLabelText("Kiwi fruit").checked).toBe(true);

    fireEvent.click(
      screen.getByRole("button", { name: "Remove Kiwi fruit from dish 1" }),
    );
    expect(screen.queryByLabelText("Kiwi fruit")).toBeNull();

    addAllergen("kiwi fruit");
    expect(screen.getAllByLabelText("Kiwi fruit")).toHaveLength(1);
    expect(screen.getByLabelText("Kiwi fruit").checked).toBe(true);
  });
});

it("dismisses the delete-menu confirmation from its header and keeps the editor open", async () => {
  const onDelete = vi.fn();
  renderMenuEditor({ onDelete });

  fireEvent.click(screen.getByRole("button", { name: "Delete menu" }));
  const confirmation = within(
    await screen.findByRole("dialog", { name: "Delete menu?" }),
  );
  fireEvent.click(confirmation.getByRole("button", { name: "Close" }));

  await waitFor(() => {
    expect(screen.queryByRole("dialog", { name: "Delete menu?" })).toBeNull();
  });
  expect(screen.getByRole("button", { name: "Save menu" })).toBeTruthy();
  expect(onDelete).not.toHaveBeenCalled();
});

it("includes notes typed into the menu editor when saving", async () => {
  const { onSave } = renderMenuEditor();
  fireEvent.click(screen.getByText("Menu notes (optional)"));

  const editor = screen.getByRole("textbox", {
    name: /menu.*markdown|menu text/i,
  });
  fireEvent.paste(editor, {
    clipboardData: {
      getData: (type) => (type === "text/plain" ? "Served with bread" : ""),
    },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save menu" }));

  await waitFor(() => {
    expect(onSave).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ notes: "Served with bread" }),
    );
  });
});
