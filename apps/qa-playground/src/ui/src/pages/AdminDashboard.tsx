import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";

interface Stats {
  totalUsers: number;
  totalProducts: number;
  totalOrders: number;
  totalOrderItems: number;
  revenue: number;
}

export default function AdminDashboard() {
  const [stats, setStats] = useState<Stats>({
    totalUsers: 0,
    totalProducts: 0,
    totalOrders: 0,
    totalOrderItems: 0,
    revenue: 0
  });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchStats();
  }, []);

  const fetchStats = async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/admin/stats");
      const data = await response.json();
      setStats(data.stats || stats);
    } catch (err) {
      console.error("Failed to fetch stats");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="page admin-dashboard-page">
      <h1>Admin Dashboard</h1>

      {loading ? (
        <div className="loading">Loading stats...</div>
      ) : (
        <div className="admin-content">
          <div className="stats-grid" data-testid="admin-stats">
            <div className="stat-card">
              <h3>Total Users</h3>
              <p className="stat-value" data-testid="users-count">{stats.totalUsers}</p>
            </div>

            <div className="stat-card">
              <h3>Total Products</h3>
              <p className="stat-value" data-testid="products-count">{stats.totalProducts}</p>
            </div>

            <div className="stat-card">
              <h3>Total Orders</h3>
              <p className="stat-value" data-testid="orders-count">{stats.totalOrders}</p>
            </div>

            <div className="stat-card">
              <h3>Total Order Items</h3>
              <p className="stat-value" data-testid="items-count">{stats.totalOrderItems}</p>
            </div>

            <div className="stat-card">
              <h3>Revenue</h3>
              <p className="stat-value" data-testid="revenue">${stats.revenue.toFixed(2)}</p>
            </div>
          </div>

          <div className="admin-actions">
            <Link to="/admin/products" className="btn btn-secondary" data-testid="manage-products">
              Manage Products
            </Link>
            <Link to="/admin/users" className="btn btn-secondary" data-testid="manage-users">
              Manage Users
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}