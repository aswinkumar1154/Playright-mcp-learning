import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";

interface CartItem {
  productId: string;
  productName: string;
  price: number;
  quantity: number;
  sku: string;
}

interface CartResponse {
  items: CartItem[];
  total: number;
  subtotal: number;
  shipping: number;
  itemCount: number;
}

export default function Cart() {
  const [cart, setCart] = useState<CartResponse>({
    items: [],
    total: 0,
    subtotal: 0,
    shipping: 0,
    itemCount: 0
  });
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  useEffect(() => {
    fetchCart();
  }, []);

  const fetchCart = async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/cart");
      const data = await response.json();
      setCart(data);
    } catch (err) {
      console.error("Failed to fetch cart");
    } finally {
      setLoading(false);
    }
  };

  const handleQuantityChange = async (productId: string, quantity: number) => {
    try {
      await fetch("/api/cart/update", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId, quantity })
      });
      fetchCart();
    } catch (err) {
      console.error("Failed to update cart");
    }
  };

  const handleRemoveItem = async (productId: string) => {
    try {
      await fetch(`/api/cart/${productId}`, { method: "DELETE" });
      fetchCart();
    } catch (err) {
      console.error("Failed to remove item");
    }
  };

  const handleClearCart = async () => {
    try {
      await fetch("/api/cart", { method: "DELETE" });
      fetchCart();
    } catch (err) {
      console.error("Failed to clear cart");
    }
  };

  const handleCheckout = () => {
    navigate("/checkout");
  };

  if (loading) {
    return <div className="page cart-page"><div className="loading">Loading cart...</div></div>;
  }

  return (
    <div className="page cart-page">
      <h1>Shopping Cart</h1>

      {cart.items.length === 0 ? (
        <div className="cart-empty" data-testid="empty-message">
          <p>Your cart is empty</p>
          <Link to="/products" className="btn btn-secondary">Continue Shopping</Link>
        </div>
      ) : (
        <div className="cart-content">
          <div className="cart-items" data-testid="cart-items">
            {cart.items.map((item) => (
              <div key={item.productId} className="cart-item" data-testid="cart-item-row">
                <div className="item-info">
                  <h3 className="item-name">{item.productName}</h3>
                  <p className="item-sku">SKU: {item.sku}</p>
                </div>

                <div className="item-actions">
                  <div className="quantity-control">
                    <button
                      onClick={() => handleQuantityChange(item.productId, item.quantity - 1)}
                      disabled={item.quantity <= 1}
                      data-testid="decrement-quantity"
                    >
                      -
                    </button>
                    <input
                      type="number"
                      value={item.quantity}
                      min="1"
                      onChange={(e) => handleQuantityChange(item.productId, parseInt(e.target.value) || 1)}
                      data-testid="item-quantity"
                    />
                    <button
                      onClick={() => handleQuantityChange(item.productId, item.quantity + 1)}
                      disabled={item.quantity >= cart.items.find(i => i.productId === item.productId)?.stock || 999}
                      data-testid="increment-quantity"
                    >
                      +
                    </button>
                  </div>

                  <span className="item-price" data-testid="cart-item-price">
                    ${(item.price * item.quantity).toFixed(2)}
                  </span>

                  <button
                    onClick={() => handleRemoveItem(item.productId)}
                    className="btn btn-danger"
                    data-testid="remove-item"
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="cart-summary" data-testid="cart-total-section">
            <div className="summary-row">
              <span>Subtotal:</span>
              <span data-testid="cart-subtotal">${cart.subtotal.toFixed(2)}</span>
            </div>

            <div className="summary-row">
              <span>Shipping:</span>
              <span data-testid="cart-shipping">${cart.shipping.toFixed(2)}</span>
            </div>

            {/* BUG UI-8: Total doesn't include shipping in display */}
            <div className="summary-row total">
              <strong>Total:</strong>
              <strong data-testid="cart-total">${cart.total.toFixed(2)}</strong>
            </div>

            <div className="cart-count" data-testid="cart-count-badge">
              {cart.itemCount} items
            </div>

            <button onClick={handleCheckout} className="btn btn-primary" data-testid="checkout-button">
              Proceed to Checkout
            </button>

            <button onClick={handleClearCart} className="btn btn-secondary" data-testid="clear-cart-button">
              Clear Cart
            </button>
          </div>
        </div>
      )}
    </div>
  );
}