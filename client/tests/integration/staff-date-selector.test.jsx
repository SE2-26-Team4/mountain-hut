import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import StaffDateSelector from "../../src/components/capacity/StaffDateSelector.jsx";

afterEach(cleanup);

it.each([
  ["2026-01-01", "Previous day", "2025-12-31"],
  ["2028-02-28", "Next day", "2028-02-29"],
])("shifts %s using %s", (date, action, expected) => {
  const onChange = vi.fn();
  render(
    <StaffDateSelector date={date} onChange={onChange} disabled={false} />,
  );

  fireEvent.click(screen.getByRole("button", { name: action }));

  expect(onChange).toHaveBeenCalledExactlyOnceWith(expected);
});

it("accepts a date entered directly and ignores navigation when the date is blank", () => {
  const onChange = vi.fn();
  render(<StaffDateSelector date="" onChange={onChange} disabled={false} />);

  fireEvent.click(screen.getByRole("button", { name: "Next day" }));
  expect(onChange).not.toHaveBeenCalled();

  fireEvent.change(screen.getByLabelText("Configuration date"), {
    target: { value: "2026-12-04" },
  });
  expect(onChange).toHaveBeenCalledExactlyOnceWith("2026-12-04");
});

it("disables the date input and both navigation buttons during loading", () => {
  const onChange = vi.fn();
  render(<StaffDateSelector date="2026-12-04" onChange={onChange} disabled />);

  expect(screen.getByLabelText("Configuration date").disabled).toBe(true);
  for (const name of ["Previous day", "Next day"]) {
    const button = screen.getByRole("button", { name });
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
  }
  expect(onChange).not.toHaveBeenCalled();
});
