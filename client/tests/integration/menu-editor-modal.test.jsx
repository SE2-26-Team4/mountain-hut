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

    expect(saveButton.disabled).toBe(true);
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
