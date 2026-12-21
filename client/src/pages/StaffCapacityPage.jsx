import { useEffect, useState } from "react";
import { Col, Modal, Row, Spinner } from "react-bootstrap";
import { Navigate, useNavigate } from "react-router-dom";

import { isAccessDenied } from "../API/api-request.js";
import MenuAPI, { getDemoMenuImages } from "../API/menu-api.js";
import AssignTablesModal from "../components/capacity/AssignTablesModal.jsx";
import CapacityFormModal from "../components/capacity/CapacityFormModal.jsx";
import CloseMealSlotModal from "../components/capacity/CloseMealSlotModal.jsx";
import CopyWeekModal from "../components/capacity/CopyWeekModal.jsx";
import ScheduleCopyActions from "../components/capacity/ScheduleCopyActions.jsx";
import StaffDateSelector from "../components/capacity/StaffDateSelector.jsx";
import StaffNotificationResultModal from "../components/capacity/StaffNotificationResultModal.jsx";
import StaffSidebar from "../components/capacity/StaffSidebar.jsx";
import StaffTablesPanel from "../components/capacity/StaffTablesPanel.jsx";
import StaffTimeSlotsPanel from "../components/capacity/StaffTimeSlotsPanel.jsx";
import Alert from "../components/common/AutoDismissAlert.jsx";
import MenuDetails from "../components/menu/MenuDetails.jsx";
import MenuEditorModal from "../components/menu/MenuEditorModal.jsx";
import MenuMarkdown from "../components/menu/MenuMarkdown.jsx";
import MenuReservationWarningModal from "../components/menu/MenuReservationWarningModal.jsx";
import MenuSaveFeedbackModal from "../components/menu/MenuSaveFeedbackModal.jsx";
import { useAuth } from "../contexts/auth-context.js";
import useStaffCapacity from "../hooks/useStaffCapacity.js";
import useStaffMenus from "../hooks/useStaffMenus.js";
import { formatBookingDate } from "../utils/format-booking-date.js";
import { formatMealTimeRange } from "../utils/format-meal-slot.js";
import { canEditMenu } from "../utils/meal-slot-menu.js";
import { formatPublicMenu } from "../utils/menu-draft.js";

/**
 * @typedef {import('../API/session-api.js').SessionUser} SessionUser
 */

function StaffCapacityPage() {
  const { user, isLoading, handleLogout, handleSessionExpired } = useAuth();
  const navigate = useNavigate();

  const handleSignOut = async () => {
    await handleLogout();
    await navigate("/", { replace: true });
  };

  if (isLoading) {
    return <main role="status">Loading Mountain Hut…</main>;
  }

  if (!user) {
    return <Navigate to="/staff/login" replace />;
  }

  if (user.role !== "employee" && user.role !== "warden") {
    return <Navigate to="/" replace />;
  }

  return (
    <StaffCapacityContent
      user={user}
      onLogout={handleSignOut}
      onSessionExpired={handleSessionExpired}
    />
  );
}

/**
 * @param {Object} props
 * @param {SessionUser} props.user
 * @param {() => Promise<void>} props.onLogout
 * @param {() => void} props.onSessionExpired
 */
