import { expect, it } from "vitest";

import {
  FOOD_ALLERGY_REQUEST,
  MAX_SPECIAL_REQUEST_LENGTH,
  buildSpecialRequests,
  emptyBookingRequests,
  formatBookingRequests,
  readBookingRequests,
} from "../../src/utils/booking-requirements.js";

it("keeps the legacy allergy marker within the request length limit", () => {
  const note = "a".repeat(MAX_SPECIAL_REQUEST_LENGTH);
  const availableLength =
    MAX_SPECIAL_REQUEST_LENGTH - FOOD_ALLERGY_REQUEST.length - 1;

  expect(buildSpecialRequests("  Late arrival  ", false)).toBe("Late arrival");
  expect(buildSpecialRequests("   ", true)).toBe(FOOD_ALLERGY_REQUEST);

  const encoded = buildSpecialRequests(note, true);
  expect(encoded).toHaveLength(MAX_SPECIAL_REQUEST_LENGTH);
  expect(readBookingRequests(encoded)).toEqual({
    dietaryAnswer: "yes",
    dietaryRequirements: [
      { description: note.slice(0, availableLength), hasAllergies: true },
    ],
    special: "",
  });
});

it("preserves both headings when reading the combined legacy format", () => {
  const formatted = formatBookingRequests({
    dietaryAnswer: "yes",
    dietaryRequirements: [{ description: "Peanuts", hasAllergies: true }],
    special: " Late arrival ",
  });

  expect(formatted).toBe(
    'Dietary requirements:\n[{"description":"Peanuts","hasAllergies":true}]\n\nSpecial requests:\nLate arrival',
  );
  expect(
    readBookingRequests(
      "Dietary requirements:\nNo dairy\n\nSpecial requests:\nLate arrival",
    ),
  ).toEqual({
    dietaryAnswer: "yes",
    dietaryRequirements: [{ description: "No dairy", hasAllergies: false }],
    special: "Late arrival",
  });
  expect(formatBookingRequests(emptyBookingRequests())).toBe("");
  expect(
    formatBookingRequests({ ...emptyBookingRequests(), special: "Late" }),
  ).toBe("Special requests:\nLate");
});

it.each([
  '{"description":"No dairy"}',
  "[null]",
  '[{"description":"No dairy"}]',
])(
  "preserves the original dietary text when saved JSON has an unexpected shape",
  (stored) => {
    expect(readBookingRequests("Late arrival", stored)).toEqual({
      dietaryAnswer: "yes",
      dietaryRequirements: [{ description: stored, hasAllergies: false }],
      special: "Late arrival",
    });
  },
);
