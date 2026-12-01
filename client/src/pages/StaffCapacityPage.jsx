import { useState } from "react";
import { Col, Row, Spinner } from "react-bootstrap";
import { Navigate, useNavigate } from "react-router-dom";

import { useAuth } from "../contexts/auth-context.js";
import useStaffCapacity from "../hooks/useStaffCapacity.js";
import AssignTablesModal from "../components/capacity/AssignTablesModal.jsx";
import CapacityFormModal from "../components/capacity/CapacityFormModal.jsx";
import StaffDateSelector from "../components/capacity/StaffDateSelector.jsx";
import StaffSidebar from "../components/capacity/StaffSidebar.jsx";
import StaffTablesPanel from "../components/capacity/StaffTablesPanel.jsx";
import StaffTimeSlotsPanel from "../components/capacity/StaffTimeSlotsPanel.jsx";
import Alert from "../components/common/AutoDismissAlert.jsx";
import CopyWeekModal from "../components/capacity/CopyWeekModal.jsx";
import ScheduleCopyActions from "../components/capacity/ScheduleCopyActions.jsx";
import MenuEditorModal from "../components/menu/MenuEditorModal.jsx";
import { readMockMenus, saveMockMenus } from "../components/menu/menu-mock.js";

/**
 * @typedef {import('../API/session-api.js').SessionUser} SessionUser
 */

function StaffCapacityPage() {
  const { user, isLoading, handleLogout } = useAuth();
  const navigate = useNavigate();

  const handleSignOut = async () => {
    await handleLogout();
    navigate("/", { replace: true });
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

  return <StaffCapacityContent user={user} onLogout={handleSignOut} />;
}

/**
 * @param {Object} props
 * @param {SessionUser} props.user
 * @param {() => Promise<void>} props.onLogout
 */
function StaffCapacityContent({ user, onLogout }) {
  const staff = useStaffCapacity();

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [menuSlot, setMenuSlot] = useState(
    /** @type {import("../API/capacity-api.js").ConfiguredMealSlot | null} */ (
      null
    ),
  );
  const [mockMenus, setMockMenus] = useState(readMockMenus);
  const [menuFeedback, setMenuFeedback] = useState("");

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
                  onEdit={staff.startEditingTable}
                />
              </Col>

              <Col xs={12} className="cap-slots-column">
                <StaffTimeSlotsPanel
                  slots={staff.visibleMealSlots}
                  tables={staff.diningTables}
                  onAdd={staff.openNewSlotForm}
                  onCopyWeek={staff.openCopyWeek}
                  onAssign={staff.openAssignmentModal}
                  onOpenMenu={(slot) => {
                    setMenuFeedback("");
                    setMenuSlot(slot);
                  }}
                  hasMenu={(slot) =>
                    Boolean(slot.hasMenu || mockMenus[String(slot.id)])
                  }
                />
              </Col>
            </Row>
          )}

          {menuSlot && (
            <MenuEditorModal
              slot={menuSlot}
              date={staff.selectedDate}
              initialMenu={mockMenus[String(menuSlot.id)]}
              onHide={() => setMenuSlot(null)}
              onSave={(menu) => {
                const nextMenus = { ...mockMenus, [String(menuSlot.id)]: menu };
                saveMockMenus(nextMenus);
                setMockMenus(nextMenus);
                setMenuFeedback("Menu saved successfully.");
                setMenuSlot(null);
              }}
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

export default StaffCapacityPage;
