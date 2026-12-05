import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import CapacityAPI from "../../src/API/capacity-api.js";
import CopyWeekModal from "../../src/components/capacity/CopyWeekModal.jsx";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function openCopy(onCopyWeeks) {
  const preview = vi
    .spyOn(CapacityAPI, "getScheduleCopyPreview")
    .mockResolvedValue({ bookings: [], scheduledDates: [] });
  const onCopy = vi.fn();

  render(
    <CopyWeekModal
      date="2092-12-01"
      hasSlotsInWeek={() => true}
      saving={false}
      error=""
      onClearError={vi.fn()}
      onHide={vi.fn()}
      onCopy={onCopy}
      onCopyWeeks={onCopyWeeks}
    />,
  );

  for (const [label, value] of [
    ["Source week starts", "2092-12-01"],
    ["First destination week", "2092-12-08"],
  ]) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  }
  fireEvent.click(screen.getByLabelText("Repeat every week"));
  fireEvent.change(screen.getByLabelText("End date"), {
    target: { value: "2092-12-15" },
  });

  return { preview, onCopy };
}

it("blocks a repeated copy when only a single-copy handler is available", async () => {
  const { onCopy } = openCopy();

  expect(
    await screen.findByText("Turn off repeat to copy a single week."),
  ).toBeTruthy();

  const copy = screen.getByRole("button", { name: "Copy 2 weeks" });
  expect(copy.disabled).toBe(true);
  fireEvent.submit(copy.closest("form"));

  expect(onCopy).not.toHaveBeenCalled();
});

it("refreshes the preview when a repeated copy reports a conflict", async () => {
  const onCopyWeeks = vi.fn().mockResolvedValue("refresh-preview");
  const { preview, onCopy } = openCopy(onCopyWeeks);

  await screen.findByText("2 weeks selected");
  const callsBeforeCopy = preview.mock.calls.length;
  fireEvent.click(screen.getByRole("button", { name: "Copy 2 weeks" }));

  expect(onCopyWeeks).toHaveBeenCalledExactlyOnceWith(
    "2092-12-01",
    ["2092-12-08", "2092-12-15"],
    [],
    [],
  );
  expect(onCopy).not.toHaveBeenCalled();
  await waitFor(() => {
    expect(preview).toHaveBeenCalledTimes(callsBeforeCopy + 1);
  });
});

it("blocks a copy series that exceeds the supported calendar range", async () => {
  const onCopyWeeks = vi.fn();
  const { preview } = openCopy(onCopyWeeks);
  await screen.findByText("2 weeks selected");

  fireEvent.click(screen.getByLabelText("After a number of copies"));
  const callsBefore = preview.mock.calls.length;
  fireEvent.change(screen.getByLabelText("Number of copies"), {
    target: { value: "500000" },
  });

  const copy = screen.getByRole("button", { name: "Copy 0 weeks" });
  expect(copy.disabled).toBe(true);
  expect(preview).toHaveBeenCalledTimes(callsBefore);
  expect(onCopyWeeks).not.toHaveBeenCalled();
});
