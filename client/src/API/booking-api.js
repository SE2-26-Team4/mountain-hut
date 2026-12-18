import { ApiError, createRequest } from "./api-request.js";

/**
 * @typedef {import('../models/models.js').MealSlotDTO} MealSlotDTO
 * @typedef {import('../models/models.js').MealSlotAvailabilityDTO} MealSlotAvailabilityDTO
 * @typedef {import('../models/models.js').CreateBookingRequestDTO} CreateBookingRequestDTO
 * @typedef {import('../models/models.js').BookingDTO} BookingDTO
 * @typedef {import('../models/models.js').HikerDTO} HikerDTO
 * @typedef {import('../models/models.js').StaffHikerInputDTO} StaffHikerInputDTO
 * @typedef {import('../models/models.js').CreateStaffBookingRequestDTO} CreateStaffBookingRequestDTO
 * @typedef {import('../models/models.js').StaffHikerRegistrationDTO} StaffHikerRegistrationDTO
 * @typedef {import('../models/models.js').StaffBookingResultDTO} StaffBookingResultDTO
 * @typedef {import('../models/models.js').UpdateStaffBookingDetailsDTO} UpdateStaffBookingDetailsDTO
 */

class BookingApiError extends ApiError {
  name = "BookingApiError";
}

const request = createRequest(
  BookingApiError,
  "The booking request could not be completed.",
);

/**
 * @returns {Promise<MealSlotDTO[]>}
 */
async function getMealSlots() {
  /** @type {{ mealSlots: MealSlotDTO[] }} */
  const data = await request("/meal-slots");

  return data.mealSlots;
}

/**
 * @param {string} bookingDate - Booking date in YYYY-MM-DD format.
 * @param {number} slotId
 * @returns {Promise<MealSlotAvailabilityDTO>}
 */
async function getAvailability(bookingDate, slotId) {
  const query = new URLSearchParams({
    bookingDate,
    slotId: String(slotId),
  });

  /** @type {{ availability: MealSlotAvailabilityDTO }} */
  const data = await request(`/bookings/availability?${query}`);

  return data.availability;
}

/**
 * @param {CreateBookingRequestDTO} booking
 * @returns {Promise<{ booking: BookingDTO, emailSent: boolean }>}
 */
async function createBooking(booking) {
  /** @type {{ booking: BookingDTO, emailSent: boolean }} */
  const data = await request("/bookings", {
    method: "POST",
    body: JSON.stringify(booking),
  });

  return data;
}

/* STAFF */

/**
 * Finds hikers, including temporary ones, by name, email or phone.
 *
 * @param {string} search - Between 2 and 100 characters.
 * @returns {Promise<HikerDTO[]>}
 */
async function searchHikers(search) {
  const query = new URLSearchParams({ search });

  /** @type {{ hikers: HikerDTO[] }} */
  const data = await request(`/staff/hikers?${query}`);

  return data.hikers;
}

/**
 * Registers a new full or temporary hiker without a booking.
 *
 * @param {Exclude<StaffHikerInputDTO, { type: 'existing' }>} hiker
 * @returns {Promise<StaffHikerRegistrationDTO>}
 */
async function createHiker(hiker) {
  /** @type {StaffHikerRegistrationDTO} */
  const data = await request("/staff/hikers", {
    method: "POST",
    body: JSON.stringify(hiker),
  });

  return data;
}

/**
 * Requests a new first-login email for a hiker registered by staff.
 *
 * @param {number} hikerId
 * @returns {Promise<void>}
 */
async function resendInitialPasswordEmail(hikerId) {
  await request(`/staff/hikers/${hikerId}/initial-password-email`, {
    method: "POST",
  });
}

/**
 * Creates a booking for an existing, new or temporary hiker.
 *
 * @param {CreateStaffBookingRequestDTO} booking
 * @returns {Promise<StaffBookingResultDTO>}
 */
async function createStaffBooking(booking) {
  /** @type {StaffBookingResultDTO} */
  const data = await request("/staff/bookings", {
    method: "POST",
    body: JSON.stringify(booking),
  });

  return data;
}

/**
 * Lists staff reservations. Both filters are optional and combined by the API.
 * @param {{ bookingDate?: string, slotId?: number }} [filters]
 * @returns {Promise<import('../models/models.js').StaffReservationDTO[]>}
 */
async function listStaffReservations({ bookingDate, slotId } = {}) {
  const query = new URLSearchParams();
  if (bookingDate !== undefined) query.set("bookingDate", bookingDate);
  if (slotId !== undefined) query.set("slotId", String(slotId));

  const suffix = query.size ? `?${query}` : "";
  /** @type {{ bookings: import('../models/models.js').StaffReservationDTO[] }} */
  const data = await request(`/staff/bookings${suffix}`);
  return data.bookings;
}

/**
 * Reads a reservation with its current table allocations for the staff editor.
 * @param {number} bookingId
 * @returns {Promise<import('../models/models.js').StaffReservationDetailsDTO>}
 */
async function getStaffReservation(bookingId) {
  /** @type {{ booking: import('../models/models.js').StaffReservationDetailsDTO }} */
  const data = await request(`/staff/bookings/${bookingId}`);
  return data.booking;
}

/**
 * Saves a staff reservation change.
 *
 * @param {number} bookingId
 * @param {UpdateStaffBookingDetailsDTO} details
 * @returns {Promise<import("../models/models.js").StaffReservationUpdateResultDTO>}
 */
function updateStaffBooking(bookingId, details) {
  return request(`/staff/bookings/${bookingId}`, {
    method: "PUT",
    body: JSON.stringify(details),
  });
}

/**
 * @param {number} bookingId
 * @returns {Promise<Omit<
 *   import("../models/models.js").StaffReservationUpdateResultDTO,
 *   "booking"
 * >>}
 */
function resendReservationUpdateEmail(bookingId) {
  return request(`/staff/bookings/${bookingId}/update-email`, {
    method: "POST",
  });
}

/**
 * @param {number} bookingId
 * @param {CreateBookingRequestDTO} booking
 * @returns {Promise<{ booking: BookingDTO, emailSent: boolean }>}
 */
function updateBooking(bookingId, booking) {
  return request(`/bookings/${bookingId}`, {
    method: "PUT",
    body: JSON.stringify(booking),
  });
}

/**
 * Cancels a reservation as a warden.
 * @param {number} bookingId
 * @param {import("../models/models.js").StaffCancellationRequestDTO} cancellation
 * @returns {Promise<import("../models/models.js").StaffCancellationResultDTO>}
 */
function cancelStaffBooking(bookingId, cancellation) {
  return request(`/staff/bookings/${bookingId}`, {
    method: "DELETE",
    body: JSON.stringify(cancellation),
  });
}

/**
 * @param {import("../models/models.js").JoinWaitingListRequestDTO} details
 * @returns {Promise<import("../models/models.js").WaitingListRequestDTO>}
 */
async function joinWaitingList(details) {
  const { request: entry } = await request("/waiting-list-requests", {
    method: "POST",
    body: JSON.stringify(details),
  });
  return entry;
}

const BookingAPI = {
  joinWaitingList,
  cancelStaffBooking,
  getMealSlots,
  getAvailability,
  createBooking,
  updateBooking,
  searchHikers,
  createHiker,
  resendInitialPasswordEmail,
  createStaffBooking,
  updateStaffBooking,
  resendReservationUpdateEmail,
  listStaffReservations,
  getStaffReservation,
};

export { BookingApiError };
export default BookingAPI;
