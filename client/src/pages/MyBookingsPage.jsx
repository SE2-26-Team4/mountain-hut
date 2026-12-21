import { Navigate, useNavigate, useSearchParams } from "react-router-dom";

import MyBookingsList from "../components/booking/MyBookingsList.jsx";
import SiteFooter from "../components/layout/SiteFooter.jsx";
import SiteHeader from "../components/layout/SiteHeader.jsx";
import { useAuth } from "../contexts/auth-context.js";

export default function MyBookingsPage() {
  const { user, isLoading, handleLogout } = useAuth();
  const navigate = useNavigate();

  const [searchParams] = useSearchParams();
  const bookingId = searchParams.get("bookingId") ?? "";
  const signInParams = new URLSearchParams({ signIn: "1" });

  if (/^[1-9]\d*$/.test(bookingId)) {
    signInParams.set("bookingId", bookingId);
  }

  const waitingListId = searchParams.get("waitingListId") ?? "";
  if (/^[1-9]\d*$/.test(waitingListId)) {
    signInParams.set("waitingListId", waitingListId);
  }

  if (isLoading) {
    return <main role="status">Loading Mountain Hut…</main>;
  }

  if (!user) {
    return <Navigate to={`/?${signInParams.toString()}`} replace />;
  }

  if (user.role !== "hiker") {
    return <Navigate to="/staff/capacity" replace />;
  }

  return (
    <div className="mh-app-shell d-flex flex-column">
      <SiteHeader
        user={user}
        onSignIn={() => navigate("/")}
        onSignOut={handleLogout}
      />

      <main
        className="container mh-my-bookings flex-grow-1 py-5"
        aria-labelledby="my-bookings-title"
      >
        <header className="mb-4">
          <h1 id="my-bookings-title" className="mb-2">
            My bookings
          </h1>

          <p className="text-secondary mb-0">
            View, edit, or cancel your table reservations.
          </p>

          <p className="small text-secondary mt-2 mb-0">
            You can edit your booking up to 48 hours before your original meal
            starts. You can cancel it at any time until the meal service ends.
          </p>
        </header>

        <MyBookingsList key={user.id} hikerId={user.id} showWaitingList />
      </main>

      <SiteFooter />
    </div>
  );
}
