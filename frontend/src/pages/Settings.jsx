import { useState, useEffect, useCallback } from "react";
import { useAuth } from "../context/useAuth";
import { api } from "../utils/api";
import { useNavigate } from "react-router-dom";

export default function Settings() {
  const { token, logout, changeMasterPassword, decryptedVault, user } = useAuth();
  const navigate = useNavigate();

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [pwdError, setPwdError] = useState("");
  const [pwdSuccess, setPwdSuccess] = useState("");

  const [exportWarning, setExportWarning] = useState(false);
  const [logs, setLogs] = useState([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [deleteEmailConfirm, setDeleteEmailConfirm] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const [toastMessage, setToastMessage] = useState("");

  const showToast = useCallback((msg) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(""), 3000);
  }, []);

  useEffect(() => {
    if (!token || !user?.is_admin) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await api.getLogs(token);
        if (!cancelled) {
          setLogs(res.logs || []);
        }
      } catch {
        if (!cancelled) {
          showToast("Failed to fetch activity logs.");
        }
      } finally {
        if (!cancelled) {
          setLogsLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token, user?.is_admin, showToast]);



  const handleExportVault = () => {
    if (!decryptedVault) return;
    const element = document.createElement("a");
    const file = new Blob([JSON.stringify(decryptedVault, null, 2)], { type: "application/json" });
    element.href = URL.createObjectURL(file);
    element.download = `SecurePass-DecryptedVault-${user?.email}.json`;
    document.body.appendChild(element);
    element.click();
    document.body.removeChild(element);
    setExportWarning(false);
    showToast("Vault exported successfully.");
  };

  const handleChangePasswordSubmit = async (e) => {
    e.preventDefault();
    setPwdError("");
    setPwdSuccess("");

    if (newPassword !== confirmNewPassword) {
      setPwdError("New passwords do not match.");
      return;
    }

    if (newPassword.length < 12) {
      setPwdError("New password must be at least 12 characters.");
      return;
    }

    try {
      await changeMasterPassword(currentPassword, newPassword);
      setPwdSuccess("Master password updated! Please log in again with your new password.");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmNewPassword("");
      navigate("/login");
    } catch (err) {
      setPwdError(err.message || "Failed to update master password.");
    }
  };

  const handleDeleteAccountSubmit = async (e) => {
    e.preventDefault();
    setDeleteError("");
    if (deleteEmailConfirm.toLowerCase() !== user?.email.toLowerCase()) {
      setDeleteError("Email confirmation does not match your active account email.");
      return;
    }

    if (!window.confirm("CRITICAL WARNING: This will permanently delete your account, vault, and recovery keys. This action CANNOT be undone. Proceed?")) return;

    try {
      await api.deleteAccount(token);
      showToast("Account deleted.");
      logout();
      navigate("/register");
    } catch (err) {
      setDeleteError("Failed to delete account: " + err.message);
    }
  };

  const handleExportLogsCSV = () => {
    if (logs.length === 0) return;
    const headers = "Action,Timestamp,IP Address\n";
    const rows = logs.map(log =>
      `"${log.action}","${new Date(log.timestamp).toLocaleString()}","${log.ip_address || "unknown"}"`
    ).join("\n");

    const element = document.createElement("a");
    const file = new Blob([headers + rows], { type: "text/csv" });
    element.href = URL.createObjectURL(file);
    element.download = `SecurePass-ActivityLogs-${user?.email}.csv`;
    document.body.appendChild(element);
    element.click();
    document.body.removeChild(element);
    showToast("Logs exported as CSV.");
  };

  return (
    <div style={{ maxWidth: '800px', margin: '0 auto', padding: '1rem' }}>
      <h1 className="auth-title" style={{ textAlign: 'left', marginBottom: '2rem', fontSize: '2rem' }}>Account Settings</h1>

      <section className="card settings-section">
        <h2 className="settings-section-title">Change Master Password</h2>

        {pwdError && <div className="alert alert-danger">{pwdError}</div>}
        {pwdSuccess && <div className="alert alert-success">{pwdSuccess}</div>}

        <form onSubmit={handleChangePasswordSubmit}>
          <div className="form-group">
            <label className="form-label" htmlFor="current-master-pwd">Current Master Password</label>
            <input
              id="current-master-pwd"
              type="password"
              className="form-input"
              placeholder="Current password..."
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              required
            />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="new-master-pwd">New Master Password</label>
            <input
              id="new-master-pwd"
              type="password"
              className="form-input"
              placeholder="New password (min 12 chars)..."
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
            />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="confirm-new-master-pwd">Confirm New Master Password</label>
            <input
              id="confirm-new-master-pwd"
              type="password"
              className="form-input"
              placeholder="Confirm new password..."
              value={confirmNewPassword}
              onChange={(e) => setConfirmNewPassword(e.target.value)}
              required
            />
          </div>

          <button type="submit" className="btn btn-primary" style={{ marginTop: '0.5rem' }}>
            Update Master Password
          </button>
        </form>
      </section>



      <section className="card settings-section">
        <h2 className="settings-section-title">Export Vault</h2>
        <div className="settings-row">
          <div className="settings-info">
            <span className="settings-title">Export Decrypted Vault (JSON)</span>
            <span className="settings-desc" style={{ color: 'var(--accent-red)' }}>
              WARNING: This will download all passwords in plain readable text. Store the downloaded file in a highly secure, encrypted container.
            </span>
          </div>
          <div>
            <button onClick={() => setExportWarning(true)} className="btn btn-secondary">
              Export Decrypted JSON
            </button>
          </div>
        </div>
      </section>

      {user?.is_admin && (
        <section className="card settings-section">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.5rem' }}>
            <h2 className="settings-section-title" style={{ borderBottom: 'none', margin: 0 }}>Activity Log History</h2>
            <button onClick={handleExportLogsCSV} disabled={logs.length === 0} className="btn btn-secondary" style={{ padding: '0.4rem 0.8rem', fontSize: '0.8rem' }}>
              Export CSV
            </button>
          </div>

          {logsLoading ? (
            <p style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>Loading logs...</p>
          ) : logs.length === 0 ? (
            <p style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>No logs recorded yet.</p>
          ) : (
            <div className="logs-table-container">
              <table className="logs-table">
                <thead>
                  <tr>
                    <th>Action Event</th>
                    <th>Timestamp</th>
                    <th>IP Address</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.map((log, idx) => (
                    <tr key={log.id || `${log.timestamp}-${idx}`}>
                      <td>
                        <span className={`badge ${log.action.includes("success") || log.action.includes("enabled") ? "badge-success" :
                          log.action.includes("failed") || log.action.includes("delete") ? "badge-danger" : "badge-info"
                          }`}>
                          {log.action.replace(/_/g, " ")}
                        </span>
                      </td>
                      <td>{new Date(log.timestamp).toLocaleString()}</td>
                      <td>{log.ip_address || "unknown"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      <section className="card settings-section" style={{ borderColor: 'rgba(239, 68, 68, 0.3)' }}>
        <h2 className="settings-section-title" style={{ color: 'var(--accent-red)' }}>Delete Account</h2>
        {deleteError && <div className="alert alert-danger">{deleteError}</div>}

        <form onSubmit={handleDeleteAccountSubmit} className="settings-row">
          <div className="settings-info">
            <span className="settings-title">Danger Zone: Delete Account</span>
            <span className="settings-desc">
              To verify deletion, type your account email (<strong>{user?.email}</strong>) below and submit.
            </span>
            <input
              type="email"
              className="form-input"
              placeholder="Confirm account email..."
              value={deleteEmailConfirm}
              onChange={(e) => setDeleteEmailConfirm(e.target.value)}
              style={{ marginTop: '0.5rem', maxWidth: '320px' }}
              required
            />
          </div>
          <div>
            <button type="submit" className="btn btn-danger">
              Permanently Delete Account
            </button>
          </div>
        </form>
      </section>



      {exportWarning && (
        <div className="modal-overlay">
          <div className="modal-content" style={{ maxWidth: '440px' }}>
            <div className="modal-header">
              <h2 className="modal-title" style={{ color: 'var(--accent-red)' }}>Security Risk Warning</h2>
              <button onClick={() => setExportWarning(false)} className="btn-icon">
                <svg width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
              </button>
            </div>

            <div className="modal-body">
              <p style={{ fontSize: '0.95rem', lineHeight: '1.5', color: 'var(--text-primary)' }}>
                You are about to export your entire password vault in an unencrypted JSON format.
              </p>
              <p style={{ fontSize: '0.9rem', lineHeight: '1.5', color: 'var(--text-secondary)', marginTop: '0.75rem' }}>
                Any person or software with access to this file will be able to read all of your usernames, passwords, and secure notes.
              </p>
              <p style={{ fontSize: '0.85rem', color: 'var(--accent-yellow)', fontWeight: 'bold', marginTop: '0.75rem' }}>
                Are you absolutely sure you want to download this unencrypted file?
              </p>
            </div>

            <div className="modal-footer" style={{ background: 'rgba(239, 68, 68, 0.05)' }}>
              <button type="button" onClick={() => setExportWarning(false)} className="btn btn-secondary">
                Cancel
              </button>
              <button type="button" onClick={handleExportVault} className="btn btn-danger">
                Yes, Export Decrypted
              </button>
            </div>
          </div>
        </div>
      )}

      {toastMessage && (
        <div className="toast">
          <svg width="18" height="18" fill="none" stroke="var(--accent-green)" strokeWidth="2.5" viewBox="0 0 24 24"><path d="M22 11.08V12a10 10 0 11-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  );
}
