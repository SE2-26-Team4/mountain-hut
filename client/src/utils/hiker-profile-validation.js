import { readEmergencyContact } from "./emergency-contact.js";

/**
 * @typedef {{
 *   firstName: string,
 *   lastName: string,
 *   email: string,
 *   phone: string,
 *   contactName: string,
 *   contactPhone: string,
 *   notes: string,
 * }} HikerProfile
 */

/**
 * @typedef {{
 *   firstNameRequired: string,
 *   lastNameRequired: string,
 *   fullNameTooLong: string,
 *   emailRequired: string,
 *   emailInvalid: string,
 *   phoneRequired: string,
 *   phoneInvalid: string,
 * }} HikerProfileValidationMessages
 */

/**
 * Validates fields shared by public sign-up and staff hiker registration.
 *
 * @param {HikerProfile} profile
 * @param {HikerProfileValidationMessages} messages
 * @returns {Partial<Record<keyof HikerProfile | "contactName" | "contactPhone", string>>}
 */
export function validateHikerProfile(profile, messages) {
  /** @type {Partial<Record<keyof HikerProfile | "contactName" | "contactPhone", string>>} */
  const errors = {};
  const firstName = profile.firstName.trim();
  const lastName = profile.lastName.trim();
  const email = profile.email.trim();
  const phone = profile.phone.trim();
  const atIndex = email.indexOf("@");
  const lastDotIndex = email.lastIndexOf(".");

  if (!firstName) errors.firstName = messages.firstNameRequired;
  if (!lastName) errors.lastName = messages.lastNameRequired;

  if (firstName && lastName && `${firstName} ${lastName}`.length > 100) {
    errors.lastName = messages.fullNameTooLong;
  }

  if (!email) {
    errors.email = messages.emailRequired;
  } else if (
    email.length > 254 ||
    /\s/.test(email) ||
    atIndex <= 0 ||
    email.indexOf("@", atIndex + 1) !== -1 ||
    lastDotIndex <= atIndex + 1 ||
    lastDotIndex === email.length - 1
  ) {
    errors.email = messages.emailInvalid;
  }

  const normalizedPhone = phone.replace(/[\s().-]/g, "");
  if (!phone) {
    errors.phone = messages.phoneRequired;
  } else if (
    phone.length > 30 ||
    !/^\+?\d{6,15}$/.test(normalizedPhone)
  ) {
    errors.phone = messages.phoneInvalid;
  }

  if (profile.notes.trim().length > 500) {
    errors.notes = "Use 500 characters or fewer.";
  }

  return Object.assign(errors, readEmergencyContact(profile).errors);
}
