/**
 * @typedef {Object} CreateBookingRequestDTO
 * @property {string} bookingDate - Booking date in YYYY-MM-DD format.
 * @property {number} slotId
 * @property {number} partySize - Positive integer.
 * @property {string} [specialRequests] - Optional requests, max 1000 characters.
 * @property {string} [dietaryRequirements] - Optional dietary requirements, max 1000 characters.
 */

/**
 * @typedef {Object} BookingTableAllocationDTO
 * @property {number} tableId
 * @property {number} seatsReserved - Positive integer.
 */

/**
 * @typedef {Object} BookingDTO
 * @property {number} id
 * @property {number} hikerId
 * @property {string} bookingDate - Booking date in YYYY-MM-DD format.
 * @property {number} slotId
 * @property {number} partySize
 * @property {string} [specialRequests] - Optional requests, max 1000 characters.
 * @property {string} [dietaryRequirements] - Optional dietary requirements, max 1000 characters.
 * @property {'confirmed' | 'cancelled'} status
 * @property {BookingTableAllocationDTO[]} allocations
 * @property {string} [slotName]
 * @property {string} [slotStartTime]
 * @property {string} [slotEndTime]
 * @property {string} [editClosesAt] - Edit deadline as an ISO timestamp.
 */

/**
 * @typedef {Object} MealSlotDTO
 * @property {number} id
 * @property {string} slotDate - Calendar date in YYYY-MM-DD format.
 * @property {string} [bookingClosesAt] - Booking deadline supplied by the public slot listing.
 * @property {string} name
 * @property {string} startTime - Time in HH:mm format.
 * @property {string} endTime - Time in HH:mm format.
 * @property {boolean} isActive
 * @property {string} [closedAt] - ISO timestamp recorded by the close-slot action.
 */

/**
 * @typedef {Object} MealSlotClosurePreviewBookingDTO
 * @property {string} reference - Human-readable booking reference, for example "#42".
 * @property {string} hikerName
 * @property {number} partySize
 * @property {string | null} email
 * @property {string | null} phone
 */

/**
 * @typedef {Object} MealSlotClosurePreviewResponseDTO
 * @property {number} slotId
 * @property {string} bookingDate - Resolved from the saved meal slot.
 * @property {MealSlotClosurePreviewBookingDTO[]} bookings
 */

/**
 * @typedef {Object} CloseMealSlotResponseDTO
 * @property {MealSlotDTO} mealSlot
 * @property {number} cancellationCount
 * @property {{ bookingId: number, emailRecipient: string | null,
 *   emailOutcome: 'accepted' | 'failed' | 'skipped' }[]} emailOutcomes
 */

/**
 * @typedef {Object} DiningTableDTO
 * @property {number} id
 * @property {string} name
 * @property {number} seatCount - Positive integer.
 * @property {boolean} isActive
 */

/**
 * @typedef {Object} MealSlotInputDTO
 * @property {string} slotDate - Calendar date in YYYY-MM-DD format.
 * @property {string} name
 * @property {string} startTime - Time in HH:mm format.
 * @property {string} endTime - Time in HH:mm format.
 * @property {boolean} [isActive] - Defaults to true on creation; required on update.
 */

/**
 * @typedef {Object} DiningTableInputDTO
 * @property {string} name
 * @property {number} seatCount - Positive integer.
 * @property {boolean} [isActive] - Defaults to true on creation; required on update.
 */

/**
 * @typedef {Object} UpdateMealSlotCapacityRequestDTO
 * @property {number[]} tableIds - Complete set of assigned tables; empty to clear assignments.
 */

/**
 * @typedef {Object} SaveMealSlotMenuRequestDTO
 * @property {string} content - Free text with basic formatting; replaces the slot's menu.
 */

/**
 * @typedef {Object} WeeklyScheduleCopyRequestDTO
 * @property {string} sourceWeekStart - First date included in the source week.
 * @property {string} destinationWeekStart - First date included in the destination week.
 */

/**
 * @typedef {MealSlotDTO & { tableIds: number[] }} CopiedMealSlotDTO
 */

/**
 * @typedef {Object} MealSlotCapacityDTO
 * @property {number} slotId
 * @property {string} slotName
 * @property {DiningTableDTO[]} tables
 * @property {number} totalSeatCapacity - Total seats across assigned active tables.
 */

/**
 * Reserved seats include confirmed bookings and pending waiting-list offers.
 *
 * @typedef {DiningTableDTO & {
 *   reservedSeats: number,
 *   availableSeats: number
 * }} DiningTableAvailabilityDTO
 */

/**
 * @typedef {Object} MealSlotAvailabilityDTO
 * @property {string} bookingDate - Booking date in YYYY-MM-DD format.
 * @property {string} bookingClosesAt - Booking deadline as an ISO timestamp.
 * @property {number} slotId
 * @property {string} slotName
 * @property {string} startTime - Time in HH:mm format.
 * @property {string} endTime - Time in HH:mm format.
 * @property {DiningTableAvailabilityDTO[]} tables
 * @property {number} totalAvailableSeats
 */

/**
 * Table occupancy details for a specific slot.
 * A table that is no longer assigned is listed while it still holds
 * confirmed allocations; it has no configured or remaining seats.
 * Held seats are kept for pending waiting-list offers, so they are neither
 * booked nor remaining.
 *
 * @typedef {DiningTableDTO & {
 *   isAssigned: boolean,
 *   configuredSeats: number,
 *   bookedSeats: number,
 *   heldSeats: number,
 *   remainingSeats: number
 * }} TableOccupancyDTO
 */

