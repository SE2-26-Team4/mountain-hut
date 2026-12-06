import { Col, Row } from 'react-bootstrap';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';

import { useAuth } from '../contexts/auth-context.js';
import LoginForm from '../components/auth/LoginForm.jsx';

/**
 * Returns the staff page that sent the user to sign in, or the capacity page.
 *
 * @param {{ from?: unknown } | null} state - Router state set by the page
 *   that redirected here.
 * @returns {string}
 */
function staffDestination(state) {
  const from = state?.from;

  return typeof from === 'string' &&
    from.startsWith('/staff/') &&
    from !== '/staff/login'
    ? from
    : '/staff/capacity';
}

function StaffLoginPage() {
  const {
    user,
    isLoading,
    isSubmitting,
    errorMessage,
    feedbackMessage,
    handleLogin,
    handleLogout,
  } = useAuth();

  const navigate = useNavigate();
  const location = useLocation();

  const handleSignOut = async () => {
    await handleLogout();

    void navigate('/', { replace: true });
  };

  if (isLoading) {
    return <main role="status">Loading Mountain Hut…</main>;
  }

  if (user?.role === 'employee' || user?.role === 'warden') {
    return <Navigate to={staffDestination(location.state)} replace />;
  }

  return (
    <Row
      as="main"
      className="g-0 align-items-center justify-content-center mh-staff-login-page"
    >
      <Col
        as="section"
        xs={12}
        className="mh-staff-login-card"
        aria-label="Staff sign in"
      >
        {user ? (
          <div>
            <h1>Staff sign in</h1>

            <p role="alert">
              This area is reserved for staff. Please sign out
              before using a staff account.
            </p>

            <button
              type="button"
              className="mh-primary-button"
              onClick={handleSignOut}
            >
              Sign out
            </button>

            {errorMessage && (
              <p role="alert">{errorMessage}</p>
            )}
          </div>
        ) : (
          <LoginForm
            area="staff"
            isSubmitting={isSubmitting}
            errorMessage={errorMessage}
            feedbackMessage={feedbackMessage}
            onLogin={(credentials) =>
              handleLogin(credentials, 'staff')
            }
          />
        )}

        <Link to="/" className="d-inline-block mt-3">
          ← Back to website
        </Link>
      </Col>
    </Row>
  );
}

export default StaffLoginPage;