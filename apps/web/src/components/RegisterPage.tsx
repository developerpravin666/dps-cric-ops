import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { apiRequest, DEFAULT_TENANT_SLUG, type AuthSession } from "../lib/api";
import { registerSchema, validateForm } from "../lib/schemas";

interface RegisterPageProps {
  onAuthenticated: (session: AuthSession) => void;
}

export function RegisterPage({ onAuthenticated }: RegisterPageProps) {
  const navigate = useNavigate();
  const [tenantSlug, setTenantSlug] = useState(DEFAULT_TENANT_SLUG);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("+919876543210");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setFieldErrors({});

    const { data, fieldErrors: nextErrors } = validateForm(registerSchema, {
      tenant_slug: tenantSlug,
      full_name: fullName,
      email,
      password,
      phone,
    });
    if (!data) {
      setFieldErrors(nextErrors);
      return;
    }

    setLoading(true);
    try {
      const session = await apiRequest<AuthSession>("/auth/register", {
        method: "POST",
        body: JSON.stringify(data),
      });
      onAuthenticated(session);
      navigate("/live", { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Registration failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="card" style={{ maxWidth: 460, margin: "40px auto" }}>
      <h2 style={{ marginTop: 0 }}>Create Account</h2>
      <p style={{ color: "var(--muted)", fontSize: "0.88rem", marginTop: 4 }}>
        Register as a player to book cricket ground slots and receive WhatsApp/FCM reminders.
      </p>

      <form noValidate onSubmit={handleSubmit} className="form-grid" style={{ marginTop: 14 }}>
        <label className="field">
          <span>Club / Ground Owner Slug</span>
          <input
            className={fieldErrors.tenant_slug ? "input-error" : ""}
            value={tenantSlug}
            onChange={(e) => setTenantSlug(e.target.value)}
          />
          {fieldErrors.tenant_slug && <span className="field-error">{fieldErrors.tenant_slug}</span>}
        </label>

        <label className="field">
          <span>Full Name</span>
          <input
            className={fieldErrors.full_name ? "input-error" : ""}
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Your full name"
          />
          {fieldErrors.full_name && <span className="field-error">{fieldErrors.full_name}</span>}
        </label>

        <label className="field">
          <span>Phone (for WhatsApp reminders)</span>
          <input
            className={fieldErrors.phone ? "input-error" : ""}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
          {fieldErrors.phone && <span className="field-error">{fieldErrors.phone}</span>}
        </label>

        <label className="field">
          <span>Email</span>
          <input
            type="text"
            inputMode="email"
            className={fieldErrors.email ? "input-error" : ""}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@example.com"
          />
          {fieldErrors.email && <span className="field-error">{fieldErrors.email}</span>}
        </label>

        <label className="field">
          <span>Password</span>
          <input
            type="password"
            className={fieldErrors.password ? "input-error" : ""}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Minimum 8 characters"
          />
          {fieldErrors.password && <span className="field-error">{fieldErrors.password}</span>}
        </label>

        {error && <div className="alert error">{error}</div>}

        <button type="submit" className="pad-btn primary" disabled={loading} style={{ width: "100%" }}>
          {loading ? "Creating account..." : "Register"}
        </button>
      </form>

      <p style={{ color: "var(--muted)", fontSize: "0.88rem", marginTop: 16, marginBottom: 0 }}>
        Already have an account?{" "}
        <Link to="/login" style={{ color: "var(--accent-2)" }}>
          Sign in
        </Link>
      </p>
    </section>
  );
}
