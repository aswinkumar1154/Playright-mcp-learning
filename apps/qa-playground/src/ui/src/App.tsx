import React from "react";
import { Outlet } from "react-router-dom";

export default function App() {
  return (
    <div className="app">
      <header className="header">
        <h1>QA Playground</h1>
        <nav>
          <a href="/products" className="nav-link">Products</a>
          <a href="/cart" className="nav-link" data-testid="cart-link">Cart</a>
          <a href="/profile" className="nav-link">Profile</a>
          <a href="/login" className="nav-link">Login</a>
          <a href="/register" className="nav-link">Register</a>
        </nav>
      </header>
      <main>
        <Outlet />
      </main>
    </div>
  );
}