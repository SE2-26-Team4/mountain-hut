import { useState } from "react";
import { Col, Row, Spinner } from "react-bootstrap";
import { Link, useNavigate, useSearchParams } from "react-router-dom";

import LoginModal from "../components/auth/LoginModal.jsx";
import BookingForm from "../components/booking/BookingForm.jsx";
import SiteFooter from "../components/layout/SiteFooter.jsx";
import SiteHeader from "../components/layout/SiteHeader.jsx";
import { useAuth } from "../contexts/auth-context.js";

/**
 * @typedef {import('../API/session-api.js').LoginCredentials} LoginCredentials
 */

const diningFeatures = [
  {
    title: "Alpine cuisine",
    description: "Traditional dishes with local ingredients.",
    icon: "fork-knife",
  },
  {
    title: "Unforgettable views",
    description: "A unique setting over the valley.",
    icon: "image-alt",
  },
  {
    title: "A warm atmosphere",
    description: "Cozy and welcoming, all year round.",
    icon: "house-heart",
  },
];

function HomePage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const linkedBookingId = searchParams.get("bookingId") ?? "";
  const bookingDate = searchParams.get("bookingDate") ?? "";
  const bookingSlot = searchParams.get("bookingSlot") ?? "";
  const bookingSelection =
    /^\d{4}-\d{2}-\d{2}$/.test(bookingDate) && /^[1-9]\d*$/.test(bookingSlot)
      ? { date: bookingDate, slotId: bookingSlot }
      : undefined;

  const {
    user,
    isLoading,
    isSubmitting,
    errorMessage,
    handleLogin,
    handleLogout,
    handleSessionExpired,
  } = useAuth();

  // The menu and account emails can link directly to an authentication form.
  const [initialAuthView] = useState(
    /** @returns {'login' | 'forgot-password' | 'sign-up' | null} */ () => {
      if (typeof window === "undefined") return null;

      const params = new URLSearchParams(window.location.search);

      if (params.get("forgotPassword") === "1") return "forgot-password";
      if (params.get("signUp") === "1") return "sign-up";
      if (params.get("signIn") === "1") return "login";
      return null;
    },
  );

  const [loginView, setLoginView] = useState(initialAuthView ?? "login");
  const [isLoginOpen, setIsLoginOpen] = useState(initialAuthView !== null);
  const isStaff = user?.role === "employee" || user?.role === "warden";

  const handleSignIn = () => {
    setLoginView("login");
    setIsLoginOpen(true);
  };

  const handleSignUp = () => {
    setLoginView("sign-up");
    setIsLoginOpen(true);
  };

  const handleBookingLoginRequired = () => {
    if (user) {
      handleSessionExpired();
    }

    setLoginView("login");
    setIsLoginOpen(true);
  };

  const handleCloseLogin = () => {
    if (!isSubmitting) {
      setIsLoginOpen(false);
    }
  };

  /**
   * @param {LoginCredentials} credentials
   * @returns {Promise<boolean>}
   */
  const handleDialogLogin = async (credentials) => {
    const signedIn = await handleLogin(credentials);

    if (signedIn) {
      setIsLoginOpen(false);

      if (searchParams.get("signIn") === "1") {
        const waitingListId = searchParams.get("waitingListId") ?? "";
        const destinationParams = new URLSearchParams();

        if (/^[1-9]\d*$/.test(linkedBookingId)) {
          destinationParams.set("bookingId", linkedBookingId);
        } else if (/^[1-9]\d*$/.test(waitingListId)) {
          destinationParams.set("waitingListId", waitingListId);
        }

        if (destinationParams.toString()) {
          await navigate(`/my-bookings?${destinationParams.toString()}`, {
            replace: true,
          });
        }
      }
    }

    return signedIn;
  };

  if (isLoading) {
    return (
      <div className="mh-page-loading" role="status">
        <Spinner animation="border" aria-hidden="true" />

        <span>Loading Mountain Hut…</span>
      </div>
    );
  }

  return (
    <div className="mh-app-shell mh-dine-page">
      <SiteHeader
        user={user}
        onSignIn={handleSignIn}
        onSignUp={handleSignUp}
        onSignOut={handleLogout}
      />

      <main className="mh-reservation-main">
        <section className="mh-reserve-hero" aria-labelledby="reserve-title">
          <picture className="mh-reserve-picture">
            <source
              media="(max-width: 767px)"
              srcSet="/images/reserve-hero-mobile.png"
            />

            <img
              src="/images/reserve-hero.png"
              alt="Alpine mountain hut with panoramic views"
            />
          </picture>

          <div className="mh-hero-content">
            <span className="mh-section-rule" aria-hidden="true" />

            <p className="mh-hero-eyebrow">DINE</p>

            <h1 id="reserve-title">Reserve your table</h1>

            <p className="mh-hero-subtitle">
              A warm meal, a breathtaking view.
            </p>

            <p className="mh-hero-description">
              Enjoy traditional alpine cuisine in a unique setting. Let us take
              care of the details, you just enjoy the moment.
            </p>
          </div>
        </section>

        <section className="mh-reserve-content" id="reserve">
          {isStaff ? (
            <div className="mh-booking-staff-notice d-flex flex-wrap align-items-center justify-content-between gap-3">
              <p className="mb-0">
                Table reservations are available to hiker accounts only.
              </p>

              <Link className="mh-primary-button" to="/staff/capacity">
                <span>Manage dining capacity</span>
                <span aria-hidden="true">→</span>
              </Link>
            </div>
          ) : (
            <BookingForm
              key={
                bookingSelection
                  ? `${bookingSelection.date}:${bookingSelection.slotId}`
                  : "booking"
              }
              user={user}
              onRequireLogin={handleBookingLoginRequired}
              initialSelection={bookingSelection}
            />
          )}
        </section>

        <Row
          as="section"
          className="g-0 align-items-center mh-dining-experience"
          aria-labelledby="dining-experience-title"
        >
          <Col xs={12} className="mh-experience-intro">
            <span className="mh-section-rule" aria-hidden="true" />

            <p className="mh-experience-eyebrow">A UNIQUE DINING EXPERIENCE</p>

            <h2 id="dining-experience-title">More than a meal</h2>

            <p>
              Local ingredients, authentic flavours and a view that takes your
              breath away. A dining experience that makes your mountain day even
              more special.
            </p>
          </Col>

          <Col xs={12} className="mh-experience-features">
            <Row className="g-0 mh-experience-feature-row">
              {diningFeatures.map((feature) => (
                <Col
                  as="article"
                  xs={12}
                  md={4}
                  className="mh-experience-feature"
                  key={feature.title}
                >
                  <div className="mh-feature-icon d-flex align-items-center justify-content-center">
                    <i className={`bi bi-${feature.icon}`} aria-hidden="true" />
                  </div>

                  <h3>{feature.title}</h3>

                  <p>{feature.description}</p>
                </Col>
              ))}
            </Row>
          </Col>
        </Row>
      </main>

      <SiteFooter />

      {!user && isLoginOpen && (
        <LoginModal
          isSubmitting={isSubmitting}
          errorMessage={errorMessage}
          onLogin={handleDialogLogin}
          onClose={handleCloseLogin}
          initialView={loginView}
        />
      )}
    </div>
  );
}

export default HomePage;
