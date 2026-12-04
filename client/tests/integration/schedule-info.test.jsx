import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it } from "vitest";

import ScheduleInfo from "../../src/components/capacity/ScheduleInfo.jsx";

afterEach(cleanup);

it("toggles the explanation without submitting the surrounding form", async () => {
  render(
    <form>
      <ScheduleInfo label="About copied weeks">
        Confirmed bookings protect the destination week.
      </ScheduleInfo>
    </form>,
  );

  const trigger = screen.getByRole("button", { name: "About copied weeks" });
  const explanation = "Confirmed bookings protect the destination week.";

  expect(trigger.type).toBe("button");
  expect(screen.queryByText(explanation)).toBeNull();
  expect(fireEvent.mouseDown(trigger)).toBe(false);

  fireEvent.click(trigger);
  expect(await screen.findByText(explanation)).toBeTruthy();

  fireEvent.click(trigger);
  await waitFor(() => expect(screen.queryByText(explanation)).toBeNull());
});
