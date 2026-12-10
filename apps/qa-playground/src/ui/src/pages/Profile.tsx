import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";

interface User {
  id: string;
  name: string;
  email: string;
  role: string;
}

export default function Profile() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [displayName, setDisplayName] = useState("");
  const [message, setMessage] = useState("");
  const navigate = useNavigate();

  useEffect(() => {
    fetchUser();
  }, []);

  const fetchUser = async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/auth/me");
      const data = await response.json();

      if (response.ok) {
        setUser(data.user);
        setDisplayName(data.user.name);
      } else {
        navigate("/login");
      }
    } catch (err) {
      navigate("/login");
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = () => {
    fetch("/api/auth/logout", { method: "POST" })
      .then(() => {
        localStorage.removeItem("user");
        navigate("/login");
      });
  };

  const handleUpdateProfile = async () => {
    setMessage("");
    // In a real app, this would call an API endpoint
    setUser(prev => prev ? { ...prev, name: displayName } : null);
    setMessage("Profile updated successfully");
  };

  if (loading) {
    return <div className="page profile-page"><div className="loading">Loading...</div></div>;
  }

  if (!user) {
    return (
      <div className="page profile-page">
        <div className="alert alert-danger" role="alert">
          Not authenticated
        </div>
        <Link to="/login" className="btn btn-secondary">Login</Link>
      </div>
    );
  }

  return (
    <div className="page profile-page">
      <h1 data-testid="welcome">Welcome, {user.name}!</h1>

      <div className="profile-info" data-testid="profile-info">
        <div className="form-group">
          <label htmlFor="displayName">Display Name</label>
          <input
            type="text"
            id="displayName"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            data-testid="name-input"
          />
        </div>

        <div className="form-group">
          <label>Email</label>
          <p data-testid="email">{user.email}</p>
        </div>

        <div className="form-group">
          <label>Role</label>
          <p data-testid="role">{user.role}</p>
        </div>

        <button onClick={handleUpdateProfile} data-testid="update-profile">
          Update Profile
        </button>

        {message && (
          <div className="alert alert-success" role="alert">
            {message}
          </div>
        )}

        <button onClick={handleLogout} data-testid="logout" className="btn btn-secondary">
          Logout
        </button>
      </div>
    </div>
  );
}