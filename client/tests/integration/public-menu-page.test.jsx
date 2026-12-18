import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import MenuAPI from "../../src/API/menu-api.js";
import MenuPage from "../../src/pages/MenuPage.jsx";

vi.mock("../../src/contexts/auth-context.js", () => ({
  useAuth: () => ({ user: null, isLoading: false, handleLogout: vi.fn() }),
}));

const date = "2092-12-02";
const lunch = {
  id: 1,
  name: "Lunch",
  slotDate: date,
  startTime: "12:00",
  endTime: "13:00",
  bookingClosesAt: "2092-12-02T09:00:00Z",
  menuContent: "Polenta",
  menuDetails: {
    type: "Set menu",
    notes: "",
    dishes: [
      {
        id: "polenta",
        name: "Polenta",
        ingredients: "Cornmeal",
        allergens: [],
        photoUrl: null,
      },
    ],
  },
};
const dinner = {
  ...lunch,
  id: 2,
  name: "Dinner",
  startTime: "19:00",
  endTime: "20:00",
  menuContent: null,
  menuDetails: null,
};

const scroll = vi.fn();
const originalScroll = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  "scrollIntoView",
);

beforeEach(() => {
  scroll.mockClear();
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({
      matches: true,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
    configurable: true,
    value: scroll,
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();

  if (originalScroll) {
    Object.defineProperty(
      HTMLElement.prototype,
      "scrollIntoView",
      originalScroll,
    );
  } else {
    delete HTMLElement.prototype.scrollIntoView;
  }
});

function openMenu() {
  render(
    <MemoryRouter>
      <MenuPage />
    </MemoryRouter>,
  );
}

function showMenus() {
  fireEvent.click(screen.getByRole("button", { name: "Show menus" }));
}

it("shows matching meal services only after a signed-out visitor submits the search", async () => {
  vi.spyOn(MenuAPI, "getMealSlotsWithMenus").mockResolvedValue([dinner, lunch]);
  openMenu();

  expect(screen.queryAllByRole("article")).toHaveLength(0);
  fireEvent.change(screen.getByLabelText("Date"), { target: { value: date } });
  await screen.findByRole("option", { name: "Dinner" });
  showMenus();

  const results = screen.getByRole("region", { name: "2 meal services" });
  expect(
    within(results)
      .getAllByRole("article")
      .map((card) => within(card).getByRole("heading").textContent),
  ).toEqual(["Lunch", "Dinner"]);
  expect(within(results).getByText("Polenta")).toBeTruthy();
  expect(scroll).toHaveBeenCalled();

  fireEvent.click(screen.getByRole("button", { name: /edit search/i }));
  expect(screen.getByLabelText("Date").value).toBe(date);
  fireEvent.change(screen.getByLabelText("Meal service"), {
    target: { value: "Dinner" },
  });
  expect(screen.getAllByRole("article")).toHaveLength(2);

  showMenus();
  expect(screen.getAllByRole("article")).toHaveLength(1);
  expect(screen.getByRole("article", { name: "Dinner" })).toBeTruthy();
});

it("finds dishes by text and displays an empty search result", async () => {
  vi.spyOn(MenuAPI, "getMealSlotsWithMenus").mockResolvedValue([lunch, dinner]);
  openMenu();

  fireEvent.click(screen.getByRole("button", { name: /^by dish/i }));
  const query = screen.getByRole("searchbox");
  fireEvent.change(query, { target: { value: "POLENTA" } });
  showMenus();
  expect(await screen.findByRole("article", { name: "Lunch" })).toBeTruthy();
  expect(screen.queryByRole("article", { name: "Dinner" })).toBeNull();

  fireEvent.change(query, { target: { value: "unmatched dish" } });
  showMenus();
  expect(screen.queryAllByRole("article")).toHaveLength(0);
  expect(
    screen.getByRole("heading", {
      name: /^(0 meal services|no meal services found)$/i,
    }),
  ).toBeTruthy();
});

it("distinguishes loading from a failed public menu request", async () => {
  let failRequest;
  vi.spyOn(MenuAPI, "getMealSlotsWithMenus").mockReturnValue(
    new Promise((_, reject) => {
      failRequest = reject;
    }),
  );
  openMenu();

  showMenus();
  expect(screen.getByText("Loading meal services…")).toBeTruthy();

  await act(async () => {
    failRequest(new Error("Service unavailable"));
  });

  expect(screen.getByRole("alert").textContent).toContain(
    "Could not load meal services.",
  );
  expect(screen.queryByText("Loading meal services…")).toBeNull();
  expect(screen.queryAllByRole("article")).toHaveLength(0);
});

it("reports a failed request before a visitor submits a search", async () => {
  vi.spyOn(MenuAPI, "getMealSlotsWithMenus").mockRejectedValue(
    new Error("Service unavailable"),
  );
  openMenu();

  expect((await screen.findByRole("alert")).textContent).toContain(
    "Could not load meal services.",
  );
  expect(screen.queryByText("No meal services found")).toBeNull();

  showMenus();
  expect(screen.getAllByRole("alert")).toHaveLength(1);
  expect(screen.queryByText("No meal services found")).toBeNull();
});

it("clears the meal filter when the date changes and ignores a blank dish search", async () => {
  const nextDate = "2092-12-03";
  vi.spyOn(MenuAPI, "getMealSlotsWithMenus").mockResolvedValue([
    lunch,
    { ...dinner, slotDate: nextDate },
  ]);
  openMenu();

  fireEvent.change(screen.getByLabelText("Date"), {
    target: { value: date },
  });
  await screen.findByRole("option", { name: "Lunch" });
  fireEvent.change(screen.getByLabelText("Meal service"), {
    target: { value: "Lunch" },
  });
  fireEvent.change(screen.getByLabelText("Date"), {
    target: { value: nextDate },
  });

  expect(screen.getByLabelText("Meal service").value).toBe("");
  expect(screen.getByRole("option", { name: "Dinner" })).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "By dish" }));
  fireEvent.change(screen.getByRole("searchbox"), {
    target: { value: "   " },
  });
  showMenus();

  expect(screen.queryAllByRole("article")).toHaveLength(0);
  expect(scroll).not.toHaveBeenCalled();
});

it("scrolls to the linked menu after its meal service loads", async () => {
  vi.spyOn(MenuAPI, "getMealSlotsWithMenus").mockResolvedValue([dinner, lunch]);

  render(
    <MemoryRouter initialEntries={["/menu?slotId=1"]}>
      <MenuPage />
    </MemoryRouter>,
  );

  expect(screen.getByText("Loading meal services…")).toBeTruthy();
  expect(scroll).not.toHaveBeenCalled();

  const card = await screen.findByRole("article", { name: "Lunch" });
  expect(within(card).getByText("Polenta")).toBeTruthy();
  expect(screen.queryByRole("article", { name: "Dinner" })).toBeNull();

  const heading = screen.getByRole("heading", { name: "1 meal service" });
  expect(document.activeElement).toBe(heading);
  expect(scroll).toHaveBeenCalledExactlyOnceWith({
    behavior: "auto",
    block: "start",
  });
  expect(scroll.mock.contexts[0]).toBe(heading);
});

it("shows an unavailable message when the linked meal service is missing", async () => {
  vi.spyOn(MenuAPI, "getMealSlotsWithMenus").mockResolvedValue([lunch]);

  render(
    <MemoryRouter initialEntries={["/menu?slotId=99"]}>
      <MenuPage />
    </MemoryRouter>,
  );

  expect(await screen.findByText("This meal service is no longer available.")).toBeTruthy();
  expect(screen.queryByRole("article")).toBeNull();
});
