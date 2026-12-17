import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import StaffCapacityPage from "../../src/pages/StaffCapacityPage.jsx";

const mocks = vi.hoisted(() => ({
  auth: {},
  staff: {},
  menu: {},
  navigate: vi.fn(),
}));

vi.mock("react-router-dom", () => ({
  Navigate: ({ to }) => <div>Redirect: {to}</div>,
  useNavigate: () => mocks.navigate,
}));
vi.mock("../../src/contexts/auth-context.js", () => ({ useAuth: () => mocks.auth }));
vi.mock("../../src/hooks/useStaffCapacity.js", () => ({ default: () => mocks.staff }));
vi.mock("../../src/hooks/useStaffMenus.js", () => ({ default: () => mocks.menu }));
vi.mock("../../src/components/capacity/StaffSidebar.jsx", () => ({
  default: ({ onLogout }) => <button onClick={onLogout}>Log out</button>,
}));
vi.mock("../../src/components/capacity/StaffDateSelector.jsx", () => ({ default: () => null }));
vi.mock("../../src/components/capacity/StaffTablesPanel.jsx", () => ({ default: () => null }));
vi.mock("../../src/components/capacity/AssignTablesModal.jsx", () => ({ default: () => null }));
vi.mock("../../src/components/capacity/CapacityFormModal.jsx", () => ({ default: () => null }));
vi.mock("../../src/components/capacity/ScheduleCopyActions.jsx", () => ({ default: () => null }));
vi.mock("../../src/components/capacity/StaffTimeSlotsPanel.jsx", () => ({
  default: ({ slots, onOpenMenu, hasMenu }) => (
    <button onClick={() => onOpenMenu(slots[0])}>
      {hasMenu(slots[0]) ? "Edit menu" : "Add menu"}
    </button>
  ),
}));
vi.mock("../../src/components/capacity/CopyWeekModal.jsx", () => ({
  default: ({ onCopyWeeks }) => (
    <button onClick={() => onCopyWeeks("source", ["destination"], ["excluded"], ["booked"])}>
      Copy series
    </button>
  ),
}));
vi.mock("../../src/components/menu/MenuEditorModal.jsx", () => ({
  default: ({ initialMenu, onSave, onDelete, onHide }) => (
    <div>
      <span>{initialMenu?.notes ?? "No menu"}</span>
      <button onClick={() => onSave({ type: "Set menu", notes: "", dishes: [] })}>Save</button>
      {onDelete && <button onClick={onDelete}>Delete</button>}
      <button onClick={onHide}>Close editor</button>
    </div>
  ),
}));

const slot = { id: 1, name: "Lunch", slotDate: "2092-12-02", hasMenu: false };

beforeEach(() => {
  mocks.navigate.mockReset();
  mocks.auth = { user: { role: "employee" }, isLoading: false, handleLogout: vi.fn() };
  mocks.staff = {
    selectedDate: slot.slotDate, visibleMealSlots: [slot], diningTables: [],
    copyWeek: vi.fn(), errorMessage: "", feedbackMessage: "",
  };
  mocks.menu = {
    menu: null, previousMenus: [], saveMenu: vi.fn(), deleteMenu: vi.fn(),
  };
});

afterEach(cleanup);

it("shows loading and redirects unauthenticated or unauthorized users", () => {
  mocks.auth.isLoading = true;
  const page = render(<StaffCapacityPage />);
  expect(screen.getByRole("status").textContent).toContain("Loading Mountain Hut");
  mocks.auth = { user: null };
  page.rerender(<StaffCapacityPage />);
  expect(screen.getByText("Redirect: /staff/login")).toBeTruthy();
  mocks.auth = { user: { role: "hiker" } };
  page.rerender(<StaffCapacityPage />);
  expect(screen.getByText("Redirect: /")).toBeTruthy();
});

it("toggles navigation, signs out and shows the right loading, error and feedback states", async () => {
  mocks.staff = { ...mocks.staff, isLoading: true, errorMessage: "Failed", feedbackMessage: "Saved" };
  const page = render(<StaffCapacityPage />);
  expect(screen.getByText("Loading capacity configuration…")).toBeTruthy();
  expect(screen.getByText("Failed")).toBeTruthy();
  expect(screen.getByText("Saved")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Close navigation" }));
  expect(screen.getByRole("button", { name: "Open navigation" })).toBeTruthy();
  await act(async () => fireEvent.click(screen.getByText("Log out")));
  expect(mocks.auth.handleLogout).toHaveBeenCalledOnce();
  expect(mocks.navigate).toHaveBeenCalledWith("/", { replace: true });
  mocks.staff = { ...mocks.staff, isLoading: false, isTableModalOpen: true, isLoadingOccupancy: true, occupancyError: "Offline" };
  page.rerender(<StaffCapacityPage />);
  expect(screen.queryByText("Failed")).toBeNull();
  expect(screen.getByText("Loading occupancy…")).toBeTruthy();
  expect(screen.getByText(/Could not load occupancy/)).toBeTruthy();
});

it("forwards schedule copy series to the hook", () => {
  mocks.staff.isCopyWeekOpen = true;
  render(<StaffCapacityPage />);
  fireEvent.click(screen.getByText("Copy series"));
  expect(mocks.staff.copyWeek).toHaveBeenCalledWith("source", "destination", {
    destinations: ["destination"], excludedWeeks: ["excluded"], previewBookedWeeks: ["booked"],
  });
});

it("handles menu loading, failures, retries and successful saves and deletes", async () => {
  mocks.menu.isLoadingMenu = true;
  const page = render(<StaffCapacityPage />);
  fireEvent.click(screen.getByText("Add menu"));
  expect(screen.getByText("Loading menu…")).toBeTruthy();
  mocks.menu = { ...mocks.menu, isLoadingMenu: false, loadError: "Menu unavailable" };
  page.rerender(<StaffCapacityPage />);
  expect(screen.getByText("Menu unavailable")).toBeTruthy();
  mocks.menu = { ...mocks.menu, loadError: "", menu: { content: "Old menu" } };
  mocks.menu.saveMenu.mockResolvedValueOnce(null).mockResolvedValueOnce({
    menu: { content: "Updated menu" },
    menuChanged: true,
    menuEvent: "updated",
    emailOutcomes: { accepted: 0, failed: 0, missingAddresses: 0 },
    notificationRecipients: [],
  });
  mocks.menu.deleteMenu.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  page.rerender(<StaffCapacityPage />);
  expect(screen.getByText("Old menu")).toBeTruthy();
  await act(async () => fireEvent.click(screen.getByText("Save")));
  expect(screen.queryByRole("dialog", { name: "Menu updated" })).toBeNull();
  await act(async () => fireEvent.click(screen.getByText("Save")));
  expect(screen.getByRole("dialog", { name: "Menu updated" })).toBeTruthy();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Done" })));
  fireEvent.click(screen.getByText("Edit menu"));
  await act(async () => fireEvent.click(screen.getByText("Delete")));
  expect(screen.queryByText("Menu deleted successfully.")).toBeNull();
  await act(async () => fireEvent.click(screen.getByText("Delete")));
  expect(screen.getByText("Menu deleted successfully.")).toBeTruthy();
  fireEvent.click(screen.getByText("Add menu"));
  fireEvent.click(screen.getByText("Close editor"));
  expect(screen.queryByText("Close editor")).toBeNull();
});