function StaffCapacityContent({ user, onLogout, onSessionExpired }) {
  const staff = useStaffCapacity();

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [menuSlot, setMenuSlot] = useState(
    /** @type {import("../API/capacity-api.js").ConfiguredMealSlot | null} */ (
      null
    ),
  );
  const [menuStatusBySlot, setMenuStatusBySlot] = useState(
    () => new Map(/** @type {[number, boolean][]} */ ([])),
  );
  const [menuFeedback, setMenuFeedback] = useState("");
  const [slotToClose, setSlotToClose] = useState(
    /** @type {import("../API/capacity-api.js").ConfiguredMealSlot | null} */ (
      null
    ),
  );
  const [closureError, setClosureError] = useState("");
  const [closureResult, setClosureResult] = useState(
    /** @type {import("../models/models.js").CloseMealSlotResponseDTO | null} */ (
      null
    ),
  );

  async function confirmSlotClosure() {
    if (!slotToClose) return;

    setClosureError("");
    try {
      const result = await staff.closeMealSlot(slotToClose.id);
      if (!result) return;

      setClosureResult(result);
      setSlotToClose(null);
    } catch (error) {
      // Staff sign in again instead of retrying a closure the server refuses.
      if (isAccessDenied(error)) {
        onSessionExpired();
        return;
      }

      setClosureError(
        error instanceof Error
          ? error.message
          : "Could not close the meal slot.",
      );
    }
  }

  const [menuSaveResult, setMenuSaveResult] = useState(
    /** @type {{ result: import("../models/models.js").StaffMenuSaveResultDTO,
     *   slot: import("../models/models.js").MealSlotDTO } | null} */ (null),
  );

  return (
    <Row
      className={`g-0 cap-app ${
        sidebarCollapsed ? "cap-sidebar-collapsed" : ""
      }`}
    >
      <Col id="staff-sidebar" xs={12} className="cap-sidebar-column">
        <StaffSidebar user={user} onLogout={onLogout} />
      </Col>

      <Col as="main" className="cap-main" aria-label="Dining capacity">
        <div className="cap-navigation-toolbar">
          <button
            type="button"
            className="cap-sidebar-toggle"
            onClick={() => setSidebarCollapsed((collapsed) => !collapsed)}
            aria-label={
              sidebarCollapsed ? "Open navigation" : "Close navigation"
            }
            aria-expanded={!sidebarCollapsed}
            aria-controls="staff-sidebar"
          >
            <i
              className={`bi ${
                sidebarCollapsed ? "bi-layout-sidebar" : "bi-chevron-left"
              }`}
              aria-hidden="true"
            />
          </button>
        </div>

        <div className="cap-content">
          <div className="cap-schedule-toolbar">
            <StaffDateSelector
              date={staff.selectedDate}
              onChange={staff.changeSelectedDate}
              disabled={staff.isLoading || staff.isSaving}
            />

            <ScheduleCopyActions onAddSchedule={staff.openCopyWeek} />
          </div>

          {staff.errorMessage &&
            !staff.isAssignmentModalOpen &&
            !staff.isTableModalOpen &&
            !staff.isSlotModalOpen && (
              <Alert variant="danger">{staff.errorMessage}</Alert>
            )}

          {closureResult && (
            <StaffNotificationResultModal
              title="Meal slot closed"
              fullWidthAction
              slot={closureResult.mealSlot}
              status="cancelled"
              message={`${closureResult.cancellationCount} ${
                closureResult.cancellationCount === 1
                  ? "reservation cancelled."
                  : "reservations cancelled."
              }`}
              onClose={() => setClosureResult(null)}
              rows={[
                {
                  label: "Accepted by the email provider",
                  count: closureResult.emailOutcomes.filter(
                    ({ emailOutcome }) => emailOutcome === "accepted",
                  ).length,
                },
                ...[
                  {
                    outcome: /** @type {const} */ ("failed"),
                    label: "Failed to send",
                    linkLabel: "View reservations with failed notifications",
                  },
                  {
                    outcome: /** @type {const} */ ("skipped"),
                    label: "Skipped because no email address was available",
                    linkLabel: "View reservations without email",
                  },
                ].map(({ outcome, label, linkLabel }) => {
                  const ids = closureResult.emailOutcomes
                    .filter(({ emailOutcome }) => emailOutcome === outcome)
                    .map(({ bookingId }) => bookingId);
                  return {
                    label,
                    count: ids.length,
                    ids,
                    linkLabel,
                    outcome: /** @type {"failed" | "skipped"} */ (outcome),
                  };
                }),
              ]}
            />
          )}

          {menuFeedback && <Alert variant="success">{menuFeedback}</Alert>}

          {staff.feedbackMessage && (
            <Alert variant="success">{staff.feedbackMessage}</Alert>
          )}

          {staff.isLoading ? (
            <div
              className="cap-loading d-flex align-items-center"
              role="status"
            >
              <Spinner animation="border" aria-hidden="true" />

              <span>Loading capacity configuration…</span>
            </div>
          ) : (
            <Row className="g-0 cap-columns">
              <Col xs={12} className="cap-tables-column">
                <StaffTablesPanel
                  tables={staff.diningTables}
                  onAdd={staff.openNewTableForm}
                />
              </Col>

              <Col xs={12} className="cap-slots-column">
                {staff.isLoadingOccupancy && (
                  <p className="small text-secondary mb-2" role="status">
                    Loading occupancy…
                  </p>
                )}

                {staff.occupancyError && (
                  <div className="alert alert-warning mb-3" role="alert">
                    Could not load occupancy. {staff.occupancyError}
                  </div>
                )}
                <StaffTimeSlotsPanel
                  slots={staff.visibleMealSlots}
                  onCloseSlot={
                    user.role === "warden"
                      ? (slot) => {
                          setClosureError("");
                          setClosureResult(null);
                          setSlotToClose(slot);
                        }
                      : undefined
                  }
                  tables={staff.diningTables}
                  occupancyBySlotId={staff.occupancyBySlotId}
                  isLoadingOccupancy={staff.isLoadingOccupancy}
                  onAdd={staff.openNewSlotForm}
                  onCopyWeek={staff.openCopyWeek}
                  onAssign={staff.openAssignmentModal}
                  onOpenMenu={(slot) => {
                    setMenuFeedback("");
                    setMenuSlot(slot);
                  }}
                  hasMenu={(slot) =>
                    menuStatusBySlot.get(slot.id) ?? Boolean(slot.hasMenu)
                  }
                />
              </Col>
            </Row>
          )}

          {slotToClose && (
            <CloseMealSlotModal
              key={slotToClose.id}
              slot={slotToClose}
              onHide={() => setSlotToClose(null)}
              onConfirm={confirmSlotClosure}
              isSubmitting={staff.isClosingSlot}
              error={closureError}
              onSessionExpired={onSessionExpired}
            />
          )}

          {menuSlot && (
            <LoadedMenuEditor
              key={menuSlot.id}
              slot={menuSlot}
              onHide={() => setMenuSlot(null)}
              onMenuChange={(hasMenu, saved) => {
                setMenuStatusBySlot((current) =>
                  new Map(current).set(menuSlot.id, hasMenu),
                );
                if (saved) {
                  setMenuSaveResult({ result: saved, slot: menuSlot });
                } else {
                  setMenuFeedback("Menu deleted successfully.");
                }
                setMenuSlot(null);
              }}
            />
          )}

          {menuSaveResult && (
            <MenuSaveFeedbackModal
              result={menuSaveResult.result}
              slot={menuSaveResult.slot}
              onClose={() => setMenuSaveResult(null)}
            />
          )}

          {staff.isCopyWeekOpen && (
            <CopyWeekModal
              date={staff.selectedDate}
              hasSlotsInWeek={staff.hasSlotsInWeek}
              saving={staff.isSaving}
              error={staff.copyWeekError}
              onClearError={staff.clearCopyWeekError}
              onHide={staff.closeCopyWeek}
              onCopy={staff.copyWeek}
              onCopyWeeks={(
                source,
                destinations,
                excludedWeeks,
                previewBookedWeeks,
              ) =>
                staff.copyWeek(source, destinations[0], {
                  destinations,
                  excludedWeeks,
                  previewBookedWeeks,
                })
              }
            />
          )}

          <AssignTablesModal
            show={staff.isAssignmentModalOpen}
            onHide={staff.closeAssignmentModal}
            slot={staff.selectedSlot}
            tables={staff.diningTables}
            selectedIds={staff.selectedTableIds}
            onToggle={staff.toggleTableAssignment}
            onToggleAll={staff.toggleAllTableAssignments}
            isSuggestedConfiguration={staff.isSuggestedConfiguration}
            previousConfigurationSlot={staff.previousConfigurationSlot}
            canOfferReuse={staff.canOfferReuse}
            reuseMatch={staff.reuseMatch}
            onReuseMatchChange={staff.setReuseMatch}
            reuseOrder={staff.reuseOrder}
            onReuseOrderChange={staff.setReuseOrder}
            reusableTableCount={staff.reusableTableCount}
            onReuseConfiguration={staff.reusePreviousConfiguration}
            onUndoReuse={staff.undoReuseConfiguration}
            onSave={staff.saveAssignments}
            allowAssignLater={staff.assignmentForNewSlot}
            saving={staff.isSaving}
            error={staff.errorMessage}
            capacity={staff.assignedCapacity}
            getUnavailableReason={staff.getTableUnavailableReason}
          />

          <CapacityFormModal
            kind="table"
            show={staff.isTableModalOpen}
            onHide={staff.closeTableModal}
            form={staff.tableForm}
            onChange={staff.updateTableField}
            onSubmit={staff.handleTableSubmit}
            editing={staff.editingTableId !== null}
            saving={staff.isSaving}
            error={staff.errorMessage}
          />

          <CapacityFormModal
            kind="slot"
            show={staff.isSlotModalOpen}
            onHide={staff.closeSlotModal}
            form={staff.slotForm}
            onChange={staff.updateSlotField}
            onSubmit={staff.handleSlotSubmit}
            editing={staff.editingSlotId !== null}
            saving={staff.isSaving}
            error={staff.errorMessage}
          />
        </div>
      </Col>
    </Row>
  );
}

