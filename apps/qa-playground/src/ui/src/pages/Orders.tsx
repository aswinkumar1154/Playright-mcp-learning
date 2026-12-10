import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";

interface Order {
  id: string;
  total: number;
  status: string;
  date: string;
  itemCount: number;
}

export default function Orders() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchOrders();
  }, []);

  const fetchOrders = async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/checkout/user/orders");
      const data = await response.json();
      setOrders(data.orders || []);
    } catch (err) {
      console.error("Failed to fetch orders");
    } finally {
      setLoading(false);
    }
  };

  const getStatusColor = (status: string) => {
    const colors: Record<string, string> = {
      pending: "warning",
      processing: "info",
      shipped: "primary",
      delivered: "success",
      cancelled: "danger",
      returned: "secondary"
    };
    return colors[status] || "default";
  };

  return (
    <div className="page orders-page">
      <h1>My Orders</h1>

      {loading ? (
        <div className="loading">Loading orders...</div>
      ) : orders.length === 0 ? (
        <div className="no-orders" data-testid="no-orders-message">
          <p>You have no orders yet.</p>
          <Link to="/products" className="btn btn-secondary">Shop Now</Link>
        </div>
      ) : (
        <div className="order-list" data-testid="order-list">
          {orders.map((order) => (
            <div key={order.id} className="order-card" data-testid="order-row">
              <div className="order-info">
                <h3 className="order-id" data-testid="order-id">Order #{order.id}</h3>
                <p className="order-date" data-testid="order-date">
                  Date: {new Date(order.date).toLocaleDateString()}
                </p>
                <p className="order-item-count" data-testid="item-count">
                  Items: {order.itemCount}
                </p>
              </div>

              <div className="order-details">
                <span className="order-total" data-testid="order-total">
                  ${order.total.toFixed(2)}
                </span>
                <span className={`status status-${getStatusColor(order.status)}`}>
                  {order.status.toUpperCase()}
                </span>
              </div>

              <Link
                to={`/checkout/${order.id}`}
                className="view-order btn btn-secondary"
                data-testid="view-order"
              >
                View Details
              </Link>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}