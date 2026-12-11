import { useId } from "react";
import { Modal } from "react-bootstrap";

import SuccessCheck from "../common/SuccessCheck.jsx";

/**
 * @param {{
 *   result: import("../../models/models.js").StaffMenuSaveResultDTO,
 *   onClose: () => void,
 * }} props
 */
export default function MenuSaveFeedbackModal({ result, onClose }) {
  const titleId = useId();
  const { menuEvent, emailOutcomes } = result;
  const hasNotificationDetails =
    menuEvent !== "unchanged" && Boolean(result.notificationRecipients?.length);
  const notificationResults = [
    {
      outcome: "accepted",
      label: "Accepted by the email provider",
      count: emailOutcomes.accepted,
    },
    { outcome: "failed", label: "Failed to send", count: emailOutcomes.failed },
    {
      outcome: "skipped",
      label: "Skipped because no email address was available",
      count: emailOutcomes.missingAddresses,
    },
  ];

  const titles = {
    published: "Menu published",
    updated: "Menu updated",
    unchanged: "No changes to save",
  };

  return (
    <Modal show centered scrollable aria-labelledby={titleId} onHide={onClose}>
      <Modal.Header
        className={`justify-content-center text-center p-4${
          hasNotificationDetails ? "" : " border-bottom-0"
        }`}
      >
        <div>
          <SuccessCheck />

          <h2 id={titleId} className="h4 mt-3 mb-0">
            {titles[menuEvent]}
          </h2>
        </div>
      </Modal.Header>

      <Modal.Body className="text-center p-4">
        {menuEvent === "unchanged" ? (
          <p className="text-body-secondary mb-0">
            The menu is unchanged. No emails were sent.
          </p>
        ) : (
          <>
            <p className="text-body-secondary mb-3">
              The menu has been saved. Here are the notification results.
            </p>

            <dl className="text-start border rounded p-3 mb-0">
              {notificationResults.map(({ outcome, label, count }) => {
                const recipients = (result.notificationRecipients ?? []).filter(
                  (recipient) => recipient.outcome === outcome,
                );

                return (
                  <div key={outcome} className="py-1">
                    <div className="d-flex justify-content-between gap-3">
                      <dt className="fw-normal">{label}</dt>
                      <dd className="mb-0">{count}</dd>
                    </div>

                    {recipients.length > 0 && (
                      <details className="mt-1 mb-2">
                        <summary className="link-primary">
                          View {outcome} reservations ({recipients.length})
                        </summary>

                        <div
                          className="mh-menu-notification-list border rounded mt-2"
                          role="region"
                          aria-label={`${label} — reservation details`}
                          tabIndex={0}
                        >
                          <ul className="list-unstyled mb-0 p-2">
                            {recipients.map(
                              ({ bookingId, hikerName, hikerPhone }) => {
                                const phone = hikerPhone?.trim();
                                const dialNumber = phone?.replace(
                                  /[^\d+]/g,
                                  "",
                                );

                                return (
                                  <li key={bookingId} className="py-1">
                                    <strong>{hikerName}</strong> · #{bookingId}
                                    {phone &&
                                      dialNumber &&
                                      /^\+?\d+$/.test(dialNumber) && (
                                        <>
                                          {" · "}
                                          <a
                                            className="link-primary"
                                            href={`tel:${dialNumber}`}
                                          >
                                            {phone}
                                          </a>
                                        </>
                                      )}
                                  </li>
                                );
                              },
                            )}
                          </ul>
                        </div>
                      </details>
                    )}
                  </div>
                );
              })}
            </dl>
          </>
        )}
      </Modal.Body>

      <Modal.Footer>
        <button type="button" className="cap-primary w-100" onClick={onClose}>
          Done
        </button>
      </Modal.Footer>
    </Modal>
  );
}
