import express from "express";

import {
  BookingError,
  cancelBooking,
  getBookingsByHiker,
  getBookingById,
  listStaffReservations,
  getStaffReservationById,
} from "../dao/booking-dao.js";
import {
  requirePasswordChanged,
  requireRole,
  requireStaff,
  requireWarden,
} from "../middleware/require-role.js";
import { getDiningTables, getMealSlots } from "../dao/capacity-dao.js";
import { buildBookingConfirmationEmail } from "../services/booking-confirmation-content.js";
import { sendBookingConfirmationEmail } from "../services/booking-confirmation-service.js";
import { buildInitialPasswordEmail } from "../services/initial-password-content.js";
import { isValidCalendarDate } from "../services/date-validation.js";
import { isValidEmailFormat } from "../services/email-validation.js";
import { getMenuForSlot } from "../services/menu-service.js";
import {
  createBookingByStaff,
  createBookingForHiker,
  findHikers,
  getMealSlotAvailability,
  registerHikerByStaff,
  updateBookingByStaff,
} from "../services/booking-service.js";
import {
  acceptOffer,
  getWaitingListRequests,
  joinWaitingList,
  processWaitingListAfterCapacityChange,
  withdrawFromWaitingList,
} from "../services/waiting-list-service.js";
import {
  getHikerForInitialPasswordResend,
  replaceInitialPasswordAfterResend,
} from "../dao/auth-dao.js";
import { generateInitialPassword, hashPassword } from "../services/password.js";

/**
 * @typedef {import('../models/models.js').BookingDTO} BookingDTO
 * @typedef {import('../models/models.js').WaitingListRequestDTO} WaitingListRequestDTO
 * @typedef {import('../dao/waiting-list-dao.js').WaitingListRequest} WaitingListRequest
 */

/** @param {string} [saved] */
function dietaryRequirementsForEmail(saved = "") {
  if (!saved) return [];

  try {
    const entries = JSON.parse(saved);

    if (
      Array.isArray(entries) &&
      entries.every(
        (entry) =>
          typeof entry?.description === "string" &&
          typeof entry?.hasAllergies === "boolean",
      )
    ) {
      return entries.map(({ description, hasAllergies }, index) => ({
        description,
        hasAllergies,
        label: `Dietary requirement · Guest ${index + 1}`,
      }));
    }
  } catch {
    // Fall back to the stored text if the list cannot be parsed.
  }

  return [
    {
      hasAllergies: false,
      description: `Dietary requirements:\n${saved}`,
    },
  ];
}

/**
 * Whether an edit releases capacity from the original slot.
 *
 * @param {Awaited<ReturnType<typeof getBookingById>>} previous
 * @param {BookingDTO} updated
 * @returns {boolean}
 */
function bookingEditFreedSeats(previous, updated) {
  if (!previous || previous.status !== "confirmed") return false;
  if (
    previous.bookingDate !== updated.bookingDate ||
    previous.slotId !== updated.slotId
  ) {
    return true;
  }

  const updatedByTable = new Map(
    updated.allocations.map(({ tableId, seatsReserved }) => [
      tableId,
      seatsReserved,
    ]),
  );
  return previous.allocations.some(
    ({ tableId, seatsReserved }) =>
      seatsReserved > (updatedByTable.get(tableId) ?? 0),
  );
}

// Group booking endpoints and their error handler in a dedicated router.
const router = express.Router();

/**
 * Forwards rejected promises to Express error-handling middleware.
 *
 * @param {(
 *   req: import('express').Request,
 *   res: import('express').Response,
 *   next: import('express').NextFunction
 * ) => Promise<unknown>} handler
 * @returns {import('express').RequestHandler}
 */
