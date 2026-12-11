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

  const titles = {
    published: "Menu published",
    updated: "Menu updated",
    unchanged: "No changes to save",
  };

  return (
    <Modal show centered scrollable aria-labelledby={titleId} onHide={onClose}>
      <Modal.Body className="text-center p-4">
        <SuccessCheck />

        <h2 id={titleId} className="h4 mt-3">
          {titles[menuEvent]}
        </h2>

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
              <div className="d-flex justify-content-between gap-3 py-1">
                <dt className="fw-normal">Accepted by the email provider</dt>
                <dd className="mb-0">{emailOutcomes.accepted}</dd>
              </div>
              <div className="d-flex justify-content-between gap-3 py-1">
                <dt className="fw-normal">Failed to send</dt>
                <dd className="mb-0">{emailOutcomes.failed}</dd>
              </div>
              <div className="d-flex justify-content-between gap-3 py-1">
                <dt className="fw-normal">
                  Skipped because no email address was available
                </dt>
                <dd className="mb-0">{emailOutcomes.missingAddresses}</dd>
              </div>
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
