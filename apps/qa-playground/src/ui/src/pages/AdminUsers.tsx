import React, { useEffect, useState } from "react";

interface User {
  id: string;
  name: string;
  email: string;
  role: string;
  // BUG API-7: password_hash should not be exposed
  password_hash?: string;
}

export default function AdminUsers() {
  const [users, setUsers] = useState<User[]>([]);
  const [roleFilter, setRoleFilter] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchUsers();
  }, [roleFilter]);

  const fetchUsers = async () => {
    setLoading(true);
    try {
      const params = roleFilter ? `?role=${roleFilter}` : "";
      const response = await fetch(`/api/admin/users${params}`);
      const data = await response.json();
      setUsers(data.users || []);
    } catch (err) {
      console.error("Failed to fetch users");
    } finally {
      setLoading(false);
    }
  };

  const handleRoleChange = async (userId: string, newRole: string) => {
    try {
      await fetch(`/api/admin/users/${userId}/role`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: newRole })
      });
      fetchUsers();
    } catch (err) {
      console.error("Failed to update user");
    }
  };

  const handleDeleteUser = async (userId: string) => {
    if (!window.confirm("Are you sure you want to delete this user?")) return;

    try {
      await fetch(`/api/admin/users/${userId}`, { method: "DELETE" });
      fetchUsers();
    } catch (err) {
      console.error("Failed to delete user");
    }
  };

  if (loading) {
    return <div className="page admin-users-page"><div className="loading">Loading users...</div></div>;
  }

  return (
    <div className="page admin-users-page">
      <h1>Manage Users</h1>

      <div className="admin-users-content">
        <div className="users-controls">
          <select
            value={roleFilter}
            onChange={e => setRoleFilter(e.target.value)}
            data-testid="user-filter"
          >
            <option value="">All Users</option>
            <option value="user">Regular Users</option>
            <option value="admin">Admins</option>
          </select>
        </div>

        <div className="user-table-container" data-testid="user-table">
          <table className="user-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Role</th>
                {/* BUG API-7: Security - password_hash should not be displayed */}
                <th>Password Hash</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {users.map((user) => (
                <tr key={user.id}>
                  <td>{user.name}</td>
                  <td>{user.email}</td>
                  <td>
                    <select
                      value={user.role}
                      onChange={e => handleRoleChange(user.id, e.target.value)}
                      data-testid="role-select"
                    >
                      <option value="user">User</option>
                      <option value="admin">Admin</option>
                    </select>
                  </td>
                  {/* BUG API-7: Exposing password_hash - intentional security bug */}
                  <td data-testid="password-hash">
                    {user.password_hash ? user.password_hash.substring(0, 20) + "..." : "N/A"}
                  </td>
                  <td>
                    <button
                      onClick={() => handleDeleteUser(user.id)}
                      className="btn btn-danger btn-small"
                      data-testid="delete-user"
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}