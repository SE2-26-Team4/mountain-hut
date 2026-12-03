import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import CapacityAPI, { CapacityApiError } from "../../src/API/capacity-api.js";
import useStaffCapacity from "../../src/hooks/useStaffCapacity.js";

const date = "2092-12-02";
const table = { id: 1, name: "Alpine", seatCount: 4, isActive: true };
const inactive = { id: 2, name: "Closed", seatCount: 2, isActive: false };
const slot = {
  id: 1, name: "Lunch", slotDate: date, startTime: "12:00",
  endTime: "13:00", isActive: true, tableIds: [1],
};
const submit = () => ({ preventDefault: vi.fn() });
const field = (name, value, type = "text", checked = false) => ({
  target: { name, value, type, checked },
});

beforeEach(() => {
  vi.spyOn(CapacityAPI, "getConfiguration").mockResolvedValue({
    mealSlots: [slot], diningTables: [table, inactive],
  });
  vi.spyOn(CapacityAPI, "getOccupancy").mockResolvedValue([]);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function setup() {
  const hook = renderHook(() => useStaffCapacity());
  await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
  return hook;
}

it("validates table data and creates and edits tables", async () => {
  const create = vi.spyOn(CapacityAPI, "createDiningTable")
    .mockResolvedValue({ id: 3, name: "New", seatCount: 5, isActive: true });
  const update = vi.spyOn(CapacityAPI, "updateDiningTable")
    .mockResolvedValue({ ...table, seatCount: 8 });
  const { result } = await setup();
  act(() => result.current.openNewTableForm());
  await act(async () => result.current.handleTableSubmit(submit()));
  expect(result.current.errorMessage).toBe("Enter a name for the dining table.");
  act(() => result.current.updateTableField(field("name", " New ")));
  await act(async () => result.current.handleTableSubmit(submit()));
  expect(result.current.errorMessage).toBe("Seat count must be a positive whole number.");
  act(() => result.current.updateTableField(field("seatCount", "5")));
  await act(async () => result.current.handleTableSubmit(submit()));
  expect(create).toHaveBeenCalledWith({ name: "New", seatCount: 5, isActive: true });
  expect(result.current.feedbackMessage).toBe("Dining table added successfully.");
  expect(result.current.isTableModalOpen).toBe(false);
  act(() => result.current.startEditingTable(table));
  act(() => result.current.updateTableField(field("seatCount", "8")));
  act(() => result.current.updateTableField(field("isActive", "", "checkbox", false)));
  await act(async () => result.current.handleTableSubmit(submit()));
  expect(update).toHaveBeenCalledWith(1, { name: "Alpine", seatCount: 8, isActive: false });
  expect(result.current.diningTables.find((item) => item.id === 1).seatCount).toBe(8);
});

it("validates slot times and creates and edits meal slots", async () => {
  const create = vi.spyOn(CapacityAPI, "createMealSlot")
    .mockResolvedValue({ ...slot, id: 3, name: "Dinner" });
  const update = vi.spyOn(CapacityAPI, "updateMealSlot")
    .mockResolvedValue({ ...slot, name: "Supper" });
  const { result } = await setup();
  act(() => result.current.changeSelectedDate(date));
  act(() => result.current.openNewSlotForm());
  await act(async () => result.current.handleSlotSubmit(submit()));
  expect(result.current.errorMessage).toBe("Enter a name for the meal slot.");
  act(() => result.current.updateSlotField(field("name", " Dinner ")));
  await act(async () => result.current.handleSlotSubmit(submit()));
  expect(result.current.errorMessage).toContain("valid start time");
  act(() => {
    result.current.updateSlotField(field("startTime", "18:00"));
    result.current.updateSlotField(field("endTime", "19:00"));
    result.current.updateSlotField(field("isActive", "", "checkbox", true));
  });
  await act(async () => result.current.handleSlotSubmit(submit()));
  expect(create).toHaveBeenCalledWith(expect.objectContaining({ name: "Dinner", slotDate: date }));
  expect(result.current.assignmentForNewSlot).toBe(true);
  expect(result.current.isAssignmentModalOpen).toBe(true);
  act(() => result.current.closeAssignmentModal());
  act(() => result.current.startEditingSlot(slot));
  act(() => result.current.updateSlotField(field("name", "Supper")));
  await act(async () => result.current.handleSlotSubmit(submit()));
  expect(update).toHaveBeenCalledWith(1, expect.objectContaining({ name: "Supper" }));
  expect(result.current.mealSlots.find((item) => item.id === 1).tableIds).toEqual([1]);
});

it("keeps forms open when save requests fail", async () => {
  vi.spyOn(CapacityAPI, "updateDiningTable").mockRejectedValue(new Error("Table conflict"));
  vi.spyOn(CapacityAPI, "updateMealSlot").mockRejectedValue("failure");
  const { result } = await setup();
  act(() => result.current.startEditingTable(table));
  await act(async () => result.current.handleTableSubmit(submit()));
  expect(result.current.errorMessage).toBe("Table conflict");
  expect(result.current.isTableModalOpen).toBe(true);
  act(() => result.current.closeTableModal());
  act(() => result.current.startEditingSlot(slot));
  await act(async () => result.current.handleSlotSubmit(submit()));
  expect(result.current.errorMessage).toBe("An unexpected error occurred.");
  expect(result.current.isSlotModalOpen).toBe(true);
  act(() => result.current.closeSlotModal());
});

it("validates assignments and preserves selection after a failed save", async () => {
  const save = vi.spyOn(CapacityAPI, "saveMealSlotTables")
    .mockRejectedValueOnce(new Error("Conflict"))
    .mockResolvedValueOnce({ tables: [table] });
  const { result } = await setup();
  act(() => result.current.changeSelectedDate(date));
  await act(async () => result.current.saveAssignments());
  expect(result.current.errorMessage).toContain("Choose a meal service");
  act(() => result.current.openAssignmentModal(slot));
  expect(result.current.assignedCapacity).toBe(4);
  expect(result.current.getSlotCapacity(slot)).toBe(4);
  expect(result.current.getSlotTableCount(slot)).toBe(1);
  expect(result.current.getTableUnavailableReason(inactive)).toBe("Inactive table");
  act(() => result.current.toggleTableAssignment(1));
  expect(result.current.isTableSelected(1)).toBe(false);
  act(() => result.current.toggleAllTableAssignments([1, 2], true));
  act(() => result.current.toggleAllTableAssignments([1, 2], true));
  act(() => result.current.toggleAllTableAssignments([2], false));
  expect(result.current.selectedTableIds).toEqual([1]);
  await act(async () => result.current.saveAssignments());
  expect(result.current.errorMessage).toBe("Conflict");
  expect(result.current.isAssignmentModalOpen).toBe(true);
  await act(async () => result.current.saveAssignments());
  expect(save).toHaveBeenCalledWith(1, [1]);
  expect(result.current.feedbackMessage).toBe("Table assignments saved successfully.");
  expect(result.current.isAssignmentModalOpen).toBe(false);
});

it("offers available previous configurations, allows reuse and undo, and detects overlaps", async () => {
  const previous = { ...slot, id: 2, slotDate: "2092-12-01" };
  const destination = { ...slot, id: 3, tableIds: [] };
  const conflicting = { ...slot, id: 4, name: "Brunch", startTime: "11:30", endTime: "12:30" };
  CapacityAPI.getConfiguration.mockResolvedValue({
    mealSlots: [previous, destination, conflicting], diningTables: [table, inactive],
  });
  const { result } = await setup();
  act(() => result.current.openAssignmentModal(destination));
  expect(result.current.getTableUnavailableReason(table)).toContain("Already assigned to Brunch");
  expect(result.current.reusableTableCount).toBe(0);
  act(() => result.current.reusePreviousConfiguration());
  act(() => result.current.openAssignmentModal({ ...previous, tableIds: [] }));
  expect(result.current.previousConfigurationSlot).toBeNull();
  act(() => result.current.openAssignmentModal(destination));
});

it("reuses matching previous tables and restores the original selection", async () => {
  const destination = { ...slot, id: 8, tableIds: [] };
  const previous = { ...slot, id: 2, slotDate: "2092-12-01" };
  const previousSameDay = { ...previous, id: 3 };
  const otherTime = { ...previous, id: 4, startTime: "10:00", endTime: "11:00" };
  const otherName = { ...previous, id: 5, name: "Breakfast" };
  CapacityAPI.getConfiguration.mockResolvedValue({
    mealSlots: [previous, previousSameDay, otherTime, otherName, destination],
    diningTables: [table, inactive],
  });
  const { result } = await setup();
  act(() => result.current.openAssignmentModal(destination));
  expect(result.current.reuseMatch).toBe("same-time");
  expect(result.current.reusableTableCount).toBe(1);
  expect(result.current.previousConfigurationSlot.id).toBe(3);
  act(() => result.current.setReuseOrder("oldest"));
  expect(result.current.previousConfigurationSlot.id).toBe(2);
  act(() => result.current.setReuseMatch("any-time"));
  act(() => result.current.reusePreviousConfiguration());
  expect(result.current.selectedTableIds).toEqual([1]);
  expect(result.current.isSuggestedConfiguration).toBe(true);
  act(() => result.current.undoReuseConfiguration());
  expect(result.current.selectedTableIds).toEqual([]);
  expect(result.current.isSuggestedConfiguration).toBe(false);
  act(() => result.current.undoReuseConfiguration());
  act(() => result.current.setReuseMatch("any-slot"));
  await act(async () => {
    vi.spyOn(CapacityAPI, "saveMealSlotTables").mockResolvedValue({ tables: [] });
    await result.current.saveAssignments();
  });
  expect(result.current.mealSlots.find((item) => item.id === 8).tableIds).toEqual([]);
});

it("offers the same service at another time when there is no exact match", async () => {
  const destination = { ...slot, id: 8, tableIds: [] };
  const previous = { ...slot, id: 2, slotDate: "2092-12-01", startTime: "10:00", endTime: "11:00" };
  CapacityAPI.getConfiguration.mockResolvedValue({
    mealSlots: [previous, destination], diningTables: [table],
  });
  const { result } = await setup();
  act(() => result.current.openAssignmentModal(destination));
  expect(result.current.reuseMatch).toBe("any-time");
  expect(result.current.previousConfigurationSlot.id).toBe(2);
});

it("prevents changes and duplicate copies while a save is pending", async () => {
  let resolveCopy;
  vi.spyOn(CapacityAPI, "copyWeeklySchedule").mockImplementation(() =>
    new Promise((resolve) => { resolveCopy = resolve; }),
  );
  const { result } = await setup();
  act(() => result.current.openCopyWeek());
  const originalDate = result.current.selectedDate;
  let pending;
  act(() => { pending = result.current.copyWeek("2092-12-01", "2092-12-08"); });
  expect(result.current.isSaving).toBe(true);
  act(() => {
    result.current.changeSelectedDate("");
    result.current.changeSelectedDate("2092-12-03");
    result.current.closeCopyWeek();
    result.current.reusePreviousConfiguration();
  });
  await act(async () => result.current.copyWeek("2092-12-01", "2092-12-15"));
  expect(result.current.selectedDate).toBe(originalDate);
  expect(result.current.isCopyWeekOpen).toBe(true);
  await act(async () => {
    resolveCopy({ mealSlots: [] });
    await pending;
  });
});

it("reports an empty series result and a weekly schedule conflict", async () => {
  vi.spyOn(CapacityAPI, "copyScheduleSeries")
    .mockResolvedValueOnce({ mealSlots: [], weeks: [{ start: date, status: "booked" }] })
    .mockRejectedValueOnce(new CapacityApiError("Conflict", 409, "WEEKLY_SCHEDULE_CONFLICT"));
  const { result } = await setup();
  const series = { destinations: [], excludedWeeks: [], previewBookedWeeks: [] };
  await act(async () => result.current.copyWeek("2092-12-01", date, series));
  expect(result.current.feedbackMessage).toContain("0 weeks copied");
  let response;
  await act(async () => { response = await result.current.copyWeek("2092-12-01", date, series); });
  expect(response).toBe("refresh-preview");
});

it("copies schedules and reports conflicts or skipped destinations", async () => {
  const copy = vi.spyOn(CapacityAPI, "copyWeeklySchedule").mockResolvedValue({ mealSlots: [] });
  vi.spyOn(CapacityAPI, "copyScheduleSeries")
    .mockResolvedValueOnce({
      mealSlots: [],
      weeks: [
        { start: "2092-12-08", status: "copied" },
        { start: "2092-12-15", status: "booked" },
        { start: "2092-12-22", status: "excluded" },
      ],
    })
    .mockRejectedValueOnce(new CapacityApiError("Schedule changed", 409, "SCHEDULE_PREVIEW_CHANGED"))
    .mockRejectedValueOnce(new Error("Copy failed"));
  const { result } = await setup();
  act(() => result.current.openCopyWeek());
  await act(async () => result.current.copyWeek("2092-11-01", "2092-11-08"));
  expect(result.current.copyWeekError).toContain("no time slots");
  act(() => result.current.clearCopyWeekError());
  await act(async () => result.current.copyWeek("2092-12-01", "2092-12-08", {
    destinations: ["2092-12-08"], excludedWeeks: [], previewBookedWeeks: [],
  }));
  expect(result.current.feedbackMessage).toContain("1 week copied");
  expect(result.current.feedbackMessage).toContain("skipped due to confirmed bookings");
  expect(result.current.feedbackMessage).toContain("excluded by staff");
  act(() => result.current.openCopyWeek());
  let response;
  await act(async () => {
    response = await result.current.copyWeek("2092-12-01", "2092-12-08", {
      destinations: [], excludedWeeks: [], previewBookedWeeks: [],
    });
  });
  expect(response).toBe("refresh-preview");
  expect(result.current.copyWeekError).toBe("Schedule changed");
  await act(async () => result.current.copyWeek("2092-12-01", "2092-12-08", {
    destinations: [], excludedWeeks: [], previewBookedWeeks: [],
  }));
  expect(result.current.copyWeekError).toBe("Copy failed");
  await act(async () => result.current.copyWeek("2092-12-01", "2092-12-15"));
  expect(copy).toHaveBeenCalledOnce();
  act(() => result.current.closeCopyWeek());
});

it("reports configuration errors and ignores completion after unmount", async () => {
  CapacityAPI.getConfiguration.mockRejectedValueOnce(new Error("Unavailable"));
  const { result, unmount } = await setup();
  expect(result.current.errorMessage).toBe("Unavailable");
  unmount();
  let resolve;
  CapacityAPI.getConfiguration.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
  const next = renderHook(() => useStaffCapacity());
  next.unmount();
  await act(async () => resolve({ mealSlots: [slot], diningTables: [table] }));
  let reject;
  CapacityAPI.getConfiguration.mockImplementationOnce(() => new Promise((_, fail) => { reject = fail; }));
  const last = renderHook(() => useStaffCapacity());
  last.unmount();
  await act(async () => reject(new Error("Late failure")));
});
