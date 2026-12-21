import { useState } from "react";
import { Col, Row } from "react-bootstrap";
import { Navigate, useLocation, useNavigate } from "react-router-dom";

import StaffSidebar from "../components/capacity/StaffSidebar.jsx";
import StaffReservations from "../components/staff-reservations/StaffReservations.jsx";
import { useAuth } from "../contexts/auth-context.js";

export default function StaffReservationsPage() {
  const { user, isLoading, handleLogout, handleSessionExpired } = useAuth();
  const navigate = useNavigate();
  const { pathname, search, hash } = useLocation();
  const params = new URLSearchParams(search);
  const date = params.get("bookingDate") ?? "";
  const slot = params.get("slotId") ?? "";
  const initialDate = /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : undefined;
  const initialSlotId = initialDate && /^[1-9]\d*$/.test(slot) ? slot : "";
  const status = params.get("status");
  const initialStatus =
    initialSlotId && (status === "confirmed" || status === "cancelled")
      ? status
      : "";
  const isAffectedView = Boolean(initialSlotId && initialStatus);
  const notificationParams = new URLSearchParams(hash.slice(1));
  const outcomeIds = notificationParams.get("notification-bookings");
  const notificationOutcome = notificationParams.get("notification-outcome");
  const notificationIds =
    outcomeIds === null
      ? undefined
      : new Set(
          outcomeIds
            .split(",")
            .filter((id) => /^[1-9]\d*$/.test(id))
            .map(Number),
        );
  let title = isAffectedView ? "Affected reservations" : "Reservations";
  if (notificationIds) {
    if (notificationOutcome === "failed") {
      title = "Reservations with failed notifications";
    } else if (notificationOutcome === "skipped") {
      title = "Reservations without email";
    } else {
      title = "Reservations requiring follow-up";
    }
  }

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const handleSignOut = async () => {
    await handleLogout();
    await navigate("/", { replace: true });
  };

  if (isLoading) {
    return <main role="status">Loading Mountain Hut…</main>;
  }

  // Bring staff back to the reservations after signing in, also when their
  // session ended while the page was open.
  if (!user) {
    return (
      <Navigate
        to="/staff/login"
        replace
        state={{ from: pathname + search + hash }}
      />
    );
  }

  if (user.role !== "employee" && user.role !== "warden") {
    return <Navigate to="/" replace />;
  }

  return (
    <Row
      className={`g-0 cap-app${sidebarCollapsed ? " cap-sidebar-collapsed" : ""}`}
    >
      <Col id="staff-sidebar" xs={12} className="cap-sidebar-column">
        <StaffSidebar user={user} onLogout={handleSignOut} />
      </Col>

      <Col
        as="main"
        className="cap-main"
        aria-labelledby="staff-reservations-title"
      >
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
              className={`bi ${sidebarCollapsed ? "bi-layout-sidebar" : "bi-chevron-left"}`}
              aria-hidden="true"
            />
          </button>
        </div>

        <div className="cap-content staff-booking-content">
          <section className="cap-panel staff-booking-panel">
            <div className="cap-panel-heading">
              <h1 id="staff-reservations-title">{title}</h1>
            </div>
            {(isAffectedView || notificationIds) && (
              <p className="small text-body-secondary">
                {notificationIds
                  ? "Only reservations linked to this notification result are shown."
                  : "Only reservations affected by the selected meal slot action are shown."}{" "}
                <a className="link-primary" href={pathname}>
                  View all reservations
                </a>
                .
              </p>
            )}
            <StaffReservations
              key={search + hash}
              isWarden={user.role === "warden"}
              onSessionExpired={handleSessionExpired}
              initialDate={initialDate}
              initialSlotId={initialSlotId}
              initialStatus={initialStatus}
              lockSlotFilters={isAffectedView}
              notificationIds={notificationIds}
            />
          </section>
        </div>
      </Col>
    </Row>
  );
}
