import { useId, useState } from "react";
import { Button, Form, Overlay, Tooltip } from "react-bootstrap";

import { MAX_SPECIAL_REQUEST_LENGTH } from "../../utils/booking-requirements.js";

// [REQUIREMENT] MH-05: A booking can include multiple dietary requirements, each with a description and an allergy flag.
/**
 * Collects dietary requirements, allergy flags, and special requests (MH-05).
 *
 * @param {{
 *   requests: import("../../utils/booking-requirements.js").BookingRequests,
 *   onChange: (requests: import("../../utils/booking-requirements.js").BookingRequests) => void,
 *   partySize: number,
 *   staff?: boolean,
 *   disabled?: boolean,
 *   specialRequestsReadOnly?: boolean,
 *   dietaryError?: string,
 *   dietaryErrorId?: string,
 * }} props
 */
export default function BookingRequestFields({
  requests,
  onChange,
  partySize,
  staff = false,
  disabled = false,
  specialRequestsReadOnly = false,
  dietaryError = "",
  dietaryErrorId,
}) {
  const id = useId();
  const [visitedDescriptions, setVisitedDescriptions] = useState(
    /** @type {number[]} */ ([]),
  );
  const { dietaryRequirements, special } = requests;

  const [addButton, setAddButton] = useState(
    /** @type {HTMLButtonElement | null} */ (null),
  );
  const [showAddNotice, setShowAddNotice] = useState(false);
  const addNoticeId = `${id}-add-dietary-notice`;
  const atDietaryLimit = dietaryRequirements.length >= partySize;
  const showAddTooltip = showAddNotice && atDietaryLimit && !disabled;

  /**
   * @param {number} index
   * @param {Partial<import("../../utils/booking-requirements.js").DietaryRequirement>} changes
   */
  function updateRequirement(index, changes) {
    onChange({
      ...requests,
      dietaryRequirements: dietaryRequirements.map((entry, position) =>
        position === index ? { ...entry, ...changes } : entry,
      ),
    });
  }

  /** @param {"yes" | "no"} answer */
  function selectDietaryAnswer(answer) {
    onChange(
      answer === "yes"
        ? {
            ...requests,
            dietaryAnswer: "yes",
            dietaryRequirements: dietaryRequirements.length
              ? dietaryRequirements
              : [{ description: "", hasAllergies: false }],
          }
        : { ...requests, dietaryAnswer: "no" },
    );
  }

  /**
   * @param {"yes" | "no"} answer
   * @param {string} label
   */
  function renderDietaryAnswer(answer, label) {
    return (
      <Form.Check
        type="radio"
        id={`${id}-dietary-${answer}`}
        name={`${id}-dietary-answer`}
        value={answer}
        label={label}
        checked={requests.dietaryAnswer === answer}
        required
        onChange={() => selectDietaryAnswer(answer)}
      />
    );
  }

  return (
    <div className="d-grid gap-3">
      <fieldset className="d-grid gap-3" disabled={disabled}>
        <legend className="h6 fw-normal mb-0">Any dietary requirements?</legend>

        <div className="d-flex flex-wrap gap-3">
          {renderDietaryAnswer("yes", "Yes")}
          {renderDietaryAnswer("no", "No")}
        </div>
        {requests.dietaryAnswer === "yes" && (
          <>
            <Form.Text>
              {partySize === 1
                ? "Complete the dietary requirement below."
                : `Complete at least one dietary requirement. You can add up to ${partySize} entries, one per guest.`}
            </Form.Text>

            {dietaryRequirements.length > partySize && (
              <p className="text-danger small mb-0" role="alert">
                Remove the extra entries to match the number of guests.
              </p>
            )}

            {dietaryRequirements.map((requirement, index) => {
              const descriptionId = `${id}-dietary-${index}`;
              const titleId = `${descriptionId}-title`;
              const errorId = `${descriptionId}-error`;
              const missingDescription =
                !requirement.description.trim() &&
                (requirement.hasAllergies ||
                  visitedDescriptions.includes(index));

              return (
                <fieldset
                  key={index}
                  aria-labelledby={titleId}
                  className="border rounded-3 p-3 d-grid gap-2"
                >
                  <div id={titleId} className="h6 mb-0">
                    Guest {index + 1}
                  </div>

                  <Form.Group controlId={descriptionId}>
                    <Form.Label>Description</Form.Label>
                    <Form.Control
                      as="textarea"
                      rows={2}
                      maxLength={MAX_SPECIAL_REQUEST_LENGTH}
                      value={requirement.description}
                      placeholder="E.g. Vegetarian meal"
                      isInvalid={missingDescription}
                      onBlur={() =>
                        setVisitedDescriptions((visited) =>
                          visited.includes(index)
                            ? visited
                            : [...visited, index],
                        )
                      }
                      aria-describedby={
                        missingDescription ? errorId : undefined
                      }
                      onChange={(event) =>
                        updateRequirement(index, {
                          description: event.target.value,
                        })
                      }
                    />
                    {requirement.description.length >=
                      MAX_SPECIAL_REQUEST_LENGTH && (
                      <Form.Text className="text-danger">
                        This description has reached the 1,000-character limit.
                      </Form.Text>
                    )}
                    {missingDescription && (
                      <Form.Control.Feedback
                        id={errorId}
                        type="invalid"
                        className="d-block"
                      >
                        {requirement.hasAllergies
                          ? "Describe the food allergy before confirming the booking."
                          : "Enter a description or remove this dietary requirement."}
                      </Form.Control.Feedback>
                    )}
                  </Form.Group>

                  <Form.Check
                    id={`${id}-allergy-${index}`}
                    type="checkbox"
                    label="This requirement involves a food allergy"
                    checked={requirement.hasAllergies}
                    onChange={(event) =>
                      updateRequirement(index, {
                        hasAllergies: event.target.checked,
                      })
                    }
                  />

                  <div>
                    <Button
                      type="button"
                      variant="outline-danger"
                      size="sm"
                      aria-label={`Remove dietary requirement ${index + 1}`}
                      onClick={() => {
                        setVisitedDescriptions((visited) =>
                          visited
                            .filter((position) => position !== index)
                            .map((position) =>
                              position > index ? position - 1 : position,
                            ),
                        );

                        onChange({
                          ...requests,
                          dietaryRequirements: dietaryRequirements.filter(
                            (_, position) => position !== index,
                          ),
                        });
                      }}
                    >
                      Remove
                    </Button>
                  </div>
                </fieldset>
              );
            })}

            {dietaryError &&
              dietaryError !==
                "Complete the dietary requirements before saving." && (
                <p
                  id={dietaryErrorId}
                  className="small text-danger mb-0"
                  role="status"
                >
                  {dietaryError}
                </p>
              )}

            <div>
              <Button
                ref={setAddButton}
                type="button"
                variant="outline-secondary"
                className="booking-add-dietary-requirement"
                disabled={disabled}
                aria-disabled={atDietaryLimit || undefined}
                aria-describedby={showAddTooltip ? addNoticeId : undefined}
                onBlur={() => setShowAddNotice(false)}
                onClick={() => {
                  if (atDietaryLimit) {
                    setShowAddNotice(true);
                    return;
                  }

                  setShowAddNotice(false);
                  onChange({
                    ...requests,
                    dietaryRequirements: [
                      ...dietaryRequirements,
                      { description: "", hasAllergies: false },
                    ],
                  });
                }}
              >
                <i className="bi bi-plus-lg me-2" aria-hidden="true" />
                Add dietary requirement
              </Button>

              <Overlay
                target={addButton}
                show={showAddTooltip}
                placement="top"
                rootClose
                onHide={() => setShowAddNotice(false)}
              >
                <Tooltip id={addNoticeId}>
                  {partySize > 0
                    ? "You can add one dietary requirement per guest."
                    : "Enter the number of guests first."}
                </Tooltip>
              </Overlay>
            </div>
          </>
        )}
      </fieldset>

      <Form.Group controlId={`${id}-special`}>
        <Form.Label>Special requests (optional)</Form.Label>
        <Form.Control
          as="textarea"
          rows={2}
          maxLength={MAX_SPECIAL_REQUEST_LENGTH}
          value={special}
          disabled={disabled}
          readOnly={specialRequestsReadOnly}
          className={
            specialRequestsReadOnly ? "mh-special-requests-readonly" : undefined
          }
          aria-describedby={
            specialRequestsReadOnly ? undefined : `${id}-special-help`
          }
          placeholder={
            partySize === 1
              ? staff
                ? "E.g. The hiker may arrive about 20 minutes late."
                : "E.g. I may arrive about 20 minutes late."
              : staff
                ? "E.g. The group may arrive about 20 minutes late."
                : "E.g. We may arrive about 20 minutes late."
          }
          onChange={(event) =>
            onChange({ ...requests, special: event.target.value })
          }
        />
        {!specialRequestsReadOnly && (
          <Form.Text
            id={`${id}-special-help`}
            className={
              special.length >= MAX_SPECIAL_REQUEST_LENGTH
                ? "text-danger"
                : undefined
            }
          >
            {special.length >= MAX_SPECIAL_REQUEST_LENGTH
              ? "Special requests have reached the 1,000-character limit."
              : "Let us know if there’s anything else we should know about your booking."}
          </Form.Text>
        )}
      </Form.Group>
    </div>
  );
}
