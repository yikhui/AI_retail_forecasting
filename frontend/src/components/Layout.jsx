import { useContext, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { AuthContext } from "../context/AuthContext";
import axios from "axios";
import { canAccess } from "../utils/permissions";
import ThemeToggle from "./ThemeToggle";
import "./Layout.css";

const SIDEBAR_STORAGE_KEY = "retailai.sidebarCollapsed";

const nav = [
  {
    label: "Dashboard",
    to: "/dashboard",
    icon: (
      <svg
        width="18"
        height="18"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
      >
        <rect x="3" y="3" width="7" height="7" rx="1" strokeWidth="2" />
        <rect x="14" y="3" width="7" height="7" rx="1" strokeWidth="2" />
        <rect x="3" y="14" width="7" height="7" rx="1" strokeWidth="2" />
        <rect x="14" y="14" width="7" height="7" rx="1" strokeWidth="2" />
      </svg>
    ),
  },
  {
    label: "Inventory",
    to: "/inventory",
    icon: (
      <svg
        width="18"
        height="18"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="2"
          d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4"
        />
      </svg>
    ),
  },
  {
    label: "Sales",
    to: "/sales",
    icon: (
      <svg
        width="18"
        height="18"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="2"
          d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"
        />
      </svg>
    ),
  },
  {
    label: "Forecasting",
    to: "/forecasting",
    icon: (
      <svg
        width="18"
        height="18"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="2"
          d="M7 12l3-3 3 3 4-4M8 21l4-4 4 4M3 4h18M4 4h16v12a1 1 0 01-1 1H5a1 1 0 01-1-1V4z"
        />
      </svg>
    ),
  },
  {
    label: "AI Model Analytics",
    to: "/model-analytics",
    icon: (
      <svg
        width="18"
        height="18"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth="2"
      >
        <path d="M4 20h16M6 16V9m6 7V4m6 12v-5" />
      </svg>
    ),
  },
  {
    label: "Reports",
    to: "/reports",
    icon: (
      <svg
        width="18"
        height="18"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="2"
          d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
        />
      </svg>
    ),
  },
  {
    label: "Users",
    to: "/users",
    icon: (
      <svg
        width="18"
        height="18"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="2"
          d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z"
        />
      </svg>
    ),
  },
];

const readInitialCollapsed = () => {
  try {
    const stored = localStorage.getItem(SIDEBAR_STORAGE_KEY);
    if (stored === "true") return true;
    if (stored === "false") return false;
    return (
      typeof window !== "undefined" &&
      window.innerWidth > 768 &&
      window.innerWidth <= 1024
    );
  } catch {
    return false;
  }
};

const LogoMark = () => (
  <div className="app-logo-mark" aria-hidden="true">
    <svg
      width="18"
      height="18"
      fill="none"
      viewBox="0 0 24 24"
      stroke="white"
      strokeWidth="2.5"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M13 10V3L4 14h7v7l9-11h-7z"
      />
    </svg>
  </div>
);

const Layout = ({ children }) => {
  const { user, setUser, token, logout } = useContext(AuthContext);
  const location = useLocation();
  const navigate = useNavigate();
  const fileInputRef = useRef(null);
  const [uploading, setUploading] = useState(false);
  const [collapsed, setCollapsed] = useState(readInitialCollapsed);
  const [mobileOpenPath, setMobileOpenPath] = useState(null);
  const mobileOpen = mobileOpenPath === location.pathname;
  const openMobileMenu = () => setMobileOpenPath(location.pathname);
  const closeMobileMenu = () => setMobileOpenPath(null);

  const toggleCollapse = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage write failures (e.g. private browsing)
      }
      return next;
    });
  };

  useEffect(() => {
    if (!mobileOpen) return;

    const handleKeyDown = (event) => {
      if (event.key === "Escape") setMobileOpenPath(null);
    };
    const handleResize = () => {
      if (window.innerWidth > 768) setMobileOpenPath(null);
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", handleResize);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", handleResize);
    };
  }, [mobileOpen]);

  const handleLogout = async () => {
    const result = await logout();
    if (result.success) navigate("/login", { replace: true });
    else alert(result.message);
  };

  const handleAvatarClick = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    try {
      setUploading(true);
      const fd = new FormData();
      fd.append("image", file);

      const res = await axios.post(
        "http://localhost:5000/api/auth/profile-image",
        fd,
        {
          headers: { Authorization: `Bearer ${token}` },
        },
      );

      const updatedUser = { ...user, image_url: res.data.imageUrl };
      setUser(updatedUser);
      localStorage.setItem("user", JSON.stringify(updatedUser));
    } catch (err) {
      console.error("Failed to upload profile image:", err);
      alert("Failed to upload profile image");
    } finally {
      setUploading(false);
    }
  };

  return (
    <div
      className={`app-layout${collapsed ? " is-collapsed" : ""}${mobileOpen ? " is-mobile-open" : ""}`}
    >
      {/* ── Mobile Header Bar ── */}
      <header className="app-mobile-header">
        <div className="app-mobile-header-left">
          <button
            type="button"
            className="app-mobile-menu-btn"
            aria-label="Open navigation menu"
            aria-expanded={mobileOpen}
            aria-controls="app-sidebar"
            onClick={openMobileMenu}
          >
            <svg
              width="20"
              height="20"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M4 6h16M4 12h16M4 18h16"
              />
            </svg>
          </button>
          <Link to="/dashboard" className="app-mobile-brand">
            <LogoMark />
            <span className="app-brand-name">RetailAI</span>
          </Link>
        </div>
        <div className="app-mobile-actions">
          <ThemeToggle iconOnly />
        </div>
      </header>

      {/* ── Mobile Backdrop ── */}
      {mobileOpen && (
        <div
          className="app-sidebar-backdrop"
          aria-hidden="true"
          onClick={closeMobileMenu}
        />
      )}

      {/* ── Sidebar ── */}
      <aside
        id="app-sidebar"
        className="app-sidebar"
        aria-label="Primary navigation"
      >
        {/* Logo + Fold/Close Toggle */}
        <div className="app-sidebar-header">
          <Link
            to="/dashboard"
            className="app-brand"
            title="RetailAI"
            onClick={closeMobileMenu}
          >
            <LogoMark />
            <span className="app-brand-name app-sidebar-label">RetailAI</span>
          </Link>
          <button
            type="button"
            className="app-sidebar-toggle"
            onClick={toggleCollapse}
            aria-label={
              collapsed
                ? "Expand navigation sidebar"
                : "Collapse navigation sidebar"
            }
            aria-expanded={!collapsed}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            <svg
              width="16"
              height="16"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M15 19l-7-7 7-7"
              />
            </svg>
          </button>
          <button
            type="button"
            className="app-sidebar-close"
            onClick={closeMobileMenu}
            aria-label="Close navigation menu"
          >
            <svg
              width="18"
              height="18"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>
        </div>

        {/* Nav Links */}
        <nav className="app-sidebar-nav">
          {nav
            .filter((item) => canAccess(user?.role, item.to))
            .map((item) => {
              const isActive = location.pathname === item.to;
              return (
                <Link
                  key={item.label}
                  to={item.to}
                  className={`app-nav-link${isActive ? " is-active" : ""}`}
                  aria-current={isActive ? "page" : undefined}
                  title={collapsed ? item.label : undefined}
                  aria-label={collapsed ? item.label : undefined}
                  onClick={closeMobileMenu}
                >
                  <span className="app-nav-icon" aria-hidden="true">
                    {item.icon}
                  </span>
                  <span className="app-nav-label app-sidebar-label">
                    {item.label}
                  </span>
                </Link>
              );
            })}
        </nav>

        {/* Appearance */}
        <div className="app-sidebar-section app-sidebar-theme">
          <ThemeToggle className="app-sidebar-theme-toggle" />
        </div>

        {/* User + Logout */}
        <div className="app-sidebar-section app-sidebar-user">
          <div className="app-user-row">
            <button
              type="button"
              className="app-avatar-btn"
              onClick={handleAvatarClick}
              disabled={uploading}
              title={
                collapsed
                  ? `${user?.username || "User"} (${user?.role || ""}) — Click to change profile picture`
                  : "Click to change profile picture"
              }
              aria-label="Change profile picture"
            >
              {user?.image_url ? (
                <img
                  src={user.image_url}
                  alt={user?.username || "User"}
                  className="app-avatar-img"
                />
              ) : (
                <div className="app-avatar-fallback">
                  {(user?.username || "U")[0].toUpperCase()}
                </div>
              )}
              {uploading && (
                <div className="app-avatar-spinner-wrap">
                  <div className="app-avatar-spinner" />
                </div>
              )}
            </button>
            <input
              type="file"
              ref={fileInputRef}
              style={{ display: "none" }}
              accept="image/*"
              onChange={handleFileChange}
            />
            <div className="app-user-info app-sidebar-label">
              <div className="app-user-name">{user?.username || "User"}</div>
              <div className="app-user-role">{user?.role}</div>
            </div>
          </div>
          <button
            type="button"
            className="app-logout-btn"
            onClick={handleLogout}
            title={collapsed ? "Sign Out" : undefined}
            aria-label="Sign Out"
          >
            <svg
              width="15"
              height="15"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"
              />
            </svg>
            <span className="app-sidebar-label">Sign Out</span>
          </button>
        </div>
      </aside>

      {/* ── Main Content ── */}
      <div className="app-main">{children}</div>
    </div>
  );
};

export default Layout;