function asyncRoute(handler) {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

/**
 * Sends the confirmation email for a booking that has already been saved
 * or cancelled.
 * Delivery failures are logged and never undo a valid booking or
 * encourage the client to submit it again.
 * Hikers without an email (temporary hikers) receive no confirmation.
 *
 * @param {{ full_name: string, email: string | null }} hiker
 * @param {BookingDTO} booking
 * @param {{ isEdit?: boolean, isCancellation?: boolean, cancellationRequestedBy?: "hiker" | "mountain_hut" }} [options]
 * @returns {Promise<boolean>} True when the sending service accepted the email.
 */
async function sendBookingConfirmation(
  hiker,
  booking,
  { isEdit = false, isCancellation = false, cancellationRequestedBy } = {},
) {
  const recipient = hiker.email;

  if (!recipient) {
    return false;
  }

  try {
    // Load slot details and table names for the confirmation message.
    const [mealSlots, tables] = await Promise.all([
      getMealSlots(),
      getDiningTables(),
    ]);

    const mealSlot = mealSlots.find((slot) => slot.id === booking.slotId);

    if (!mealSlot) {
      throw new Error(`Meal slot ${booking.slotId} not found.`);
    }

    // Include only tables allocated to this booking.
    const allocatedTableIds = new Set(
      booking.allocations.map((allocation) => allocation.tableId),
    );

    // Build the confirmation using saved booking details.
    // Include optional requests without automatically classifying them
    // as allergies; their full description remains in the message.
    const menu = !isEdit && !isCancellation
      ? await getMenuForSlot(booking.slotId).catch((error) => {
          console.error(`Could not load the menu for meal slot ${booking.slotId}:`, error);
          return null;
        })
      : null;

    const email = buildBookingConfirmationEmail({
      isEdit,
      isCancellation,
      cancellationRequestedBy,
      hasPublishedMenu: menu !== null,
      hiker: { full_name: hiker.full_name, email: recipient },
      booking,
      mealSlot,
      tables: tables.filter((table) => allocatedTableIds.has(table.id)),
      requirements: [
        ...dietaryRequirementsForEmail(booking.dietaryRequirements),
        ...(booking.specialRequests
          ? [
              {
                hasAllergies: false,
                label: "Special requests",
                description: booking.specialRequests,
              },
            ]
          : []),
      ],
    });

    // Report success when the sending service completes.
    // This does not confirm that it has reached the recipient's inbox.
    await sendBookingConfirmationEmail(email);

    return true;
  } catch (emailError) {
    // Log email failures while preserving the successfully saved booking.
    console.error(
      "Booking saved, but confirmation email could not be sent:",
      emailError,
    );

    return false;
  }
}

/**
 * Sends the initial credentials to a newly created full hiker.
 *
 * @param {{ fullName: string, email: string | null }} hiker
 * @param {string | undefined} initialPassword
 * @returns {Promise<boolean>}
 */
async function sendInitialPassword(hiker, initialPassword) {
  if (!initialPassword || !hiker.email) {
    return false;
  }

  try {
    const email = buildInitialPasswordEmail({
      fullName: hiker.fullName,
      email: hiker.email,
      initialPassword,
    });

    await sendBookingConfirmationEmail(email);

    return true;
  } catch (emailError) {
    console.error(
      "Hiker account saved, but initial password email could not be sent:",
      emailError,
    );

    return false;
  }
}

/* CREATE AND UPDATE */

// Use the same booking validation and persistence flow for creation and edits.
const saveBooking = asyncRoute(async (req, res) => {
  const user = req.user;
  const isEdit = req.method === "PUT";
  const rawBookingId = req.params.id;
  const bookingId = Number(rawBookingId);

  if (
    isEdit &&
    (typeof rawBookingId !== "string" ||
      !/^[1-9]\d*$/.test(rawBookingId) ||
      !Number.isSafeInteger(bookingId))
  ) {
    throw new BookingError(
      "INVALID_BOOKING",
      "A valid booking ID is required.",
    );
  }

  if (!user) {
    return res.status(401).json({
      error: {
        code: "UNAUTHENTICATED",
        message: "Login is required.",
      },
    });
  }

  const {
    bookingDate,
    slotId,
    partySize,
    dietaryRequirements,
    specialRequests,
  } = req.body ?? {};

  const bookingData = {
    hikerId: user.id,
    bookingDate,
    slotId,
    partySize,
    dietaryRequirements,
    specialRequests,
  };

  const previousBooking = isEdit ? await getBookingById(bookingId) : null;
  const booking = isEdit
    ? await createBookingForHiker(bookingData, bookingId)
    : await createBookingForHiker(bookingData);

  if (previousBooking && bookingEditFreedSeats(previousBooking, booking)) {
    await processWaitingListAfterCapacityChange(
      previousBooking.bookingDate,
      previousBooking.slotId,
    );
  }

  // [REQUIREMENT] MH-06: When a change has been done the change to the reservation should be notified by email.
  const emailSent = await sendBookingConfirmation(user, booking, { isEdit });

  return res.status(isEdit ? 200 : 201).json({ booking, emailSent });
});

router.post(
  "/bookings",
  requireRole("hiker"),
  requirePasswordChanged,
  saveBooking,
);
router.put(
  "/bookings/:id",
  requireRole("hiker"),
  requirePasswordChanged,
  saveBooking,
);

/* READ */

// Return bookings belonging to the authenticated hiker.
router.get(
  "/bookings",
  requireRole("hiker"),
  requirePasswordChanged,
  asyncRoute(async (req, res) => {
    const user = req.user;

    // Ensure an authenticated user is available before reading their bookings.
    if (!user) {
      return res.status(401).json({
        error: {
          code: "UNAUTHENTICATED",
          message: "Login is required.",
        },
      });
    }

    // Use the session user's ID rather than an ID supplied by the client.
    const bookings = await getBookingsByHiker(user.id);

    return res.status(200).json({ bookings });
  }),
);

// [REQUIREMENT] MH-04: Anyone can check seat availability for a date and meal slot without signing in.
router.get(
  "/bookings/availability",
  asyncRoute(async (req, res) => {
    const { bookingDate } = req.query;
    const rawSlotId = req.query.slotId;

    // Require a date string and a slot ID written as a positive integer.
    if (
      typeof bookingDate !== "string" ||
      typeof rawSlotId !== "string" ||
      !/^[1-9]\d*$/.test(rawSlotId)
    ) {
      return res.status(400).json({
        error: {
          code: "INVALID_BOOKING",
          message: "A valid booking date and meal-slot ID are required.",
        },
      });
    }

    // The service validates the calendar date and numeric slot ID,
    // then calculates the remaining seats.
    const availability = await getMealSlotAvailability(
      bookingDate,
      Number(rawSlotId),
    );

    // Report a slot that does not exist, is inactive, or does not match the date.
    if (!availability) {
      return res.status(404).json({
        error: {
          code: "MEAL_SLOT_NOT_FOUND",
          message: "The requested active meal slot was not found.",
        },
      });
    }

    // Availability is informative; this endpoint does not reserve seats.
    return res.status(200).json({ availability });
  }),
);

/* DELETE */

// Cancel a confirmed booking owned by the authenticated hiker.
// [REQUIREMENT] MH-08: As a hiker I want to cancel a table booking,
// so that the hut can make the places available to other guests.
router.delete(
  "/bookings/:id",
  requireRole("hiker"),
  requirePasswordChanged,
  asyncRoute(async (req, res) => {
    const user = req.user;
    const rawBookingId = req.params.id;
    const bookingId = Number(rawBookingId);

    // Reject malformed IDs and numbers outside the safe integer range.
    if (
      typeof rawBookingId !== "string" ||
      !/^[1-9]\d*$/.test(rawBookingId) ||
      !Number.isSafeInteger(bookingId)
    ) {
      return res.status(400).json({
        error: {
          code: "INVALID_BOOKING",
          message: "A valid booking ID is required.",
        },
      });
    }

    // Require a session user before attempting cancellation.
    if (!user) {
      return res.status(401).json({
        error: {
          code: "UNAUTHENTICATED",
          message: "Login is required.",
        },
      });
    }

    // Restrict cancellation to bookings owned by this hiker.
    // [REQUIREMENT] MH-08: There are no time constraints, hikers can cancel a
    // reservation at any time (until the meal service ends).
    const booking = await cancelBooking(bookingId, user.id);

    // Use the same response for missing, already cancelled, or unowned bookings.
    if (!booking) {
      return res.status(404).json({
        error: {
          code: "BOOKING_NOT_FOUND",
          message: "The requested booking was not found.",
        },
      });
    }

    await processWaitingListAfterCapacityChange(
      booking.bookingDate,
      booking.slotId,
    );

    // [REQUIREMENT] MH-08: Any change to the reservation, including its
    // cancellation, should be notified by email.
    const emailSent = await sendBookingConfirmation(user, booking, {
      isCancellation: true,
    });

    // Return the cancelled booking read in the same transaction as the update.
    return res.status(200).json({ booking, emailSent });
  }),
);

/* WAITING LIST */

/**
 * Reads the waiting-list request ID of the route.
 *
 * @param {string | string[]} rawRequestId
 * @returns {number}
 */
function parseWaitingListRequestId(rawRequestId) {
  const text = String(rawRequestId);
  const requestId = Number(text);

  if (!/^[1-9]\d*$/.test(text) || !Number.isSafeInteger(requestId)) {
    throw new BookingError(
      "INVALID_BOOKING",
      "A valid waiting-list request ID is required.",
    );
  }

  return requestId;
}

/**
 * Keeps only what the owner needs: hiker contact details and the queue
 * position stay on the server, and the deadline is grouped with the held seats.
 *
 * @param {WaitingListRequest} request
 * @returns {WaitingListRequestDTO}
 */
function toWaitingListRequestDTO({
  id,
  bookingDate,
  slotId,
  slotName,
  slotStartTime,
  slotEndTime,
  partySize,
  dietaryRequirements,
  specialRequests,
  status,
  offerDeadline,
  allocations,
}) {
  return {
    id,
    bookingDate,
    slotId,
    slotName,
    slotStartTime,
    slotEndTime,
    partySize,
    dietaryRequirements,
    specialRequests,
    status,
    offer:
      status === "offered" && offerDeadline
        ? { acceptanceDeadline: offerDeadline, allocations }
        : null,
  };
}

// [REQUIREMENT] MH-16: As a hiker I want to join a waiting list when a meal slot is full,
// so that I can be offered a table if space becomes available.
router.post(
  "/waiting-list-requests",
  requireRole("hiker"),
  requirePasswordChanged,
  asyncRoute(async (req, res) => {
    const user = /** @type {Express.User} */ (req.user);
    const {
      bookingDate,
      slotId,
      partySize,
      dietaryRequirements,
      specialRequests,
    } = req.body ?? {};

    // [REQUIREMENT] MH-16: Hikers join with all the reservation details (date, time,
    // party size, optional requirements). Joining does not hold any seats.
    // The service rejects the request while the party still fits in the slot.
    const request = await joinWaitingList({
      hikerId: user.id,
      bookingDate,
      slotId,
      partySize,
      dietaryRequirements,
      specialRequests,
    });

    return res.status(201).json({ request: toWaitingListRequestDTO(request) });
  }),
);

// [REQUIREMENT] MH-16: Waiting-list requests are shown to their owner like actual
// reservations, with a pending offer and its acceptance deadline.
router.get(
  "/waiting-list-requests",
  requireRole("hiker"),
  requirePasswordChanged,
  asyncRoute(async (req, res) => {
    const user = /** @type {Express.User} */ (req.user);

    // Use the session user's ID rather than an ID supplied by the client.
    const requests = await getWaitingListRequests(user.id);

    return res
      .status(200)
      .json({ requests: requests.map(toWaitingListRequestDTO) });
  }),
);

// [REQUIREMENT] MH-16: Hikers should be able to withdraw their own waiting-list
// reservations. A withdrawn offer releases its seats for the next request.
router.delete(
  "/waiting-list-requests/:id",
  requireRole("hiker"),
  requirePasswordChanged,
  asyncRoute(async (req, res) => {
    const user = /** @type {Express.User} */ (req.user);
    const requestId = parseWaitingListRequestId(req.params.id);

    // Missing, closed and other hikers' requests give the same 404 response.
    const request = await withdrawFromWaitingList(user.id, requestId);

    return res.status(200).json({ request: toWaitingListRequestDTO(request) });
  }),
);

// [REQUIREMENT] MH-16: The notified hiker confirms the offer before the deadline,
// and the held seats become a confirmed booking.
router.post(
  "/waiting-list-requests/:id/acceptance",
  requireRole("hiker"),
  requirePasswordChanged,
  asyncRoute(async (req, res) => {
    const user = /** @type {Express.User} */ (req.user);
    const requestId = parseWaitingListRequestId(req.params.id);

    // The DAO refuses expired offers even before they are processed.
    const booking = await acceptOffer(user.id, requestId);

    // [REQUIREMENT] MH-03: The hiker receives a confirmation containing the details of the booking.
    const emailSent = await sendBookingConfirmation(user, booking);

    return res.status(201).json({ booking, emailSent });
  }),
);

/* STAFF RESERVATION READS */

// Staff can inspect confirmed and cancelled reservations. Both filters are
// optional and, when provided, are applied together.
// [REQUIREMENT] MH-13: As an employee I want to modify the details of a reservation,
// so that I can manage last minute issues. Only staff can list and select reservations.
router.get(
  "/staff/bookings",
  requireStaff,
  asyncRoute(async (req, res) => {
    const { bookingDate, slotId: rawSlotId } = req.query;

    if (bookingDate !== undefined && !isValidCalendarDate(bookingDate)) {
      return res.status(400).json({
        error: {
          code: "INVALID_BOOKING_DATE",
          message: "A valid booking date in YYYY-MM-DD format is required.",
        },
      });
    }

    const slotId = rawSlotId === undefined ? undefined : Number(rawSlotId);
    if (
      rawSlotId !== undefined &&
      (typeof rawSlotId !== "string" ||
        !/^[1-9]\d*$/.test(rawSlotId) ||
        !Number.isSafeInteger(slotId))
    ) {
      return res.status(400).json({
        error: {
          code: "INVALID_SLOT_ID",
          message: "A valid positive meal-slot ID is required.",
        },
      });
    }

    const bookings = await listStaffReservations({ bookingDate, slotId });
    return res.status(200).json({ bookings });
  }),
);

// Read a reservation with its table allocations to prefill the staff editor.
// [REQUIREMENT] MH-13: Staff see the current tables before rearranging people across them.
router.get(
  "/staff/bookings/:id",
  requireStaff,
  asyncRoute(async (req, res) => {
    const rawId = req.params.id;
    const bookingId = Number(rawId);
    if (
      typeof rawId !== "string" ||
      !/^[1-9]\d*$/.test(rawId) ||
      !Number.isSafeInteger(bookingId)
    ) {
      return res.status(400).json({
        error: {
          code: "INVALID_BOOKING_ID",
          message: "A valid reservation ID is required.",
        },
      });
    }

    const booking = await getStaffReservationById(bookingId);
    if (!booking) {
      return res.status(404).json({
        error: {
          code: "BOOKING_NOT_FOUND",
          message: "The requested booking was not found.",
        },
      });
    }
    return res.status(200).json({ booking });
  }),
);

/* STAFF BOOKINGS */

// Find hikers, including temporary ones, by name, email or phone.
// [REQUIREMENT] MH-07: The hiker can be already present in the system
// (can be matched by name, phone or email).
router.get(
  "/staff/hikers",
  requireStaff,
  asyncRoute(async (req, res) => {
    // The service rejects missing, too short or too long search terms,
    // so the whole list of hikers is never returned at once.
    const hikers = await findHikers(req.query.search);

    return res.status(200).json({ hikers });
  }),
);

// Register a new full or temporary hiker without creating a booking.
// [REQUIREMENT] MH-07: If the hiker is missing, it is possible to enter the full details
// and create a regular hiker profile that can later use the system web interface,
// or quickly provide minimal info (name + optional phone), leading to a temporary
// hiker that is not entitled to login and operate via web.
router.post(
  "/staff/hikers",
  requireStaff,
  asyncRoute(async (req, res) => {
    // The service validates the hiker type and fields.
    // [REQUIREMENT] MH-07: If a full hiker account is created, the password is randomly
    // generated and sent to the hiker by email.
    const registration = await registerHikerByStaff(req.body);
    const passwordSent = await sendInitialPassword(
      registration.hiker,
      registration.initialPassword,
    );

    return res.status(201).json({
      hiker: registration.hiker,
      passwordSent,
    });
  }),
);

// Resend first-login credentials to the email saved on the hiker account.
router.post(
  "/staff/hikers/:hikerId/initial-password-email",
  requireStaff,
  asyncRoute(async (req, res) => {
    const hikerId = Number(req.params.hikerId);

    if (!Number.isSafeInteger(hikerId) || hikerId < 1) {
      return res.status(400).json({
        error: {
          code: "INVALID_HIKER_ID",
          message: "A valid hiker ID is required.",
        },
      });
    }

    const hiker = await getHikerForInitialPasswordResend(hikerId);

    if (!hiker) {
      return res.status(409).json({
        error: {
          code: "FIRST_LOGIN_EMAIL_UNAVAILABLE",
          message: "This account is not eligible for a first-login email.",
        },
      });
    }

    const newPassword = generateInitialPassword();
    const newHash = await hashPassword(newPassword);
    const sent = await sendInitialPassword(hiker, newPassword);

    if (!sent) {
      return res.status(502).json({
        error: {
          code: "FIRST_LOGIN_EMAIL_FAILED",
          message: "The email could not be sent. Please try again.",
        },
      });
    }

    const updated = await replaceInitialPasswordAfterResend(
      hikerId,
      hiker.email,
      hiker.passwordHash,
      newHash,
    );

    if (!updated) {
      return res.status(409).json({
        error: {
          code: "FIRST_LOGIN_ACCOUNT_CHANGED",
          message:
            "The account changed during the resend. The password in this email was not activated.",
        },
      });
    }

    return res.status(204).end();
  }),
);

// Create a booking entered by staff for an existing, new or temporary hiker.
// [REQUIREMENT] MH-07: As an employee I want to enter a reservation for a hiker,
// so that I can accept reservations via other channels than web.
// [REQUIREMENT] MH-07: The procedure must allow to either quickly enter name and possibly
// phone or enter the full details of the hiker, in addition to the reservation details.
router.post(
  "/staff/bookings",
  requireStaff,
  asyncRoute(async (req, res) => {
    const {
      hiker,
      confirmationEmail,
      bookingDate,
      slotId,
      partySize,
      dietaryRequirements,
      specialRequests,
    } = req.body ?? {};

    let temporaryRecipient = null;

    // A null confirmation email is the same as leaving it out.
    if (confirmationEmail !== undefined && confirmationEmail !== null) {
      const email =
        typeof confirmationEmail === "string" ? confirmationEmail.trim() : "";

      if (
        hiker?.type !== "temporary" ||
        email.length > 254 ||
        !isValidEmailFormat(email)
      ) {
        throw new BookingError(
          "INVALID_HIKER",
          "Enter a valid confirmation email for the temporary hiker.",
        );
      }

      temporaryRecipient = email;
    }

    // The service validates the request; the DAO creates the hiker (if new)
    // and the booking in one transaction, reusing the availability checks
    // and table allocation.
    // [REQUIREMENT] MH-07: There is only one time constraint for employee-made
    // reservations: they cannot be made after the beginning of the time slot.
    const result = await createBookingByStaff({
      hiker: temporaryRecipient
        ? { ...hiker, email: temporaryRecipient }
        : hiker,
      bookingDate,
      slotId,
      partySize,
      dietaryRequirements,
      specialRequests,
    });

    // Send the booking confirmation when the hiker has an email address.
    const emailRecipient = result.hiker.email;

    const emailSent = await sendBookingConfirmation(
      { full_name: result.hiker.fullName, email: emailRecipient },
      result.booking,
    );
    const passwordSent = await sendInitialPassword(
      result.hiker,
      result.initialPassword,
    );

    return res.status(201).json({
      booking: result.booking,
      hiker: result.hiker,
      emailSent,
      passwordSent,
      emailRecipient,
    });
  }),
);

// Save the party size, dietary requirements and table allocations together.
// [REQUIREMENT] MH-13: It should be possible to rearrange people across tables,
// add new people to a party and change or add dietary restrictions or allergies.
router.put(
  "/staff/bookings/:id",
  requireStaff,
  asyncRoute(async (req, res) => {
    const rawBookingId = req.params.id;
    const bookingId = Number(rawBookingId);

    if (
      typeof rawBookingId !== "string" ||
      !/^[1-9]\d*$/.test(rawBookingId) ||
      !Number.isSafeInteger(bookingId)
    ) {
      throw new BookingError(
        "INVALID_BOOKING",
        "A valid booking ID is required.",
      );
    }

    const previousBooking = await getBookingById(bookingId);
    const booking = await updateBookingByStaff(bookingId, req.body);

    if (previousBooking && bookingEditFreedSeats(previousBooking, booking)) {
      await processWaitingListAfterCapacityChange(
        previousBooking.bookingDate,
        previousBooking.slotId,
      );
    }

    // Notification is best-effort and must not invalidate a saved reservation.
    /** @type {"accepted" | "skipped" | "failed"} */
    let emailOutcome = "failed";
    let emailSent = false;
    /** @type {string | null} */
    let emailRecipient = null;

    try {
      const reservation =
        /** @type {{ hikerEmail: string | null, hikerName: string } | null} */ (
          await getStaffReservationById(bookingId)
        );

      if (!reservation) {
        throw new Error(`Reservation ${bookingId} not found after update.`);
      }

      emailRecipient = reservation.hikerEmail;
      const recipient = emailRecipient?.trim();

      if (!recipient) {
        emailOutcome = "skipped";
      } else {
        emailSent = await sendBookingConfirmation(
          { full_name: reservation.hikerName, email: recipient },
          booking,
          { isEdit: true },
        );

        emailOutcome = emailSent ? "accepted" : "failed";
      }
    } catch (emailError) {
      console.error(
        "Booking saved, but its owner could not be retrieved:",
        emailError,
      );
    }

    return res.status(200).json({
      booking,
      emailSent,
      emailRecipient,
      emailOutcome,
    });
  }),
);

router.post(
  "/staff/bookings/:id/update-email",
  requireStaff,
  asyncRoute(async (req, res) => {
    const rawBookingId = req.params.id;
    const bookingId = Number(rawBookingId);

    if (
      typeof rawBookingId !== "string" ||
      !/^[1-9]\d*$/.test(rawBookingId) ||
      !Number.isSafeInteger(bookingId)
    ) {
      throw new BookingError(
        "INVALID_BOOKING",
        "A valid booking ID is required.",
      );
    }

    const booking = await getBookingById(bookingId);
    const reservation = await getStaffReservationById(bookingId);

    if (!booking || !reservation || booking.status !== "confirmed") {
      throw new BookingError(
        "BOOKING_NOT_FOUND",
        "The requested booking was not found.",
      );
    }

    const emailRecipient = reservation.hikerEmail?.trim() || null;

    if (!emailRecipient) {
      return res.json({
        emailSent: false,
        emailRecipient: null,
        emailOutcome: "skipped",
      });
    }

    const emailSent = await sendBookingConfirmation(
      { full_name: reservation.hikerName, email: emailRecipient },
      booking,
      { isEdit: true },
    );

    return res.json({
      emailSent,
      emailRecipient,
      emailOutcome: emailSent ? "accepted" : "failed",
    });
  }),
);

// Only wardens may cancel reservations on behalf of their owners.
router.delete(
  "/staff/bookings/:id",
  requireWarden,
  asyncRoute(async (req, res) => {
    const rawBookingId = req.params.id;
    const bookingId = Number(rawBookingId);
    if (
      typeof rawBookingId !== "string" ||
      !/^[1-9]\d*$/.test(rawBookingId) ||
      !Number.isSafeInteger(bookingId)
    ) {
      throw new BookingError(
        "INVALID_BOOKING",
        "A valid booking ID is required.",
      );
    }

    const cancellationRequestedBy = req.body?.requestedBy;
    if (
      cancellationRequestedBy !== undefined &&
      cancellationRequestedBy !== "hiker" &&
      cancellationRequestedBy !== "mountain_hut"
    ) {
      throw new BookingError("INVALID_BOOKING", "Choose who requested the cancellation.");
    }

    // Omitting the owner restriction is safe only behind the warden guard.
    const booking = await cancelBooking(bookingId);
    if (!booking) {
      throw new BookingError(
        "BOOKING_NOT_FOUND",
        "The requested booking was not found.",
      );
    }

    await processWaitingListAfterCapacityChange(
      booking.bookingDate,
      booking.slotId,
    );

    // Cancellation is already committed. Notification failures must not undo it.
    let reservation;
    try {
      reservation = await getStaffReservationById(bookingId);
      if (!reservation) {
        throw new Error(
          `Reservation ${bookingId} not found after cancellation.`,
        );
      }
    } catch (error) {
      console.error(
        "Booking cancelled, but its owner could not be retrieved:",
        error,
      );
      return res
        .status(200)
        .json({
          booking,
          emailSent: false,
          emailRecipient: null,
          emailOutcome: "failed",
        });
    }

    const emailSent = await sendBookingConfirmation(
      { full_name: reservation.hikerName, email: reservation.hikerEmail },
      booking,
      { isCancellation: true, cancellationRequestedBy },
    );
    return res.status(200).json({
      booking,
      emailSent,
      emailRecipient: reservation.hikerEmail,
      emailOutcome: emailSent
        ? "accepted"
        : reservation.hikerEmail
          ? "failed"
          : "skipped",
    });
  }),
);

/* ERROR HANDLING */

/** @type {import('express').ErrorRequestHandler} */
const handleBookingError = (error, _req, res, next) => {
  // Delegate if a response has already started, avoiding a second response.
  if (res.headersSent) {
    return next(error);
  }

  // Translate known booking failures into appropriate HTTP status codes.
  if (error instanceof BookingError) {
    let status;

    switch (error.code) {
      // Invalid request data is reported as a client input error.
      case "INVALID_BOOKING":
      case "INVALID_PARTY_SIZE":
      case "INVALID_HIKER":
      case "INVALID_TABLE_ASSIGNMENT":
        status = 400;
        break;

      // A requested meal slot or hiker does not exist.
      case "SLOT_NOT_FOUND":
      case "BOOKING_NOT_FOUND":
      case "HIKER_NOT_FOUND":
      case "WAITING_LIST_REQUEST_NOT_FOUND":
        status = 404;
        break;

      // The request conflicts with availability, booking or account rules.
      case "SLOT_INACTIVE":
      case "NO_AVAILABILITY":
      case "DUPLICATE_BOOKING":
      case "BOOKING_EDIT_TOO_LATE":
      case "BOOKING_CANCEL_TOO_LATE":
      case "BOOKING_TOO_LATE":
      case "EMAIL_ALREADY_REGISTERED":
      case "WAITING_LIST_NOT_NEEDED":
      case "DUPLICATE_WAITING_LIST_REQUEST":
      case "WAITING_LIST_OFFER_EXPIRED":
      case "WAITING_LIST_OFFER_NOT_PENDING":
        status = 409;
        break;

      // Unrecognized booking error codes are treated as server failures.
      default:
        console.error("Unexpected booking error:", error);

        return res.status(500).json({
          error: {
            code: "INTERNAL_SERVER_ERROR",
            message: "An unexpected error occurred.",
          },
        });
    }

    // Preserve the known error code and message for the client.
    return res.status(status).json({
      error: {
        code: error.code,
        message: error.message,
      },
    });
  }

  // Report a temporary database lock as a retryable service failure.
  if (error?.code === "SQLITE_BUSY") {
    return res.status(503).json({
      error: {
        code: "DATABASE_BUSY",
        message: "The service is temporarily busy. Please try again later.",
      },
    });
  }

  // Log unexpected failures and return a generic message to the client.
  console.error("Booking API error:", error);

  return res.status(500).json({
    error: {
      code: "INTERNAL_SERVER_ERROR",
      message: "An unexpected error occurred.",
    },
  });
};

// Register the error handler after all booking routes.
router.use(handleBookingError);

export default router;