/**
 * @typedef {Object} MealSlotOccupancyDTO
 * @property {string} bookingDate - Booking date in YYYY-MM-DD format.
 * @property {number} slotId
 * @property {string} slotName
 * @property {TableOccupancyDTO[]} tables
 * @property {number} totalConfiguredSeats - Total seats across assigned active tables.
 * @property {number} totalBookedSeats - Total seats reserved in confirmed bookings.
 * @property {number} totalRemainingSeats - Sum of the tables' remaining seats.
 */

/**
 * Menu saved for one meal slot. The content is free text with basic formatting.
 *
 * @typedef {Object} MealSlotMenuDTO
 * @property {number} id
 * @property {number} slotId
 * @property {string} content
 * @property {string} updatedAt - Last save as an ISO timestamp.
 */

/**
 * Menu of an earlier slot that staff can copy into another slot.
 *
 * @typedef {MealSlotMenuDTO & {
 *   slotName: string,
 *   slotDate: string,
 *   startTime: string,
 *   endTime: string
 * }} PreviousMealSlotMenuDTO
 */

/**
 * Hiker profile as seen by staff. Temporary hikers can have an email address but cannot sign in.
 *
 * @typedef {Object} HikerDTO
 * @property {number} id
 * @property {string} fullName
 * @property {string | null} email
 * @property {string | null} phone
 * @property {string | null} notes
 * @property {string | null} emergencyContact
 * @property {boolean} isTemporary - True when the hiker cannot log in.
 * @property {boolean} mustChangePassword - True until the first password change.
 */

/**
 * Hiker selected or entered by staff for a booking.
 * - existing: a registered or temporary hiker found by searching;
 * - new: a full account that can log in with a generated password;
 * - temporary: name and optional phone, without web access.
 *
 * @typedef {(
 *   { type: 'existing', hikerId: number } |
 *   {
 *     type: 'new',
 *     fullName: string,
 *     email: string,
 *     phone?: string | null,
 *     notes?: string | null,
 *     emergencyContact?: string | null
 *   } |
 *   {
 *     type: 'temporary',
 *     fullName: string,
 *     phone?: string | null,
 *     email?: string | null
 *   }
 * )} StaffHikerInputDTO
 */

/**
 * @typedef {CreateBookingRequestDTO & {
 *   hiker: StaffHikerInputDTO
 * }} CreateStaffBookingRequestDTO
 */

/**
 * Complete set of editable staff reservation details. Dietary requirements
 * may be plain text or a JSON list of descriptions and allergy flags.
 *
 * @typedef {Object} UpdateStaffBookingDetailsDTO
 * @property {number} partySize - Positive integer.
 * @property {string} dietaryRequirements - Empty string clears the requirements.
 * @property {BookingTableAllocationDTO[]} [allocations] - Proposed table assignments.
 */

/**
 * Hiker created by staff. The initial password is sent by email only.
 *
 * @typedef {Object} StaffHikerRegistrationDTO
 * @property {HikerDTO} hiker
 * @property {boolean} [passwordSent]
 * @property {string} [initialPassword] - Internal value used only to send the email.
 */

/**
 * @typedef {StaffHikerRegistrationDTO & {
 *   booking: BookingDTO
 * }} StaffBookingDTO
 */

/**
 * Details a hiker enters to join the waiting list of a full meal slot.
 * They are the same as a booking request.
 *
 * @typedef {CreateBookingRequestDTO} JoinWaitingListRequestDTO
 */

/**
 * - waiting: in the queue, without seats;
 * - offered: seats are held until the acceptance deadline;
 * - accepted: replaced by a confirmed booking;
 * - expired: the offer was not accepted in time;
 * - cancelled: withdrawn by the hiker or closed when the meal started.
 *
 * @typedef {'waiting' | 'offered' | 'accepted' | 'expired' | 'cancelled'} WaitingListStatusDTO
 */

/**
 * Seats held at one table for a pending offer.
 *
 * @typedef {BookingTableAllocationDTO & { tableName: string }} WaitingListHeldTableDTO
 */

/**
 * Pending offer of a waiting-list request.
 *
 * @typedef {Object} WaitingListOfferDTO
 * @property {string} acceptanceDeadline - ISO timestamp: six hours after the offer, but no later than the meal start.
 * @property {WaitingListHeldTableDTO[]} allocations - Seats held until the deadline.
 */

/**
 * Waiting-list request as seen by its owner. Closed requests are kept,
 * so the hiker can see why an offer is no longer available.
 *
 * @typedef {Object} WaitingListRequestDTO
 * @property {number} id
 * @property {string} bookingDate - Booking date in YYYY-MM-DD format.
 * @property {number} slotId
 * @property {string} slotName
 * @property {string} slotStartTime - Time in HH:mm format.
 * @property {string} slotEndTime - Time in HH:mm format.
 * @property {number} partySize
 * @property {string} dietaryRequirements
 * @property {string} specialRequests
 * @property {WaitingListStatusDTO} status
 * @property {WaitingListOfferDTO | null} offer - Set only while the status is 'offered'.
 */

/**
 * Result of accepting an offer.
 *
 * @typedef {Object} WaitingListOfferAcceptanceDTO
 * @property {BookingDTO} booking - Confirmed booking that replaces the offer.
 * @property {boolean} emailSent - True when the confirmation email was accepted for delivery.
 */

export {};
