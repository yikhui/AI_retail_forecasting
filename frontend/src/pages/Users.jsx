import { useContext, useEffect, useRef, useState } from "react";
import axios from "axios";
import Layout from "../components/Layout";
import { AuthContext } from "../context/AuthContext";
import { CAPABILITIES, ROLES } from "../utils/permissions";
import "./Users.css";

const API = "http://localhost:5000/api/users";
const PAGE_SIZE = 10;
const ACTIVITY = {
  login: "Signed in",
  login_failed: "Failed sign-in",
  login_blocked: "Blocked sign-in (inactive)",
  logout: "Signed out",
  user_created: "User created",
  user_updated: "Profile updated",
  role_changed: "Role changed",
  password_reset: "Password reset",
  user_activated: "User activated",
  user_deactivated: "User deactivated",
  user_deleted: "User deleted",
};
const FIELDS = {
  firstName: "First name",
  lastName: "Last name",
  email: "Email",
  role: "Role",
};
const describe = ({ details = {} }) =>
  details.changes
    ? Object.entries(details.changes)
        .map(
          ([field, change]) =>
            `${FIELDS[field] || field}: ${change.from} → ${change.to}`,
        )
        .join("; ")
    : details.role
      ? `Role: ${details.role}`
      : "";
const blank = {
  firstName: "",
  lastName: "",
  email: "",
  role: "Store Manager",
  password: "",
  confirm: "",
};
const fullName = (user) => `${user.first_name} ${user.last_name}`;
const message = (err, fallback) => err.response?.data?.message || fallback;

function Dialog({ title, onClose, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="users-dialog"
      aria-labelledby="users-dialog-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <h2 id="users-dialog-title">{title}</h2>
      {children}
    </dialog>
  );
}

function PasswordFields({ values, set }) {
  return (
    <>
      <label>
        <span>
          Password <span className="users-label-note">(min. 8 characters)</span>
        </span>
        <input
          type="password"
          required
          minLength={8}
          maxLength={72}
          autoComplete="new-password"
          value={values.password}
          onChange={(event) => set("password", event.target.value)}
        />
      </label>
      <label>
        Confirm password
        <input
          type="password"
          required
          autoComplete="new-password"
          value={values.confirm}
          onChange={(event) => set("confirm", event.target.value)}
        />
      </label>
    </>
  );
}

