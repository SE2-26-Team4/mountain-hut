import { Col, Row } from "react-bootstrap";

import MountainLogo from "../common/MountainLogo.jsx";

/**
 * Shared layout for hiker password setup and reset pages.
 *
 * @param {Object} props
 * @param {string} props.titleId
 * @param {import('react').ReactNode} props.children
 * @param {import('react').ReactNode} [props.footer]
 */
export default function AuthPageLayout({ titleId, children, footer }) {
  return (
    <Row
      as="main"
      className="g-0 align-items-center justify-content-center mh-staff-login-page"
    >
      <Col
        as="section"
        xs={12}
        className="mh-staff-login-card"
        aria-labelledby={titleId}
      >
        <div className="mh-auth-card">
          <div className="mh-auth-brand">
            <MountainLogo />
            <span>MOUNTAIN HUT</span>
          </div>

          {children}
        </div>

        {footer}
      </Col>
    </Row>
  );
}
