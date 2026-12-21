import StaffNotificationResultModal from "../capacity/StaffNotificationResultModal.jsx";

/**
 * @param {{
 *   result: import("../../models/models.js").StaffMenuSaveResultDTO,
 *   slot?: import("../../models/models.js").MealSlotDTO,
 *   onClose: () => void,
 * }} props
 */
export default function MenuSaveFeedbackModal({ result, slot, onClose }) {
  const { menuEvent, emailOutcomes, notificationRecipients = [] } = result;
  const titles = {
    published: "Menu published",
    updated: "Menu updated",
    unchanged: "No changes to save",
  };

  return (
    <StaffNotificationResultModal
      title={titles[menuEvent]}
      slot={slot}
      status="confirmed"
      fullWidthAction={menuEvent === "published" || menuEvent === "updated"}
      onClose={onClose}
      unchanged={menuEvent === "unchanged"}
      message={menuEvent === "unchanged" ? "The menu is unchanged. No emails were sent." : undefined}
      rows={[
        { label: "Accepted by the email provider", count: emailOutcomes.accepted },
        {
          label: "Failed to send",
          count: emailOutcomes.failed,
          ids: notificationRecipients.filter(({ outcome }) => outcome === "failed").map(({ bookingId }) => bookingId),
          outcome: "failed",
          linkLabel: "View reservations with failed notifications",
        },
        {
          label: "Skipped because no email address was available",
          count: emailOutcomes.missingAddresses,
          ids: notificationRecipients.filter(({ outcome }) => outcome === "skipped").map(({ bookingId }) => bookingId),
          outcome: "skipped",
          linkLabel: "View reservations without email",
        },
      ]}
    />
  );
}
