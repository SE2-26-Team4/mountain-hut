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
 * @property {string | null} [tableName]
 */

/**
 * Complete staff update. Allergy flags are included in dietaryRequirements
 * as a JSON list of { description, hasAllergies } entries.
 *
 * @typedef {Object} UpdateStaffBookingDetailsDTO
 * @property {number} partySize
 * @property {string} dietaryRequirements
 * @property {BookingTableAllocationDTO[]} [allocations]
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
 * @typedef {"accepted" | "skipped" | "failed"} ReservationEditEmailOutcome
 */

/**
 * @typedef {Object} StaffReservationUpdateResultDTO
 * @property {BookingDTO} booking
 * @property {boolean} emailSent
 * @property {string | null} emailRecipient
 * @property {ReservationEditEmailOutcome} emailOutcome
 */

/**
 * @typedef {Object} MealSlotClosurePreviewBookingDTO
 * @property {string} reference
 * @property {string} hikerName
 * @property {number} partySize
 * @property {string | null} email
 * @property {string | null} phone
 */

/**
 * @typedef {Object} MealSlotClosurePreviewResponseDTO
 * @property {number} slotId
 * @property {string} bookingDate
 * @property {MealSlotClosurePreviewBookingDTO[]} bookings
 */

/**
 * @typedef {Object} CloseMealSlotResponseDTO
 * @property {MealSlotDTO} mealSlot
 * @property {number} cancellationCount
 * @property {{ bookingId: number, emailRecipient: string | null,
 *   emailOutcome: "accepted" | "failed" | "skipped" }[]} emailOutcomes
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
 *   heldSeats?: number,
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
 * @typedef {Object} SaveMealSlotMenuRequestDTO
 * @property {string} content - Free text with basic formatting; replaces the slot's menu.
 */

/**
 * @typedef {Object} MenuEditorDetailsDTO
 * @property {"Set menu" | "À la carte"} type
 * @property {string} notes
 * @property {Array<{
 *   id: string,
 *   name: string,
 *   ingredients: string,
 *   allergens: string[],
 *   imageId: string
 * }>} dishes
 */

/**
 * Menu saved for one meal slot. The content is free text with basic formatting.
 *
 * @typedef {Object} MealSlotMenuDTO
 * @property {number} id
 * @property {number} slotId
 * @property {string} content
 * @property {string} updatedAt - Last save as an ISO timestamp.
 * @property {MenuEditorDetailsDTO} [details] - Structured fields returned by the staff API.
 */

/**
 * @typedef {Object} MenuReservationImpactDTO
 * @property {number} confirmedReservations
 * @property {number} reservationsWithEmail
 */

/**
 * @typedef {Object} StaffMenuResponseDTO
 * @property {MealSlotMenuDTO | null} menu
 * @property {MenuReservationImpactDTO} impact
 */

/**
 * @typedef {Object} StaffMenuSaveResultDTO
 * @property {MealSlotMenuDTO} menu
 * @property {boolean} menuChanged
 * @property {"published" | "updated" | "unchanged"} menuEvent
 * @property {{ accepted: number, failed: number, missingAddresses: number }} emailOutcomes
 * @property {{
 *   bookingId: number,
 *   hikerName: string,
 *   hikerPhone: string | null,
 *   outcome: "accepted" | "failed" | "skipped"
 * }[]} [notificationRecipients]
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
 *     phone: string | null,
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
 *   hiker: StaffHikerInputDTO,
 *   confirmationEmail?: string
 * }} CreateStaffBookingRequestDTO
 */

/**
 * Hiker created by staff. The initial password is never returned; it is sent
 * by email.
 *
 * @typedef {Object} StaffHikerRegistrationDTO
 * @property {HikerDTO} hiker
 * @property {boolean} passwordSent
 */

/**
 * @typedef {StaffHikerRegistrationDTO & {
 *   booking: BookingDTO,
 *   emailSent: boolean,
 *   emailRecipient: string | null
 * }} StaffBookingResultDTO
 */

/**
 * @typedef {Pick<BookingDTO, 'id' | 'hikerId' | 'bookingDate' | 'slotId' | 'partySize' | 'status'> & {
 *   slotName: string,
 *   slotStartTime: string,
 *   slotEndTime: string,
 *   hikerName: string,
 *   hikerEmail: string | null,
 *   hikerPhone?: string | null,
 *   isTemporaryHiker: boolean,
 * }} StaffReservationDTO
 */

/**
 * @typedef {StaffReservationDTO & {
 *   dietaryRequirements: string | null,
 *   specialRequests: string | null,
 *   allocations: { tableId: number, tableName: string, seatsReserved: number }[],
 * }} StaffReservationDetailsDTO
 */

/**
 * @typedef {{ requestedBy: "hiker" | "mountain_hut" }} StaffCancellationRequestDTO
 */

/**
 * @typedef {Object} StaffCancellationResultDTO
 * @property {BookingDTO} booking
 * @property {boolean} emailSent
 * @property {string | null} emailRecipient
 * @property {"accepted" | "failed" | "skipped"} emailOutcome
 */

/**
 * @typedef {{
 *   bookingDate: string,
 *   slotId: number,
 *   partySize: number,
 *   dietaryRequirements?: string,
 *   specialRequests?: string,
 * }} JoinWaitingListRequestDTO
 */

/**
 * @typedef {{
 *   id: number,
 *   bookingDate: string,
 *   slotId: number,
 *   slotName: string,
 *   slotStartTime: string,
 *   slotEndTime: string,
 *   partySize: number,
 *   dietaryRequirements: string,
 *   specialRequests: string,
 *   status: "waiting" | "offered" | "accepted" | "expired" | "cancelled",
 *   offer: {
 *     acceptanceDeadline: string,
 *     allocations: {tableId: number, tableName: string, seatsReserved: number}[],
 *   } | null,
 * }} WaitingListRequestDTO
 */

/** @typedef {{ booking: BookingDTO, emailSent: boolean }} WaitingListAcceptanceDTO */

export {};
