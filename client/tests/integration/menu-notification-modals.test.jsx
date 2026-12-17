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
        bookingDate="2092-12-02"
        slotId={42}
        onClose={onClose}
        onContinue={onContinue}
      />
    </MemoryRouter>,
  );

  const dialog = screen.getByRole("dialog", { name: "Add menu to a booked meal slot?" });
  expect(within(dialog).getByText("2 confirmed reservations")).toBeTruthy();
  expect(dialog.textContent).toContain(`${withEmail} with an email address · ${2 - withEmail} without`);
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

it("shows published menu recipients and links only callable phone numbers", () => {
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
      onClose={vi.fn()}
    />,
  );

  const dialog = screen.getByRole("dialog", { name: "Menu published" });
  expect(dialog.querySelector(".modal-header.border-bottom-0")).toBeNull();
  expect(dialog.querySelector(".modal-dialog.modal-dialog-scrollable")).toBeTruthy();
  expect(dialog.querySelector(".modal-footer").contains(
    within(dialog).getByRole("button", { name: "Done" }),
  )).toBe(true);

  fireEvent.click(within(dialog).getByText("View failed reservations (4)"));
  const list = within(dialog).getByRole("region", {
    name: "Failed to send — reservation details",
  });
  expect(list.classList.contains("mh-menu-notification-list")).toBe(true);
  expect(list.tabIndex).toBe(0);
  expect(within(list).getAllByRole("listitem")).toHaveLength(4);

  const links = within(list).getAllByRole("link");
  expect(links).toHaveLength(1);
  expect(links[0].getAttribute("href")).toBe("tel:+393331234567");
});
