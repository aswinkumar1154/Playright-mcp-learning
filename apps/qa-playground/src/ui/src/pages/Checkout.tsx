import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";

interface CheckoutForm {
  shippingAddress: {
    name: string;
    street: string;
    city: string;
    state: string;
    zip: string;
    country: string;
  };
  paymentMethod: string;
}

export default function Checkout() {
  const [form, setForm] = useState<CheckoutForm>({
    shippingAddress: {
      name: "",
      street: "",
      city: "",
      state: "",
      zip: "",
      country: "US"
    },
    paymentMethod: "credit_card"
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>("");
  const [orderId, setOrderId] = useState<string | null>(null);
  const navigate = useNavigate();

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target;

    if (name.includes("address")) {
      const field = name.split(".")[1] as keyof typeof form.shippingAddress;
      setForm({
        ...form,
        shippingAddress: {
          ...form.shippingAddress,
          [field]: value
        }
      });
    } else {
      setForm({ ...form, [name]: value });
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");

    try {
      const response = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          shippingAddress: form.shippingAddress,
          paymentMethod: form.paymentMethod
        })
      });

      const data = await response.json();

      if (response.ok || response.status === 200) {
        // BUG API-2: Returns 200 instead of 201
        setOrderId(data.orderId);
        navigate("/orders");
      } else {
        setError(data.error || "Checkout failed");
      }
    } catch (err) {
      setError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="page checkout-page">
      <h1>Checkout</h1>

      {error && (
        <div className="alert alert-danger" role="alert">
          {error}
        </div>
      )}

      {orderId ? (
        <div className="order-success" data-testid="order-confirmation">
          <h2>Order Placed Successfully!</h2>
          <p>Your order ID is: <strong>{orderId}</strong></p>
          <Link to="/orders" className="btn btn-primary">View Orders</Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="checkout-form">
          <div className="checkout-section">
            <h2>Shipping Address</h2>
            <div className="form-group">
              <label htmlFor="shippingAddress.name">Full Name</label>
              <input
                type="text"
                id="shippingAddress.name"
                name="shippingAddress.name"
                value={form.shippingAddress.name}
                onChange={handleChange}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="shippingAddress.street">Address</label>
              <input
                type="text"
                id="shippingAddress.street"
                name="shippingAddress.street"
                value={form.shippingAddress.street}
                onChange={handleChange}
                required
              />
            </div>

            <div className="form-row">
              <div className="form-group">
                <label htmlFor="shippingAddress.city">City</label>
                <input
                  type="text"
                  id="shippingAddress.city"
                  name="shippingAddress.city"
                  value={form.shippingAddress.city}
                  onChange={handleChange}
                  required
                />
              </div>

              <div className="form-group">
                <label htmlFor="shippingAddress.state">State</label>
                <input
                  type="text"
                  id="shippingAddress.state"
                  name="shippingAddress.state"
                  value={form.shippingAddress.state}
                  onChange={handleChange}
                  required
                />
              </div>
            </div>

            <div className="form-group">
              <label htmlFor="shippingAddress.zip">ZIP Code</label>
              <input
                type="text"
                id="shippingAddress.zip"
                name="shippingAddress.zip"
                value={form.shippingAddress.zip}
                onChange={handleChange}
                required
              />
            </div>
          </div>

          <div className="checkout-section">
            <h2>Payment Method</h2>
            <div className="form-group">
              <select
                name="paymentMethod"
                value={form.paymentMethod}
                onChange={handleChange}
                data-testid="payment-method"
              >
                <option value="credit_card">Credit Card</option>
                <option value="paypal">PayPal</option>
                <option value="bank_transfer">Bank Transfer</option>
              </select>
            </div>
          </div>

          <div className="checkout-actions">
            <Link to="/cart" className="btn btn-secondary" data-testid="back-to-cart">
              Back to Cart
            </Link>
            <button type="submit" disabled={loading} className="btn btn-primary" data-testid="place-order">
              {loading ? "Processing..." : "Place Order"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}