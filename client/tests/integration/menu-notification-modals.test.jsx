import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";

import MenuReservationWarningModal from "../../src/components/menu/MenuReservationWarningModal.jsx";
import MenuSaveFeedbackModal from "../../src/components/menu/MenuSaveFeedbackModal.jsx";

afterEach(cleanup);

it.each([
  [0, "None of these reservations has an email address."],
  [1, "When you publish this menu, a menu confirmation email will be sent"],
])("warns before publishing with %i reachable reservations", (withEmail, message) => {
  const onContinue = vi.fn();
  const onClose = vi.fn();

  render(
    <MemoryRouter>
      <MenuReservationWarningModal
        impact={{ confirmedReservations: 2, reservationsWithEmail: withEmail }}
        hasMenu={false}
        slot={{
          id: 42,
          slotDate: "2092-12-02",
          name: "Lunch",
          startTime: "12:00",
          endTime: "13:00",
          isActive: true,
        }}
        onClose={onClose}
        onContinue={onContinue}
      />
    </MemoryRouter>,
  );

  const dialog = screen.getByRole("dialog", { name: "Add menu to a booked meal slot?" });
  expect(within(dialog).getByText("Confirmed reservations").nextElementSibling.textContent).toBe("2");
  expect(within(dialog).getByText("With an email address").nextElementSibling.textContent).toBe(String(withEmail));
  expect(within(dialog).getByText("Without an email address").nextElementSibling.textContent).toBe(String(2 - withEmail));
  expect(dialog.textContent).toContain(message);
  expect(dialog.querySelector(".mh-warning-mark-triangle .bi-exclamation-triangle")).toBeTruthy();

  fireEvent.click(within(dialog).getByRole("button", { name: "Continue to add menu" }));
  expect(onContinue).toHaveBeenCalledTimes(1);
  expect(onClose).not.toHaveBeenCalled();
});

it("shows unchanged menu feedback without a divider or notification lists", () => {
  const onClose = vi.fn();

  render(
    <MenuSaveFeedbackModal
      result={{
        menuEvent: "unchanged",
        emailOutcomes: { accepted: 0, failed: 0, missingAddresses: 0 },
        notificationRecipients: [],
      }}
      onClose={onClose}
    />,
  );

  const dialog = screen.getByRole("dialog", { name: "No changes to save" });
  expect(within(dialog).getByText("The menu is unchanged. No emails were sent.")).toBeTruthy();
  expect(dialog.querySelector(".modal-header.border-bottom-0")).toBeTruthy();
  expect(dialog.querySelector("details")).toBeNull();

  fireEvent.click(within(dialog).getByRole("button", { name: "Done" }));
  expect(onClose).toHaveBeenCalledTimes(1);
});

it("links only failed reservations to the exact filtered list", () => {
  render(
    <MenuSaveFeedbackModal
      result={{
        menuEvent: "published",
        emailOutcomes: { accepted: 0, failed: 4, missingAddresses: 0 },
        notificationRecipients: [
          { bookingId: 11, hikerName: "Ada Rossi", hikerPhone: " +39 333 123 4567 ", outcome: "failed" },
          { bookingId: 12, hikerName: "Luca Bianchi", hikerPhone: null, outcome: "failed" },
          { bookingId: 13, hikerName: "Anna Conti", hikerPhone: "unknown", outcome: "failed" },
          { bookingId: 14, hikerName: "Marco Riva", hikerPhone: "12+34", outcome: "failed" },
        ],
      }}
      slot={{ id: 42, slotDate: "2092-12-02", name: "Lunch", startTime: "12:00", endTime: "13:00", isActive: true }}
      onClose={vi.fn()}
    />,
  );

  const dialog = screen.getByRole("dialog", { name: "Menu published" });
  expect(dialog.querySelector(".modal-header.border-bottom-0")).toBeNull();
  expect(dialog.querySelector(".modal-dialog.modal-dialog-scrollable")).toBeTruthy();
  expect(dialog.querySelector(".modal-footer").contains(
    within(dialog).getByRole("button", { name: "Done" }),
  )).toBe(true);

  const link = within(dialog).getByRole("link", { name: "View reservations with failed notifications (4)" });
  expect(link.getAttribute("href")).toBe(
    "/staff/reservations?bookingDate=2092-12-02&slotId=42&status=confirmed#notification-bookings=11,12,13,14&notification-outcome=failed",
  );
  expect(link.getAttribute("target")).toBe("_blank");
  expect(within(dialog).getAllByRole("link")).toHaveLength(1);
});

it.each([
  ["published", "Menu published"],
  ["updated", "Menu updated"],
])("shows a results card when the menu is %s without notifications", (menuEvent, title) => {
  render(
    <MenuSaveFeedbackModal
      result={{
        menuEvent,
        emailOutcomes: { accepted: 0, failed: 0, missingAddresses: 0 },
        notificationRecipients: [],
      }}
      slot={{ id: 42, slotDate: "2092-12-02", name: "Lunch", startTime: "12:00", endTime: "13:00", isActive: true }}
      onClose={vi.fn()}
    />,
  );

  const dialog = within(screen.getByRole("dialog", { name: title }));
  const results = within(dialog.getByRole("region", { name: "Notification results" }));

  expect(dialog.getByText("Lunch, 12:00 - 13:00")).toBeTruthy();
  expect(results.getByText("No notifications were sent.")).toBeTruthy();
  expect(results.queryByRole("link")).toBeNull();
});