/**
 * @param {{
 *   slot: import("../API/capacity-api.js").ConfiguredMealSlot,
 *   onHide: () => void,
 *   onMenuChange: (
 *     hasMenu: boolean,
 *     saved?: import("../models/models.js").StaffMenuSaveResultDTO
 *   ) => void,
 * }} props
 */
function LoadedMenuEditor({ slot, onHide, onMenuChange }) {
  const [hasConfirmedImpact, setHasConfirmedImpact] = useState(false);
  const {
    menu,
    impact,
    previousMenus,
    previousMenusError,
    isLoadingMenu,
    isLoadingPreviousMenus,
    loadError,
    saveMenu,
    deleteMenu,
    isSaving,
    saveError,
  } = useStaffMenus(slot.id);

  const isReadOnly = !canEditMenu(slot);
  const hasDemoPhotos = Boolean(
    menu?.details?.dishes.some(({ imageId }) => imageId.startsWith("demo-")),
  );
  const [demoPhotosById, setDemoPhotosById] = useState(
    /** @type {Map<string, string>} */ (new Map()),
  );

  useEffect(() => {
    if (!isReadOnly || !hasDemoPhotos) return;

    const controller = new AbortController();
    void getDemoMenuImages(controller.signal).then((images) => {
      if (!controller.signal.aborted) {
        setDemoPhotosById(new Map(images.map(({ id, src }) => [id, src])));
      }
    });
    return () => controller.abort();
  }, [isReadOnly, hasDemoPhotos]);

  if (isLoadingMenu || isLoadingPreviousMenus || loadError) {
    return (
      <Modal show onHide={onHide}>
        <Modal.Header closeButton>
          <Modal.Title>Menu for {slot.name}</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          {loadError ? (
            <Alert variant="danger">{loadError}</Alert>
          ) : (
            <p role="status">Loading menu…</p>
          )}
        </Modal.Body>
      </Modal>
    );
  }

  if (isReadOnly) {
    const details = menu?.details;

    return (
      <Modal show onHide={onHide} centered aria-labelledby="past-menu-title">
        <Modal.Header closeButton>
          <Modal.Title id="past-menu-title">Menu for {slot.name}</Modal.Title>
        </Modal.Header>

        <Modal.Body>
          {details ? (
            <div className="mh-staff-menu-preview">
              <div className="mh-staff-menu-preview-heading">
                <strong>{slot.name}</strong>
                <div className="small">
                  {formatBookingDate(slot.slotDate)} ·{" "}
                  {formatMealTimeRange(slot.startTime, slot.endTime)}
                </div>
              </div>

              <div className="p-3">
                <MenuDetails
                  menu={{
                    ...details,
                    dishes: details.dishes.map(({ imageId, ...dish }) => ({
                      ...dish,
                      photoUrl: imageId.startsWith("demo-")
                        ? (demoPhotosById.get(imageId) ?? null)
                        : imageId
                          ? MenuAPI.getMenuImageUrl(imageId)
                          : null,
                    })),
                  }}
                />
              </div>
            </div>
          ) : menu ? (
            <MenuMarkdown content={menu.content} />
          ) : (
            <p className="mb-0">No menu has been published for this slot.</p>
          )}
        </Modal.Body>
      </Modal>
    );
  }

  if (impact && impact.confirmedReservations > 0 && !hasConfirmedImpact) {
    return (
      <MenuReservationWarningModal
        impact={impact}
        hasMenu={Boolean(menu)}
        onClose={onHide}
        onContinue={() => setHasConfirmedImpact(true)}
        slot={slot}
      />
    );
  }

  return (
    <MenuEditorModal
      slot={slot}
      date={slot.slotDate}
      initialMenu={
        menu?.details ??
        (menu
          ? { type: "Set menu", notes: menu.content, dishes: [] }
          : undefined)
      }
      previousMenus={previousMenus}
      previousMenusError={previousMenusError}
      onHide={onHide}
      isSubmitting={isSaving}
      requestError={saveError}
      onSave={async (details) => {
        const saved = await saveMenu(formatPublicMenu(details), details);
        if (!saved) return false;

        onMenuChange(true, saved);
        return true;
      }}
      onDelete={
        menu
          ? async () => {
              if (await deleteMenu()) onMenuChange(false);
            }
          : undefined
      }
    />
  );
}

export default StaffCapacityPage;
