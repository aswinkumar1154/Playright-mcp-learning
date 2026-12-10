import React, { useEffect, useState } from "react";
import { useParams, Link } from "react-router-dom";

interface Product {
  id: string;
  name: string;
  price: number;
  sku: string;
  stock: number;
  description: string;
  category: string;
}

export default function ProductDetail() {
  const { id } = useParams<{ id: string }>();
  const [product, setProduct] = useState<Product | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (id) {
      fetch(`/api/products/${id}`)
        .then(res => res.json())
        .then(data => {
          setProduct(data.product || null);
          setLoading(false);
        })
        .catch(() => setLoading(false));
    }
  }, [id]);

  const handleAddToCart = async () => {
    if (!product) return;

    try {
      await fetch("/api/cart/add", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId: product.id, quantity })
      });
    } catch (err) {
      console.error("Failed to add to cart");
    }
  };

  if (loading) {
    return <div className="page product-detail-page"><div className="loading">Loading...</div></div>;
  }

  if (!product) {
    return (
      <div className="page product-detail-page">
        <div className="alert alert-danger" role="alert">
          Product not found
        </div>
        <Link to="/products" className="btn btn-secondary">Back to Products</Link>
      </div>
    );
  }

  return (
    <div className="page product-detail-page">
      <div className="product-detail">
        <div className="product-info">
          <h1 className="product-title" data-testid="product-name">{product.name}</h1>
          <p className="product-category" data-testid="product-category">Category: {product.category}</p>
          <p className="product-sku">SKU: {product.sku}</p>
          <p className="product-price" data-testid="product-price">${product.price.toFixed(2)}</p>
          <p className="product-stock" data-testid="product-stock">Stock: {product.stock}</p>
          <p className="product-description" data-testid="product-description">
            {product.description || "No description available"}
          </p>
        </div>

        <div className="product-actions">
          <div className="quantity-selector">
            <label htmlFor="quantity">Quantity</label>
            <input
              type="number"
              id="quantity"
              min="1"
              max={product.stock}
              value={quantity}
              onChange={(e) => setQuantity(parseInt(e.target.value) || 1)}
              data-testid="quantity"
            />
          </div>

          <button
            onClick={handleAddToCart}
            className="btn btn-primary"
            data-testid="add-to-cart"
          >
            Add to Cart
          </button>

          <Link to="/products" className="btn btn-secondary" data-testid="back-to-products">
            Back to Products
          </Link>
        </div>
      </div>
    </div>
  );
}