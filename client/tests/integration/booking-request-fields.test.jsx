import { useState } from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, expect, it } from "vitest";

import BookingRequestFields from "../../src/components/booking/BookingRequestFields.jsx";

afterEach(cleanup);

const filled = { description: "Vegetarian", hasAllergies: false };
const empty = { description: "", hasAllergies: false };

function Fields({ entries, ...props }) {
  const [requests, setRequests] = useState({
    dietaryAnswer: "yes",
    dietaryRequirements: entries,
    special: "",
  });

  return (
    <BookingRequestFields
      partySize={2}
      {...props}
      requests={requests}
      onChange={setRequests}
    />
  );
}

it("keeps the validation message attached to the right entry after removing a guest", () => {
  render(<Fields entries={[filled, empty]} />);

  const second = within(screen.getByRole("group", { name: "Guest 2" }));
  const description = second.getByLabelText("Description");
  fireEvent.blur(description);
  fireEvent.blur(description);

  const message = "Enter a description or remove this dietary requirement.";
  expect(second.getByText(message)).toBeTruthy();

  fireEvent.click(
    screen.getByRole("button", { name: "Remove dietary requirement 1" }),
  );

  const remaining = within(screen.getByRole("group", { name: "Guest 1" }));
  const error = remaining.getByText(message);
  expect(
    remaining.getByLabelText("Description").getAttribute("aria-describedby"),
  ).toBe(error.id);
  expect(screen.queryByRole("group", { name: "Guest 2" })).toBeNull();

  fireEvent.change(remaining.getByLabelText("Description"), {
    target: { value: "No dairy" },
  });
  expect(screen.queryByText(message)).toBeNull();
});

it("warns about extra entries and enables adding again after two entries are removed", () => {
  render(<Fields entries={[filled, filled, filled]} />);

  expect(screen.getByRole("alert").textContent).toBe(
    "Remove the extra entries to match the number of guests.",
  );
  const add = screen.getByRole("button", { name: "Add dietary requirement" });
  expect(add.getAttribute("aria-disabled")).toBe("true");

  fireEvent.click(
    screen.getByRole("button", { name: "Remove dietary requirement 3" }),
  );
  expect(screen.queryByRole("alert")).toBeNull();
  expect(add.getAttribute("aria-disabled")).toBe("true");

  fireEvent.click(
    screen.getByRole("button", { name: "Remove dietary requirement 2" }),
  );
  expect(add.hasAttribute("aria-disabled")).toBe(false);

  fireEvent.click(add);
  expect(screen.getByRole("group", { name: "Guest 2" })).toBeTruthy();
  expect(add.getAttribute("aria-disabled")).toBe("true");
});

it.each([
  [false, "E.g. I may arrive about 20 minutes late."],
  [true, "E.g. The hiker may arrive about 20 minutes late."],
])("uses the single-guest placeholder for staff=%s", (staff, placeholder) => {
  render(<Fields entries={[filled]} staff={staff} partySize={1} />);

  expect(
    screen.getByText("Complete the dietary requirement below."),
  ).toBeTruthy();
  const special = screen.getByLabelText("Special requests (optional)");
  expect(special.placeholder).toBe(placeholder);

  fireEvent.change(special, { target: { value: "a".repeat(1000) } });

  expect(
    screen.getByText(
      "Special requests have reached the 1,000-character limit.",
    ),
  ).toBeTruthy();
});
