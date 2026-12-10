import React from "react";
import { Link } from "react-router-dom";

export default function Home() {
  return (
    <div className="page home-page">
      <h1 data-testid="welcome-heading">Welcome to QA Playground</h1>
      <p className="lead">
        This is a demo e-commerce application for UI, API, and database automation practice.
      </p>

      <div className="features">
        <h2>Features</h2>
        <ul>
          <li>Responsive product catalog with search and filtering</li>
          <li>Shopping cart with quantity management</li>
          <li>Checkout with multiple payment methods</li>
          <li>Order history and tracking</li>
          <li>Admin dashboard for managing products and users</li>
          <li>19 intentional bugs for testing practice</li>
        </ul>
      </div>

      <div className="actions">
        <Link to="/products" className="btn btn-primary">Start Shopping</Link>
        <Link to="/login" className="btn btn-secondary">Login</Link>
        <Link to="/register" className="btn btn-secondary">Register</Link>
      </div>
    </div>
  );
}