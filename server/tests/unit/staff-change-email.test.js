import { beforeEach, expect, it, vi } from "vitest";

// Keep the mocks available to the hoisted module factories.
const mocks = vi.hoisted(() => ({
  updateBookingByStaff: vi.fn(),
  getUserById: vi.fn(),
  sendEmail: vi.fn(),
}));

vi.mock("../../services/booking-service.js", () => ({
  updateBookingByStaff: mocks.updateBookingByStaff,
}));

vi.mock("../../dao/auth-dao.js", async (importOriginal) => ({
  ...(await importOriginal()),
  getUserById: mocks.getUserById,
}));

vi.mock("../../services/booking-confirmation-service.js", () => ({
  sendBookingConfirmationEmail: mocks.sendEmail,
}));

import router from "../../routes/booking-routes.js";

const savedBooking = {
  id: 5,
  hikerId: 9,
  bookingDate: "2099-09-15",
  slotId: 3,
  partySize: 3,
  dietaryRequirements: "",
  specialRequests: "",
  status: "confirmed",
  allocations: [{ tableId: 1, seatsReserved: 3 }],
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.updateBookingByStaff.mockResolvedValue(savedBooking);
});

/**
 * Runs the staff update handler directly; the integration tests cover
 * authentication and the real database.
 */
async function updateReservation() {
  const layer = router.stack.find(
    (item) => item.route?.path === "/staff/bookings/:id" && item.route.methods.put,
  );
  const handler = layer.route.stack.at(-1).handle;

  const res = { status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  res.json.mockReturnValue(res);
  const next = vi.fn();

  handler({ params: { id: "5" }, body: { partySize: 3 } }, res, next);

  await vi.waitFor(() => {
    expect(res.json.mock.calls.length + next.mock.calls.length).toBe(1);
  });

  return { res, next };
}

it("keeps a saved change when the hiker cannot be read for the email", async () => {
  const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  const failure = new Error("Database unavailable");
  mocks.getUserById.mockRejectedValue(failure);

  try {
    const { res, next } = await updateReservation();

    expect(mocks.updateBookingByStaff).toHaveBeenCalledWith(5, { partySize: 3 });
    expect(mocks.getUserById).toHaveBeenCalledWith(9);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({
      booking: savedBooking,
      emailSent: false,
    });
    // Unknown, not null: the client must not report a missing email address.
    expect(res.json.mock.calls[0][0].emailRecipient).toBeUndefined();
    expect(next).not.toHaveBeenCalled();
    expect(mocks.sendEmail).not.toHaveBeenCalled();
    expect(consoleError).toHaveBeenCalledWith(
      "Booking saved, but the hiker could not be read for the update email:",
      failure,
    );
  } finally {
    consoleError.mockRestore();
  }
});

it("sends no email when the hiker no longer exists", async () => {
  mocks.getUserById.mockResolvedValue(undefined);

  const { res } = await updateReservation();

  expect(res.status).toHaveBeenCalledWith(200);
  expect(res.json).toHaveBeenCalledWith({
    booking: savedBooking,
    emailSent: false,
  });
  expect(mocks.sendEmail).not.toHaveBeenCalled();
});