function RowMenu({ label, items }) {
  const [position, setPosition] = useState(null);
  const button = useRef(null);
  const menu = useRef(null);
  useEffect(() => {
    if (!position) return;
    const options = () => [
      ...menu.current.querySelectorAll('[role="menuitem"]:not(:disabled)'),
    ];
    options()[0]?.focus();
    const dismiss = () => setPosition(null);
    const outside = (event) => {
      if (
        !menu.current?.contains(event.target) &&
        !button.current?.contains(event.target)
      )
        dismiss();
    };
    const keys = (event) => {
      if (event.key === "Escape" || event.key === "Tab") {
        dismiss();
        if (event.key === "Escape") button.current?.focus();
        return;
      }
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      event.preventDefault();
      const list = options(),
        index = list.indexOf(document.activeElement);
      list[
        (index + (event.key === "ArrowDown" ? 1 : list.length - 1)) %
          list.length
      ]?.focus();
    };
    document.addEventListener("mousedown", outside);
    document.addEventListener("keydown", keys);
    window.addEventListener("scroll", dismiss, true);
    window.addEventListener("resize", dismiss);
    return () => {
      document.removeEventListener("mousedown", outside);
      document.removeEventListener("keydown", keys);
      window.removeEventListener("scroll", dismiss, true);
      window.removeEventListener("resize", dismiss);
    };
  }, [position]);
  function toggle() {
    if (position) return setPosition(null);
    const rect = button.current.getBoundingClientRect();
    const right = window.innerWidth - rect.right;
    setPosition(
      rect.bottom + 200 > window.innerHeight
        ? { bottom: window.innerHeight - rect.top + 4, right }
        : { top: rect.bottom + 4, right },
    );
  }
  return (
    <>
      <button
        ref={button}
        className="users-menu-button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={!!position}
        onClick={toggle}
      >
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="currentColor"
          aria-hidden="true"
        >
          <circle cx="12" cy="5" r="2" />
          <circle cx="12" cy="12" r="2" />
          <circle cx="12" cy="19" r="2" />
        </svg>
      </button>
      {position && (
        <div
          ref={menu}
          role="menu"
          aria-label={label}
          className="users-menu"
          style={position}
        >
          {items.map((item) => (
            <button
              key={item.label}
              role="menuitem"
              disabled={item.disabled}
              title={item.title}
              className={item.danger ? "users-danger" : undefined}
              onClick={() => {
                setPosition(null);
                item.onClick();
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

function ActivityLog({ token, refresh }) {
  const [searchInput, setSearchInput] = useState("");
  const [filters, setFilters] = useState({ action: "", search: "" });
  const [page, setPage] = useState(1);
  const [data, setData] = useState({
    key: null,
    entries: [],
    total: 0,
    error: "",
  });
  const key = JSON.stringify({ ...filters, page, refresh });
  const loading = data.key !== key;
  useEffect(() => {
    const timer = setTimeout(() => {
      setFilters((current) =>
        current.search === searchInput.trim()
          ? current
          : { ...current, search: searchInput.trim() },
      );
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);
  useEffect(() => {
    const controller = new AbortController();
    axios
      .get(`${API}/activity`, {
        params: { ...filters, page },
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal,
      })
      .then(({ data: body }) =>
        setData({ key, entries: body.entries, total: body.total, error: "" }),
      )
      .catch((err) => {
        if (!controller.signal.aborted)
          setData({
            key,
            entries: [],
            total: 0,
            error: message(
              err,
              "Unable to load activity. Check your connection and try again.",
            ),
          });
      });
    return () => controller.abort();
  }, [key, filters, page, token]);
  const pages = Math.max(1, Math.ceil(data.total / 20));
  return (
    <section className="users-panel" aria-labelledby="users-activity">
      <h2 id="users-activity">Activity log</h2>
      <p className="users-muted users-hint">
        Sign-ins and account changes, newest first. Passwords are never
        recorded.
      </p>
      <div className="users-filters">
        <label>
          Search
          <input
            type="search"
            value={searchInput}
            maxLength={150}
            placeholder="Email of who acted or was affected"
            onChange={(event) => setSearchInput(event.target.value)}
          />
        </label>
        <label>
          Activity
          <select
            value={filters.action}
            onChange={(event) => {
              setFilters((current) => ({
                ...current,
                action: event.target.value,
              }));
              setPage(1);
            }}
          >
            <option value="">All activity</option>
            {Object.entries(ACTIVITY).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {data.error && (
        <p role="alert" className="users-error">
          {data.error}
        </p>
      )}
      {loading && !data.entries.length ? (
        <p role="status">Loading activity…</p>
      ) : !data.entries.length ? (
        !data.error && (
          <p className="users-empty">No activity matches these filters.</p>
        )
      ) : (
        <>
          <div
            className="users-table-wrap"
            tabIndex={0}
            role="region"
            aria-label="Activity log table"
            aria-busy={loading}
          >
            <table>
              <thead>
                <tr>
                  <th scope="col">Time (MYT)</th>
                  <th scope="col">Activity</th>
                  <th scope="col">By</th>
                  <th scope="col">User</th>
                  <th scope="col">Details</th>
                  <th scope="col">IP address</th>
                </tr>
              </thead>
              <tbody>
                {data.entries.map((entry) => (
                  <tr key={entry.id}>
                    <td>
                      {new Date(entry.created_at).toLocaleString("en-MY", {
                        timeZone: "Asia/Kuala_Lumpur",
                      })}
                    </td>
                    <td>{ACTIVITY[entry.action] || entry.action}</td>
                    <td>{entry.actor_email || "—"}</td>
                    <td>{entry.target_email || "—"}</td>
                    <td className="users-details">{describe(entry) || "—"}</td>
                    <td>{entry.ip_address || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="users-pagination">
            <span>
              {data.total} entries · Page {page} of {pages}
            </span>
            <button
              disabled={page === 1 || loading}
              onClick={() => setPage((value) => value - 1)}
            >
              Previous
            </button>
            <button
              disabled={page >= pages || loading}
              onClick={() => setPage((value) => value + 1)}
            >
              Next
            </button>
          </div>
        </>
      )}
    </section>
  );
}

export default function Users() {
  const { token, user: me, setUser } = useContext(AuthContext);
  const [searchInput, setSearchInput] = useState("");
  const [filters, setFilters] = useState({
    search: "",
    role: "",
    status: "all",
  });
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [data, setData] = useState({
    key: null,
    users: [],
    total: 0,
    error: "",
  });
  const [form, setForm] = useState(null);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");
  const headers = { Authorization: `Bearer ${token}` };
  const key = JSON.stringify({ ...filters, page, refresh });
  const loading = data.key !== key;

  useEffect(() => {
    const timer = setTimeout(() => {
      setFilters((current) =>
        current.search === searchInput.trim()
          ? current
          : { ...current, search: searchInput.trim() },
      );
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const controller = new AbortController();
    axios
      .get(API, {
        params: { ...filters, page, limit: PAGE_SIZE },
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal,
      })
      .then(({ data: body }) => {
        if (!body.users.length && page > 1)
          setPage(Math.max(1, Math.ceil(body.total / PAGE_SIZE)));
        setData({ key, users: body.users, total: body.total, error: "" });
      })
      .catch((err) => {
        if (!controller.signal.aborted)
          setData({
            key,
            users: [],
            total: 0,
            error: message(
              err,
              "Unable to load users. Check your connection and try again.",
            ),
          });
      });
    return () => controller.abort();
  }, [key, filters, page, token]);

  const pages = Math.max(1, Math.ceil(data.total / PAGE_SIZE));
  const changeFilter = (name, value) => {
    setFilters((current) => ({ ...current, [name]: value }));
    setPage(1);
  };
  const setValue = (name, value) =>
    setForm((current) => ({
      ...current,
      values: { ...current.values, [name]: value },
    }));
  const open = (mode, user) => {
    setFormError("");
    setNotice("");
    setActionError("");
    setForm({
      mode,
      user,
      values: user
        ? {
            ...blank,
            firstName: user.first_name,
            lastName: user.last_name,
            email: user.email,
            role: user.role,
          }
        : blank,
    });
  };
  const done = (text) => {
    setForm(null);
    setNotice(text);
    setRefresh((value) => value + 1);
  };

  async function submit(event) {
    event.preventDefault();
    const { mode, user, values } = form;
    if (mode !== "edit" && values.password !== values.confirm)
      return setFormError("Passwords do not match.");
    setSaving(true);
    setFormError("");
    try {
      const profile = {
        firstName: values.firstName,
        lastName: values.lastName,
        email: values.email,
        role: values.role,
      };
      if (mode === "create") {
        await axios.post(
          API,
          { ...profile, password: values.password },
          { headers },
        );
        done(`Created ${values.email}.`);
      } else if (mode === "edit") {
        const { data: body } = await axios.put(`${API}/${user.id}`, profile, {
          headers,
        });
        if (user.id === me.id)
          setUser((current) => ({ ...current, username: body.user.email }));
        done(
          `Updated ${body.user.email}.${body.sessionsRevoked ? " The role changed, so they have been signed out." : ""}`,
        );
      } else {
        await axios.put(
          `${API}/${user.id}/password`,
          { password: values.password },
          { headers },
        );
        done(
          `Password reset for ${user.email}. They have been signed out of other sessions.`,
        );
      }
    } catch (err) {
      setFormError(
        message(err, "Unable to save. Check your connection and try again."),
      );
    } finally {
      setSaving(false);
    }
  }

  async function act(user, request, prompt) {
    if (prompt && !window.confirm(prompt)) return;
    setNotice("");
    setActionError("");
    try {
      const { data: body } = await request();
      setNotice(`${body.message}: ${user.email}.`);
      setRefresh((value) => value + 1);
    } catch (err) {
      setActionError(
        message(err, "The action failed. Check your connection and try again."),
      );
    }
  }
  const toggle = (user) =>
    act(
      user,
      () =>
        axios.patch(
          `${API}/${user.id}/status`,
          { isActive: !user.is_active },
          { headers },
        ),
      user.is_active
        ? `Deactivate ${user.email}? They will be signed out and unable to log in until reactivated.`
        : null,
    );
  const remove = (user) =>
    act(
      user,
      () => axios.delete(`${API}/${user.id}`, { headers }),
      `Permanently delete ${user.email}? This cannot be undone. Consider deactivating instead.`,
    );

  const editingSelf = form?.user?.id === me?.id;
  return (
    <Layout>
      <main className="users-page">
        <div className="users-heading">
          <div>
            <h1>Users</h1>
            <p className="users-muted">
              Manage who can sign in, their role and their account status.
            </p>
          </div>
          <button className="users-primary" onClick={() => open("create")}>
            Add user
          </button>
        </div>

        <section className="users-panel" aria-labelledby="users-list">
          <h2 id="users-list">All users</h2>
          <div className="users-filters">
            <label>
              Search
              <input
                type="search"
                value={searchInput}
                maxLength={150}
                placeholder="Name or email"
                onChange={(event) => setSearchInput(event.target.value)}
              />
            </label>
            <label>
              Role
              <select
                value={filters.role}
                onChange={(event) => changeFilter("role", event.target.value)}
              >
                <option value="">All roles</option>
                {ROLES.map((role) => (
                  <option key={role}>{role}</option>
                ))}
              </select>
            </label>
            <label>
              Status
              <select
                value={filters.status}
                onChange={(event) => changeFilter("status", event.target.value)}
              >
                <option value="all">All statuses</option>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </label>
          </div>
          {notice && (
            <p role="status" className="users-notice">
              {notice}
            </p>
          )}
          {(actionError || data.error) && (
            <p role="alert" className="users-error">
              {actionError || data.error}
            </p>
          )}
          {loading && !data.users.length ? (
            <p role="status">Loading users…</p>
          ) : !data.users.length ? (
            !data.error && (
              <p className="users-empty">No users match these filters.</p>
            )
          ) : (
            <>
              <div
                className="users-table-wrap"
                tabIndex={0}
                role="region"
                aria-label="Users table"
                aria-busy={loading}
              >
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Name</th>
                      <th scope="col">Email</th>
                      <th scope="col">Role</th>
                      <th scope="col">Status</th>
                      <th scope="col">Created</th>
                      <th scope="col">
                        <span className="users-sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.users.map((user) => {
                      const self = user.id === me?.id;
                      return (
                        <tr key={user.id}>
                          <td>
                            {fullName(user)}
                            {self && (
                              <span className="users-muted"> (you)</span>
                            )}
                          </td>
                          <td>{user.email}</td>
                          <td>{user.role}</td>
                          <td>
                            <span
                              className={`users-badge ${user.is_active ? "is-active" : "is-inactive"}`}
                            >
                              {user.is_active ? "Active" : "Inactive"}
                            </span>
                          </td>
                          <td>
                            {user.created_at
                              ? new Date(user.created_at).toLocaleDateString(
                                  "en-MY",
                                )
                              : "—"}
                          </td>
                          <td className="users-actions-cell">
                            <RowMenu
                              label={`Actions for ${user.email}`}
                              items={[
                                {
                                  label: "Edit",
                                  onClick: () => open("edit", user),
                                },
                                {
                                  label: user.is_active
                                    ? "Deactivate"
                                    : "Activate",
                                  onClick: () => toggle(user),
                                  disabled: self,
                                  title: self
                                    ? "You cannot deactivate your own account"
                                    : undefined,
                                },
                                {
                                  label: "Reset password",
                                  onClick: () => open("password", user),
                                },
                                {
                                  label: "Delete",
                                  onClick: () => remove(user),
                                  disabled: self,
                                  danger: true,
                                  title: self
                                    ? "You cannot delete your own account"
                                    : undefined,
                                },
                              ]}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="users-pagination">
                <span>
                  {data.total} users · Page {page} of {pages}
                </span>
                <button
                  disabled={page === 1 || loading}
                  onClick={() => setPage((value) => value - 1)}
                >
                  Previous
                </button>
                <button
                  disabled={page >= pages || loading}
                  onClick={() => setPage((value) => value + 1)}
                >
                  Next
                </button>
              </div>
            </>
          )}
        </section>

        <ActivityLog token={token} refresh={refresh} />

        <details className="users-panel users-collapsible">
          <summary>
            <svg
              width="18"
              height="18"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <path strokeLinecap="round" d="M4 6h16M4 12h16M4 18h16" />
            </svg>
            <h2>Role permissions</h2>
            <svg
              className="users-chevron"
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
                d="M19 9l-7 7-7-7"
              />
            </svg>
          </summary>
          <p className="users-muted users-hint">
            Access is enforced by the server for every request. Role changes
            take effect at the user's next sign-in.
          </p>
          <div
            className="users-table-wrap"
            tabIndex={0}
            role="region"
            aria-label="Role permissions table"
          >
            <table>
              <thead>
                <tr>
                  <th scope="col">Module</th>
                  <th scope="col">Permission</th>
                  {ROLES.map((role) => (
                    <th scope="col" key={role}>
                      {role}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {CAPABILITIES.map(([module, permission, roles]) => (
                  <tr key={permission}>
                    <td>{module}</td>
                    <td>{permission}</td>
                    {ROLES.map((role) => (
                      <td key={role}>
                        {roles.includes(role) ? (
                          <span className="users-yes">✓ Allowed</span>
                        ) : (
                          <span className="users-muted">— No access</span>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>

        {form && (
          <Dialog
            title={
              form.mode === "create"
                ? "Add user"
                : form.mode === "edit"
                  ? `Edit ${form.user.email}`
                  : `Reset password for ${form.user.email}`
            }
            onClose={() => !saving && setForm(null)}
          >
            <form onSubmit={submit} className="users-form">
              {form.mode !== "password" && (
                <>
                  <label>
                    First name
                    <input
                      required
                      maxLength={100}
                      value={form.values.firstName}
                      onChange={(event) =>
                        setValue("firstName", event.target.value)
                      }
                    />
                  </label>
                  <label>
                    Last name
                    <input
                      required
                      maxLength={100}
                      value={form.values.lastName}
                      onChange={(event) =>
                        setValue("lastName", event.target.value)
                      }
                    />
                  </label>
                  <label>
                    Email
                    <input
                      type="email"
                      required
                      maxLength={150}
                      autoComplete="off"
                      value={form.values.email}
                      onChange={(event) =>
                        setValue("email", event.target.value)
                      }
                    />
                  </label>
                  <label>
                    Role
                    <select
                      value={form.values.role}
                      disabled={editingSelf}
                      onChange={(event) => setValue("role", event.target.value)}
                    >
                      {ROLES.map((role) => (
                        <option key={role}>{role}</option>
                      ))}
                    </select>
                  </label>
                  {editingSelf && (
                    <p className="users-muted users-hint">
                      You cannot change your own role.
                    </p>
                  )}
                  {form.mode === "edit" && !editingSelf && (
                    <p className="users-muted users-hint">
                      Changing the role signs the user out.
                    </p>
                  )}
                </>
              )}
              {form.mode !== "edit" && (
                <PasswordFields values={form.values} set={setValue} />
              )}
              {formError && (
                <p role="alert" className="users-error">
                  {formError}
                </p>
              )}
              <div className="users-dialog-actions">
                <button
                  type="button"
                  onClick={() => setForm(null)}
                  disabled={saving}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="users-primary"
                  disabled={saving}
                >
                  {saving
                    ? "Saving…"
                    : form.mode === "create"
                      ? "Create user"
                      : form.mode === "edit"
                        ? "Save changes"
                        : "Reset password"}
                </button>
              </div>
            </form>
          </Dialog>
        )}
      </main>
    </Layout>
  );
}
