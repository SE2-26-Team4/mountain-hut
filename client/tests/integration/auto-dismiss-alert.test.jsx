import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import AutoDismissAlert from "../../src/components/common/AutoDismissAlert.jsx";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it("dismisses a timed alert and opens it again when the message changes", () => {
  vi.useFakeTimers();
  const { rerender } = render(
    <AutoDismissAlert timeout={500} transition={false}>
      First message
    </AutoDismissAlert>,
  );

  act(() => vi.advanceTimersByTime(499));
  expect(screen.getByText("First message")).toBeTruthy();

  act(() => vi.advanceTimersByTime(1));
  expect(screen.queryByText("First message")).toBeNull();

  rerender(
    <AutoDismissAlert timeout={500} transition={false}>
      Second message
    </AutoDismissAlert>,
  );
  expect(screen.getByText("Second message")).toBeTruthy();
});

it("keeps a persistent alert visible until the user dismisses it", () => {
  vi.useFakeTimers();
  render(
    <AutoDismissAlert timeout={0} transition={false} className="custom-alert">
      Connection lost
    </AutoDismissAlert>,
  );

  act(() => vi.advanceTimersByTime(6000));
  expect(screen.getByRole("alert").classList.contains("custom-alert")).toBe(
    true,
  );

  fireEvent.click(screen.getByRole("button", { name: "Close alert" }));
  expect(screen.queryByRole("alert")).toBeNull();
});
