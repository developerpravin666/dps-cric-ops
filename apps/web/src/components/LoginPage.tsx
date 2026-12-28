import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { apiRequest, type AuthSession } from "../lib/api";
import { loginSchema, validateForm } from "../lib/schemas";

interface LoginPageProps {
  onAuthenticated: (session: AuthSession) => void;
}

export function LoginPage({ onAuthenticated }: LoginPageProps) {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setFieldErrors({});

    const { data, fieldErrors: nextErrors } = validateForm(loginSchema, { email, password });
    if (!data) {
      setFieldErrors(nextErrors);
      return;
    }

    setLoading(true);
    try {
      const session = await apiRequest<AuthSession>("/auth/login", {
        method: "POST",
        body: JSON.stringify(data),
      });
      onAuthenticated(session);
      if (["platform_admin", "tenant_owner", "tenant_admin"].includes(session.role)) {
        navigate("/admin", { replace: true });
      } else {
        navigate("/live", { replace: true });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invalid email or password");
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="card" style={{ maxWidth: 460, margin: "40px auto" }}>
      <h2 style={{ marginTop: 0 }}>Sign In</h2>
      <p style={{ color: "var(--muted)", fontSize: "0.88rem", marginTop: 4 }}>
        Your role (Superadmin, Ground Owner, Scorer, or Player) is detected automatically from your
        credentials.
      </p>

      <form noValidate onSubmit={handleSubmit} className="form-grid" style={{ marginTop: 14 }}>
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
            placeholder="Enter password"
          />
          {fieldErrors.password && <span className="field-error">{fieldErrors.password}</span>}
        </label>

        {error && <div className="alert error">{error}</div>}

        <button type="submit" className="pad-btn primary" disabled={loading} style={{ width: "100%" }}>
          {loading ? "Signing in..." : "Sign In"}
        </button>
      </form>

      <p style={{ color: "var(--muted)", fontSize: "0.88rem", marginTop: 16, marginBottom: 0 }}>
        Don&apos;t have an account?{" "}
        <Link to="/register" style={{ color: "var(--accent-2)" }}>
          Create one
        </Link>
      </p>
    </section>
  );
}
